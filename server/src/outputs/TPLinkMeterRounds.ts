import type { TPLinkConnection } from "./TPLinkConnection";

const FAILED_ROUNDS_BEFORE_PAUSE = 3;
/** With a round every 10 seconds, a silent device is tried once a minute. */
const PAUSED_ROUNDS = 5;

export interface MeteredPlug {
  readonly id: number;
  /** Resolves to false when the device did not answer. */
  readPowerAsync(): Promise<boolean>;
}

/** Reads the meters of one TP-Link device, with fewer reads while it does not answer. */
export class TPLinkMeterRounds {
  #connection: TPLinkConnection;
  #lastReadId: number | null = null;
  #failedRounds = 0;
  #roundsToSkip = 0;

  constructor(connection: TPLinkConnection) {
    this.#connection = connection;
  }

  /** Stops at the first plug without an answer. The next round starts with the plug after it. */
  async runAsync(plugs: MeteredPlug[]): Promise<void> {
    if (this.#roundsToSkip > 0 && this.#connection.isSilent) {
      this.#roundsToSkip--;
      return;
    }

    let hasAnswer = false;
    for (const plug of this.#startingAfterLastRead(plugs)) {
      this.#lastReadId = plug.id;
      if (!(await plug.readPowerAsync())) {
        break;
      }
      hasAnswer = true;
    }

    this.#failedRounds = hasAnswer ? 0 : this.#failedRounds + 1;
    this.#roundsToSkip = this.#failedRounds >= FAILED_ROUNDS_BEFORE_PAUSE ? PAUSED_ROUNDS : 0;
  }

  #startingAfterLastRead(plugs: MeteredPlug[]): MeteredPlug[] {
    const start = plugs.findIndex(({ id }) => id === this.#lastReadId) + 1;
    return [...plugs.slice(start), ...plugs.slice(0, start)];
  }
}
