const APPRISE_URL_MAX_LENGTH = 2048;

const APPRISE_URL_PATTERN = /^([a-z0-9]{1,32}):\/\/\S+$/i;

/** Where Apprise starts a second URL: a comma or semicolon followed by another `scheme://`. */
const SECOND_URL_PATTERN = /[,;]+[a-z0-9]{1,32}:\/\//i;

type AppriseUrlValidation = { valid: true; scheme: string } | { valid: false; error: string };

/**
 * Checks that a value is one Apprise URL. Apprise splits a URL field into several URLs wherever a
 * comma, semicolon or whitespace is followed by another `scheme://`, so such values are rejected.
 * Which schemes are supported is left to Apprise. Error messages never repeat the URL, since it
 * carries credentials.
 */
function validateAppriseUrl(value: unknown): AppriseUrlValidation {
  if (typeof value !== "string" || value.trim() === "") {
    return { valid: false, error: "Apprise URL is required." };
  }
  if (value.length > APPRISE_URL_MAX_LENGTH) {
    return {
      valid: false,
      error: `Apprise URL must be at most ${APPRISE_URL_MAX_LENGTH} characters.`,
    };
  }
  const match = APPRISE_URL_PATTERN.exec(value);
  if (match == null) {
    return {
      valid: false,
      error: "Apprise URL must look like scheme://... and contain no spaces.",
    };
  }
  if (SECOND_URL_PATTERN.test(value)) {
    return { valid: false, error: "Apprise URL must contain exactly one URL." };
  }
  return { valid: true, scheme: match[1]!.toLowerCase() };
}

function maskAppriseUrl(scheme: string): string {
  return `${scheme}://•••`;
}

export { APPRISE_URL_MAX_LENGTH, maskAppriseUrl, validateAppriseUrl };
export type { AppriseUrlValidation };
