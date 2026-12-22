import type { Express } from "express";
import type { Server } from "http";

/**
 * Listens on the address in `LISTEN_ADDRESS`, or on every interface when it is unset or empty.
 * Express passes a failure to listen, such as an address this machine does not have, to the callback.
 */
export function listenForRequests(
  app: Express,
  port: number,
  onListening: (error?: Error) => void,
): Server {
  const address = process.env["LISTEN_ADDRESS"]?.trim();
  return address ? app.listen(port, address, onListening) : app.listen(port, onListening);
}
