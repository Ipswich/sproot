import type { SpanProcessor } from "@opentelemetry/sdk-trace";
import { ATTR_URL_FULL } from "@opentelemetry/semantic-conventions";

export const URL_TEMPLATE_ATTRIBUTE = "url.template";

/** The path of a URL with its IDs and file names replaced, so requests to one endpoint group together. */
export function getUrlTemplate(url: string): string {
  return new URL(url).pathname
    .split("/")
    .map((segment) => {
      if (/^\d+$/.test(segment)) {
        return "{id}";
      }
      return segment.includes(".") ? "{file}" : segment;
    })
    .join("/");
}

/** Adds the URL template to spans that start with a URL, which are those of `fetch` requests. */
export function createUrlTemplateSpanProcessor(): SpanProcessor {
  return {
    onStart(span) {
      const url = span.attributes[ATTR_URL_FULL];
      if (typeof url === "string" && URL.canParse(url)) {
        span.setAttribute(URL_TEMPLATE_ATTRIBUTE, getUrlTemplate(url));
      }
    },
    onEnd() {},
    forceFlush: () => Promise.resolve(),
    shutdown: () => Promise.resolve(),
  };
}
