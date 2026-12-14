import { assert } from "chai";
import { readFileSync } from "node:fs";
import path from "node:path";

import { NOISE_PROTOCOL_NAME } from "@sproot/common/esp32/Protocol";
import {
  CipherState,
  generateKeypair,
  HandshakeState,
  keypairFromPrivate,
  NoiseError,
} from "../Noise";

interface NoiseVector {
  protocol_name: string;
  init_prologue: string;
  init_psks: string[];
  init_ephemeral: string;
  resp_prologue: string;
  resp_psks: string[];
  resp_ephemeral: string;
  handshake_hash: string;
  messages: { payload: string; ciphertext: string }[];
}

const vectors = JSON.parse(
  readFileSync(
    path.join(__dirname, "../../../../common/fixtures/esp32/noise-nnpsk0-vectors.json"),
    "utf8",
  ),
) as NoiseVector[];
const vector = vectors.find((v) => v.protocol_name === NOISE_PROTOCOL_NAME)!;
const hex = (value: string) => Buffer.from(value, "hex");
const EMPTY = Buffer.alloc(0);

function vectorPair() {
  const initiator = new HandshakeState({
    initiator: true,
    prologue: hex(vector.init_prologue),
    psk: hex(vector.init_psks[0]!),
    ephemeral: hex(vector.init_ephemeral),
  });
  const responder = new HandshakeState({
    initiator: false,
    prologue: hex(vector.resp_prologue),
    psk: hex(vector.resp_psks[0]!),
    ephemeral: hex(vector.resp_ephemeral),
  });
  return { initiator, responder };
}

function handshake(psk = Buffer.alloc(32, 7), responderPsk = psk, prologue = Buffer.from("p")) {
  const initiator = new HandshakeState({ initiator: true, prologue, psk });
  const responder = new HandshakeState({ initiator: false, prologue, psk: responderPsk });
  responder.readMessage(initiator.writeMessage());
  initiator.readMessage(responder.writeMessage());
  return { initiator: initiator.split(), responder: responder.split() };
}

describe("Noise.ts tests", function () {
  it("matches the Noise_NNpsk0_25519_AESGCM_SHA256 test vector in both roles", function () {
    assert.exists(vector);
    const { initiator, responder } = vectorPair();
    const [m0, m1, ...transport] = vector.messages;

    assert.equal(initiator.writeMessage(hex(m0!.payload)).toString("hex"), m0!.ciphertext);
    assert.equal(responder.readMessage(hex(m0!.ciphertext)).toString("hex"), m0!.payload);
    assert.equal(responder.writeMessage(hex(m1!.payload)).toString("hex"), m1!.ciphertext);
    assert.equal(initiator.readMessage(hex(m1!.ciphertext)).toString("hex"), m1!.payload);
    assert.isTrue(initiator.complete);
    assert.isTrue(responder.complete);
    assert.equal(initiator.handshakeHash.toString("hex"), vector.handshake_hash);
    assert.equal(responder.handshakeHash.toString("hex"), vector.handshake_hash);

    const init = initiator.split();
    const resp = responder.split();
    transport.forEach((message, index) => {
      const [sender, receiver] = index % 2 === 0 ? [init, resp] : [resp, init];
      const ciphertext = sender.send.encryptWithAd(EMPTY, hex(message.payload));
      assert.equal(ciphertext.toString("hex"), message.ciphertext);
      assert.equal(
        receiver.receive.decryptWithAd(EMPTY, ciphertext).toString("hex"),
        message.payload,
      );
    });
  });

  it("derives the public key from a private key", function () {
    const generated = generateKeypair();
    assert.lengthOf(generated.priv, 32);
    assert.deepEqual(keypairFromPrivate(generated.priv).pub, generated.pub);
  });

  it("completes a handshake with empty payloads and carries messages both ways", function () {
    const { initiator, responder } = handshake();

    const request = initiator.send.encryptWithAd(EMPTY, Buffer.from('{"id":1,"op":"ping"}'));
    assert.equal(
      responder.receive.decryptWithAd(EMPTY, request).toString(),
      '{"id":1,"op":"ping"}',
    );
    const empty = responder.send.encryptWithAd(EMPTY, EMPTY);
    assert.lengthOf(empty, 16);
    assert.lengthOf(initiator.receive.decryptWithAd(EMPTY, empty), 0);
  });

  it("fails the handshake when the keys differ", function () {
    const initiator = new HandshakeState({
      initiator: true,
      prologue: Buffer.from("p"),
      psk: Buffer.alloc(32, 1),
    });
    const responder = new HandshakeState({
      initiator: false,
      prologue: Buffer.from("p"),
      psk: Buffer.alloc(32, 2),
    });
    assert.throws(() => responder.readMessage(initiator.writeMessage()), NoiseError);
  });

  it("fails the handshake when the prologues differ", function () {
    const initiator = new HandshakeState({
      initiator: true,
      prologue: Buffer.from("sproot/1"),
      psk: Buffer.alloc(32, 1),
    });
    const responder = new HandshakeState({
      initiator: false,
      prologue: Buffer.from("sproot/2"),
      psk: Buffer.alloc(32, 1),
    });
    assert.throws(() => responder.readMessage(initiator.writeMessage()), NoiseError);
  });

  it("refuses messages out of turn, short messages, splitting early and short keys", function () {
    const initiator = new HandshakeState({
      initiator: true,
      prologue: EMPTY,
      psk: Buffer.alloc(32),
    });
    assert.throws(() => initiator.split(), NoiseError);
    assert.throws(() => initiator.readMessage(Buffer.alloc(48)), NoiseError);
    initiator.writeMessage();
    assert.throws(() => initiator.writeMessage(), NoiseError);
    assert.throws(() => initiator.readMessage(Buffer.alloc(47)), NoiseError);
    assert.throws(
      () => new HandshakeState({ initiator: true, prologue: EMPTY, psk: Buffer.alloc(31) }),
      NoiseError,
    );
  });

  it("rejects tampered, short, replayed and reordered transport messages", function () {
    const { initiator, responder } = handshake();
    const first = initiator.send.encryptWithAd(EMPTY, Buffer.from("one"));
    const second = initiator.send.encryptWithAd(EMPTY, Buffer.from("two"));

    const tampered = Buffer.from(first);
    tampered[0]! ^= 1;
    assert.throws(() => responder.receive.decryptWithAd(EMPTY, tampered), NoiseError);
    assert.throws(() => responder.receive.decryptWithAd(EMPTY, Buffer.alloc(15)), NoiseError);
    assert.throws(() => responder.receive.decryptWithAd(EMPTY, second), NoiseError);
    assert.equal(responder.receive.decryptWithAd(EMPTY, first).toString(), "one");
    assert.throws(() => responder.receive.decryptWithAd(EMPTY, first), NoiseError);
    assert.equal(responder.receive.decryptWithAd(EMPTY, second).toString(), "two");
  });

  it("passes data through a cipher state without a key", function () {
    const cipher = new CipherState();
    assert.isFalse(cipher.hasKey());
    assert.equal(cipher.encryptWithAd(EMPTY, Buffer.from("x")).toString(), "x");
    assert.equal(cipher.decryptWithAd(EMPTY, Buffer.from("y")).toString(), "y");
  });
});
