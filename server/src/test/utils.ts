import { assert } from "chai";
import request from "supertest";
import { IOutputBase } from "@sproot/common/outputs/IOutputBase";
import { OutputList } from "../outputs/list/OutputList";
import { server } from "./setup";

const TRACE_ID = /^[0-9a-f]{32}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type ApiResponse = { body: Record<string, unknown>; headers: Record<string, string> };

/** Checks the X-Request-Id header that every API response sends, file downloads included. */
export function validateRequestIdHeader(response: Pick<ApiResponse, "headers">): string {
  const requestId = response.headers["x-request-id"];
  assert.isString(requestId);
  assert.isTrue(
    TRACE_ID.test(requestId!) || UUID.test(requestId!),
    `X-Request-Id ${requestId} is neither a trace ID nor a UUID`,
  );
  return requestId!;
}

export function validateMiddlewareValues(response: ApiResponse) {
  assert.equal(response.body["requestId"], validateRequestIdHeader(response));
  assert.isNotNull(response.body["timestamp"]);
  assert.isNotNull(response.body["statusCode"]);
}

const requestValidationEnabled = process.env["OPENAPI_VALIDATE_REQUESTS"]?.toLowerCase() === "true";

/**
 * The expected detail of a rejected request. With OpenAPI request validation on, the validator
 * rejects the request before the handler runs and reports its own detail.
 */
export function validationDetail(handlerDetail: string, validatorDetail: string): string {
  return requestValidationEnabled ? validatorDetail : handlerDetail;
}

export const flushAsync = () => new Promise((resolve) => setImmediate(resolve));

export const delayAsync = (milliseconds: number) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

/** Polls `GET /api/v2/outputs/:id` until the output matches the predicate, and fails if it never does. */
export async function waitForOutputAsync(
  outputId: number,
  predicate: (output: IOutputBase) => boolean,
  attempts = 20,
): Promise<IOutputBase> {
  let lastOutput: IOutputBase | undefined;

  for (let attempt = 0; attempt < attempts; attempt++) {
    const response = await request(server).get(`/api/v2/outputs/${outputId}`).expect(200);
    lastOutput = response.body["content"].data[0] as IOutputBase;

    if (predicate(lastOutput)) {
      validateMiddlewareValues(response);
      return lastOutput;
    }

    await delayAsync(25);
  }

  assert.fail(`Timed out waiting for output ${outputId}: ${JSON.stringify(lastOutput)}`);
}

/** Polls the output list's in-memory data until the output matches the predicate, and fails if it never does. */
export async function waitForOutputDataAsync(
  outputList: OutputList,
  outputId: number,
  predicate: (output: IOutputBase) => boolean,
  attempts = 40,
): Promise<IOutputBase> {
  let lastOutput: IOutputBase | undefined;

  for (let attempt = 0; attempt < attempts; attempt++) {
    lastOutput = outputList.outputData[outputId.toString()];

    if (lastOutput && predicate(lastOutput)) {
      return lastOutput;
    }

    await delayAsync(25);
  }

  assert.fail(`Timed out waiting for output data ${outputId}: ${JSON.stringify(lastOutput)}`);
}
