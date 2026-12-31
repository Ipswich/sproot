import type { DefaultResponseProperties } from "../api/v2/middleware/DefaultResponseProperties";

declare global {
  namespace Express {
    interface Locals {
      /** Set by the `addDefaultProperties` middleware, so it is absent when a request fails before that runs. */
      defaultProperties: DefaultResponseProperties;
    }
  }
}
