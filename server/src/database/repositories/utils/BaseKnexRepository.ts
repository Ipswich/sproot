import { Knex } from "knex";

export abstract class BaseKnexRepository {
  protected readonly connection: Knex;

  protected constructor(connection: Knex) {
    this.connection = connection;
  }

  protected async insertAndGetIdAsync(
    tableName: string,
    values: Record<string, unknown>,
  ): Promise<number> {
    const result = await this.connection(tableName)
      .insert(values)
      .returning<{ id: number }[]>("id");
    if (!result[0]?.id) {
      throw new Error(`Insert into "${tableName}" returned no id`);
    }
    return result[0].id;
  }

  protected getCurrentTimestampValue(): Date {
    return new Date();
  }
}
