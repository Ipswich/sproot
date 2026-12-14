import type { Knex } from "knex";

/**
 * Replaces the subcontroller bearer token with the Noise device key, and adds the key awaiting its first handshake
 * and the setup hotspot's password. All three are stored encrypted. Existing devices start with no key, since the
 * firmware they run never received one.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable("subcontrollers", (table) => {
    table.dropColumn("secureToken");
    table.text("deviceKey").nullable();
    table.text("pendingDeviceKey").nullable();
    table.text("hotspotPassword").nullable();
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable("subcontrollers", (table) => {
    table.dropColumn("deviceKey");
    table.dropColumn("pendingDeviceKey");
    table.dropColumn("hotspotPassword");
    table.string("secureToken").nullable();
  });
}
