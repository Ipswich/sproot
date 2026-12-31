import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  await knex.schema.dropViewIfExists("output_actions_view");
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.createView("output_actions_view", (view) => {
    view.as(
      knex("automations")
        .join("output_actions", "automations.id", "output_actions.automation_id")
        .select(
          "automations.id as automationId",
          "output_actions.output_id as outputId",
          "output_actions.id as id",
          "automations.name as name",
          "output_actions.value as value",
          "output_actions.precedence as precedence",
          "automations.operator as operator",
          "automations.enabled as enabled",
        ),
    );
  });
}
