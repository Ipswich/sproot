import { assert } from "chai";
import request from "supertest";
import { IOutputBase } from "@sproot/common/outputs/IOutputBase";
import { OutputList } from "../outputs/list/OutputList";
import { server } from "./setup";

export function validateMiddlewareValues(response: { body: Record<string, unknown> }) {
  assert.isNotNull(response.body["requestId"]);
  assert.isNotNull(response.body["timestamp"]);
  assert.isNotNull(response.body["statusCode"]);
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
