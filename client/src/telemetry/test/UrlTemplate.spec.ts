import { type ReadableSpan, TracerProvider } from "@opentelemetry/sdk-trace";
import { ATTR_URL_FULL } from "@opentelemetry/semantic-conventions";
import { describe, expect, it } from "vitest";
import {
  createUrlTemplateSpanProcessor,
  getUrlTemplate,
  URL_TEMPLATE_ATTRIBUTE,
} from "../UrlTemplate";

const API = "http://sproot.local/api/v2";

describe("getUrlTemplate", () => {
  it.each([
    ["/sensors", "/sensors"],
    ["/outputs/12/data?start=2026-01-01", "/outputs/{id}/data"],
    [
      "/automations/3/conditions/time/45",
      "/automations/{id}/conditions/time/{id}",
    ],
    [
      "/system/backups/download/2026-01-01.sproot",
      "/system/backups/download/{file}",
    ],
    [
      "/subcontrollers/firmware/esp32/binary",
      "/subcontrollers/firmware/esp32/binary",
    ],
  ])("groups %s as %s", (path, template) => {
    expect(getUrlTemplate(`${API}${path}`)).toBe(`/api/v2${template}`);
  });
});

describe("createUrlTemplateSpanProcessor", () => {
  const startSpan = (attributes: Record<string, string>) => {
    const provider = new TracerProvider({
      spanProcessors: [createUrlTemplateSpanProcessor()],
    });
    const span = provider.getTracer("test").startSpan("test", { attributes });
    span.end();
    return (span as unknown as ReadableSpan).attributes;
  };

  it("adds the template to a span that starts with a URL", () => {
    expect(startSpan({ [ATTR_URL_FULL]: `${API}/sensors/7` })).toHaveProperty(
      [URL_TEMPLATE_ATTRIBUTE],
      "/api/v2/sensors/{id}",
    );
  });

  it.each([{}, { [ATTR_URL_FULL]: "not a URL" }])(
    "leaves a span with the attributes %o as it is",
    (attributes: Record<string, string>) => {
      expect(startSpan(attributes)).toEqual(attributes);
    },
  );
});
