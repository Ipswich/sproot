import { Knex } from "knex";
import type { TableRows, WrittenRow } from "../../Rows";

type TableWithId = {
  [Name in keyof TableRows]: TableRows[Name] extends { id: number } ? Name : never;
}[keyof TableRows];

type Table<Row> = Knex.CompositeTableType<Row, WrittenRow<Row>, WrittenRow<Row>>;

/** Starts a query on a table, with its columns checked against the table's row type. */
export function queryTable<Name extends keyof TableRows>(connection: Knex, name: Name) {
  return connection<Table<TableRows[Name]>>(name);
}

export abstract class BaseKnexRepository {
  protected readonly connection: Knex;

  protected constructor(connection: Knex) {
    this.connection = connection;
  }

  /** Starts a query on a table, with its columns checked against the table's row type. */
  protected table<Name extends keyof TableRows>(name: Name) {
    return queryTable(this.connection, name);
  }

  protected async insertAndGetIdAsync<Name extends TableWithId>(
    tableName: Name,
    values: WrittenRow<TableRows[Name]>,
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
