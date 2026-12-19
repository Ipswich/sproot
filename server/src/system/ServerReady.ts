import * as winston from "winston";

/**
 * Reports that the server is accepting requests, and logs how long it took to start. The message
 * also goes to the console, which shows the log only while debug logging is on.
 */
export function logServerListening(
  logger: winston.Logger,
  port: number,
  startupSeconds: number = process.uptime(),
): void {
  const message = `Sproot server listening on port ${port}!`;
  logger.info(message, { durationMs: Math.round(startupSeconds * 1000) });
  console.log(message);
}
