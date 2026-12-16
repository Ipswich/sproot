import type { Knex } from "knex";

/**
 * Adds the hotspot password sent with a pending key, stored encrypted. It replaces `hotspotPassword` once the device
 * accepts it, so a setup that fails part way leaves the password the device still uses.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable("subcontrollers", (table) => {
    table.text("pendingHotspotPassword").nullable();
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable("subcontrollers", (table) => {
    table.dropColumn("pendingHotspotPassword");
  });
}
