import { generateInterserviceAuthenticationToken } from "@sproot/common/utility/InterserviceAuthentication";

/**
 * Headers for every request to a camera. Sproot's camera service checks the token only when told to, and other
 * cameras ignore it. `fetch` drops an Authorization header when a redirect leads to another origin.
 */
export function createCameraRequestHeaders(): Record<string, string> {
  const key = process.env["INTERSERVICE_AUTHENTICATION_KEY"];
  return key ? { Authorization: `Bearer ${generateInterserviceAuthenticationToken(key)}` } : {};
}
