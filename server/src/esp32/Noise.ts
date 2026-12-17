import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  createPrivateKey,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  KeyObject,
} from "node:crypto";

import { NOISE_PROTOCOL_NAME } from "@sproot/common/esp32/Protocol";

const HASH_LENGTH = 32;
const DH_LENGTH = 32;
const TAG_LENGTH = 16;
const EMPTY = Buffer.alloc(0);
const MAX_NONCE = 2n ** 64n - 1n;

const X25519_PKCS8_PREFIX = Buffer.from("302e020100300506032b656e04220420", "hex");
const X25519_SPKI_PREFIX = Buffer.from("302a300506032b656e032100", "hex");

export class NoiseError extends Error {}

export interface Keypair {
  priv: Buffer;
  pub: Buffer;
}

function privateKeyObject(raw: Buffer): KeyObject {
  return createPrivateKey({
    key: Buffer.concat([X25519_PKCS8_PREFIX, raw]),
    format: "der",
    type: "pkcs8",
  });
}

function publicKeyObject(raw: Buffer): KeyObject {
  return createPublicKey({
    key: Buffer.concat([X25519_SPKI_PREFIX, raw]),
    format: "der",
    type: "spki",
  });
}

export function keypairFromPrivate(priv: Buffer): Keypair {
  const pub = createPublicKey(privateKeyObject(priv)).export({ format: "der", type: "spki" });
  return { priv: Buffer.from(priv), pub: Buffer.from(pub.subarray(pub.length - DH_LENGTH)) };
}

export function generateKeypair(): Keypair {
  const { privateKey } = generateKeyPairSync("x25519");
  const der = privateKey.export({ format: "der", type: "pkcs8" });
  return keypairFromPrivate(Buffer.from(der.subarray(der.length - DH_LENGTH)));
}

function dh(priv: Buffer, pub: Buffer): Buffer {
  return diffieHellman({ privateKey: privateKeyObject(priv), publicKey: publicKeyObject(pub) });
}

function sha256(...parts: Buffer[]): Buffer {
  const hash = createHash("sha256");
  for (const part of parts) {
    hash.update(part);
  }
  return hash.digest();
}

function hmac(key: Buffer, ...parts: Buffer[]): Buffer {
  const mac = createHmac("sha256", key);
  for (const part of parts) {
    mac.update(part);
  }
  return mac.digest();
}

function hkdf(chainingKey: Buffer, ikm: Buffer): [Buffer, Buffer, Buffer] {
  const temp = hmac(chainingKey, ikm);
  const out1 = hmac(temp, Buffer.from([1]));
  const out2 = hmac(temp, out1, Buffer.from([2]));
  const out3 = hmac(temp, out2, Buffer.from([3]));
  return [out1, out2, out3];
}

/** AESGCM nonces are 4 zero bytes followed by the counter, big-endian. */
function nonce(n: bigint): Buffer {
  const out = Buffer.alloc(12);
  out.writeBigUInt64BE(n, 4);
  return out;
}

/** A Noise CipherState for AESGCM. A failed decrypt leaves the counter where it was. */
export class CipherState {
  #key: Buffer | null = null;
  #n = 0n;

  initializeKey(key: Buffer): void {
    this.#key = Buffer.from(key);
    this.#n = 0n;
  }

  hasKey(): boolean {
    return this.#key !== null;
  }

  encryptWithAd(ad: Buffer, plaintext: Buffer): Buffer {
    if (!this.#key) {
      return Buffer.from(plaintext);
    }
    if (this.#n === MAX_NONCE) {
      throw new NoiseError("nonce exhausted");
    }
    const cipher = createCipheriv("aes-256-gcm", this.#key, nonce(this.#n), {
      authTagLength: TAG_LENGTH,
    });
    cipher.setAAD(ad, { plaintextLength: plaintext.length });
    const out = Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);
    this.#n++;
    return out;
  }

  decryptWithAd(ad: Buffer, ciphertext: Buffer): Buffer {
    if (!this.#key) {
      return Buffer.from(ciphertext);
    }
    if (ciphertext.length < TAG_LENGTH) {
      throw new NoiseError("ciphertext is shorter than a tag");
    }
    if (this.#n === MAX_NONCE) {
      throw new NoiseError("nonce exhausted");
    }
    const body = ciphertext.subarray(0, ciphertext.length - TAG_LENGTH);
    const tag = ciphertext.subarray(ciphertext.length - TAG_LENGTH);
    const decipher = createDecipheriv("aes-256-gcm", this.#key, nonce(this.#n), {
      authTagLength: TAG_LENGTH,
    });
    decipher.setAAD(ad, { plaintextLength: body.length });
    decipher.setAuthTag(tag);
    let out: Buffer;
    try {
      out = Buffer.concat([decipher.update(body), decipher.final()]);
    } catch {
      throw new NoiseError("decryption failed");
    }
    this.#n++;
    return out;
  }
}

class SymmetricState {
  cs = new CipherState();
  ck: Buffer;
  h: Buffer;

  constructor() {
    const name = Buffer.from(NOISE_PROTOCOL_NAME, "ascii");
    this.h =
      name.length <= HASH_LENGTH
        ? Buffer.concat([name, Buffer.alloc(HASH_LENGTH - name.length)])
        : sha256(name);
    this.ck = this.h;
  }

  mixKey(ikm: Buffer): void {
    const [ck, tempK] = hkdf(this.ck, ikm);
    this.ck = ck;
    this.cs.initializeKey(tempK);
  }

  mixHash(data: Buffer): void {
    this.h = sha256(this.h, data);
  }

  mixKeyAndHash(ikm: Buffer): void {
    const [ck, tempH, tempK] = hkdf(this.ck, ikm);
    this.ck = ck;
    this.mixHash(tempH);
    this.cs.initializeKey(tempK);
  }

  encryptAndHash(plaintext: Buffer): Buffer {
    const ciphertext = this.cs.encryptWithAd(this.h, plaintext);
    this.mixHash(ciphertext);
    return ciphertext;
  }

  decryptAndHash(ciphertext: Buffer): Buffer {
    const plaintext = this.cs.decryptWithAd(this.h, ciphertext);
    this.mixHash(ciphertext);
    return plaintext;
  }

  split(): [CipherState, CipherState] {
    const [k1, k2] = hkdf(this.ck, EMPTY);
    const c1 = new CipherState();
    const c2 = new CipherState();
    c1.initializeKey(k1);
    c2.initializeKey(k2);
    return [c1, c2];
  }
}

export interface HandshakeOptions {
  initiator: boolean;
  prologue: Buffer;
  psk: Buffer;
  /** A fixed ephemeral private key, for test vectors. */
  ephemeral?: Buffer;
}

/** The handshake of Noise_NNpsk0_25519_AESGCM_SHA256: `-> psk, e` then `<- e, ee`. */
export class HandshakeState {
  #ss = new SymmetricState();
  #initiator: boolean;
  #psk: Buffer;
  #e: Keypair;
  #re: Buffer | null = null;
  #step = 0;

  constructor({ initiator, prologue, psk, ephemeral }: HandshakeOptions) {
    if (psk.length !== 32) {
      throw new NoiseError("psk must be 32 bytes");
    }
    this.#ss.mixHash(prologue);
    this.#initiator = initiator;
    this.#psk = Buffer.from(psk);
    this.#e = ephemeral ? keypairFromPrivate(ephemeral) : generateKeypair();
  }

  get handshakeHash(): Buffer {
    return this.#ss.h;
  }

  get complete(): boolean {
    return this.#step === 2;
  }

  writeMessage(payload: Buffer = EMPTY): Buffer {
    const out: Buffer[] = [];
    if (this.#step === 0 && this.#initiator) {
      this.#ss.mixKeyAndHash(this.#psk);
      out.push(this.#writeE());
    } else if (this.#step === 1 && !this.#initiator) {
      out.push(this.#writeE());
      this.#ss.mixKey(dh(this.#e.priv, this.#re!));
    } else {
      throw new NoiseError("not this side's turn to write");
    }
    out.push(this.#ss.encryptAndHash(payload));
    this.#step++;
    return Buffer.concat(out);
  }

  readMessage(message: Buffer): Buffer {
    if (message.length < DH_LENGTH + TAG_LENGTH) {
      throw new NoiseError("handshake message too short");
    }
    if (this.#step === 0 && !this.#initiator) {
      this.#ss.mixKeyAndHash(this.#psk);
      this.#readE(message);
    } else if (this.#step === 1 && this.#initiator) {
      this.#readE(message);
      this.#ss.mixKey(dh(this.#e.priv, this.#re!));
    } else {
      throw new NoiseError("not this side's turn to read");
    }
    const payload = this.#ss.decryptAndHash(message.subarray(DH_LENGTH));
    this.#step++;
    return payload;
  }

  /** The send and receive cipher states for this side, once the handshake is complete. */
  split(): { send: CipherState; receive: CipherState } {
    if (!this.complete) {
      throw new NoiseError("handshake not complete");
    }
    const [c1, c2] = this.#ss.split();
    return this.#initiator ? { send: c1, receive: c2 } : { send: c2, receive: c1 };
  }

  #writeE(): Buffer {
    this.#ss.mixHash(this.#e.pub);
    this.#ss.mixKey(this.#e.pub);
    return this.#e.pub;
  }

  #readE(message: Buffer): void {
    this.#re = Buffer.from(message.subarray(0, DH_LENGTH));
    this.#ss.mixHash(this.#re);
    this.#ss.mixKey(this.#re);
  }
}
