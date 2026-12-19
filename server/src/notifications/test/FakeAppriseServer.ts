import http from "http";
import { AddressInfo } from "net";

export type RecordedRequest = {
  method: string;
  path: string;
  headers: http.IncomingHttpHeaders;
  body: unknown;
};

/** An HTTP server on loopback that answers like the Apprise API and records what it receives. */
export class FakeAppriseServer {
  readonly requests: RecordedRequest[] = [];
  notifyStatus = 200;
  statusStatus = 200;
  responseDelayMs = 0;
  readonly #server: http.Server;

  private constructor() {
    this.#server = http.createServer((req, res) => this.#handle(req, res));
  }

  static async startAsync(): Promise<FakeAppriseServer> {
    const fake = new FakeAppriseServer();
    await new Promise<void>((resolve) => fake.#server.listen(0, "127.0.0.1", resolve));
    return fake;
  }

  get url(): string {
    return `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}`;
  }

  async closeAsync(): Promise<void> {
    this.#server.closeAllConnections();
    await new Promise<void>((resolve) => this.#server.close(() => resolve()));
  }

  #handle(req: http.IncomingMessage, res: http.ServerResponse): void {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      this.requests.push({
        method: req.method ?? "",
        path: req.url ?? "",
        headers: req.headers,
        body: text === "" ? undefined : JSON.parse(text),
      });
      const status = req.url === "/status" ? this.statusStatus : this.notifyStatus;
      setTimeout(() => {
        res.writeHead(status, { "Content-Type": "text/plain" });
        res.end(status === 200 ? "OK" : "failed");
      }, this.responseDelayMs);
    });
  }
}
