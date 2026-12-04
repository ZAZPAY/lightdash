import { Knex } from 'knex';

// ZAZPAY fork (packages/backend/src/zazpay/slackWorkspaces): secondary Slack workspaces of an
// organization, the projects served by each and the channels known to belong to each. The
// primary installation stays in slack_auth_tokens, unchanged. Additive: new tables only.
const WORKSPACES = 'zazpay_slack_workspaces';
const WORKSPACE_PROJECTS = 'zazpay_slack_workspace_projects';
const CHANNEL_TEAMS = 'zazpay_slack_channel_teams';

export async function up(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.createTable(WORKSPACES, (table) => {
        table.text('slack_team_id').primary();
        table
            .uuid('organization_uuid')
            .notNullable()
            .references('organization_uuid')
            .inTable('organizations')
            .onDelete('CASCADE')
            .index();
        table.jsonb('installation').notNullable();
        table
            .uuid('created_by_user_uuid')
            .nullable()
            .references('user_uuid')
            .inTable('users')
            .onDelete('SET NULL')
            .index();
        table
            .timestamp('created_at', { useTz: false })
            .notNullable()
            .defaultTo(knex.fn.now());
    });
    await knex.schema.createTable(WORKSPACE_PROJECTS, (table) => {
        table
            .uuid('project_uuid')
            .primary()
            .references('project_uuid')
            .inTable('projects')
            .onDelete('CASCADE');
        table
            .text('slack_team_id')
            .notNullable()
            .references('slack_team_id')
            .inTable(WORKSPACES)
            .onDelete('CASCADE')
            .index();
        table
            .timestamp('created_at', { useTz: false })
            .notNullable()
            .defaultTo(knex.fn.now());
    });
    await knex.schema.createTable(CHANNEL_TEAMS, (table) => {
        table.text('channel_id').primary();
        table
            .text('slack_team_id')
            .notNullable()
            .references('slack_team_id')
            .inTable(WORKSPACES)
            .onDelete('CASCADE')
            .index();
        table
            .timestamp('updated_at', { useTz: false })
            .notNullable()
            .defaultTo(knex.fn.now());
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.dropTableIfExists(CHANNEL_TEAMS);
    await knex.schema.dropTableIfExists(WORKSPACE_PROJECTS);
    await knex.schema.dropTableIfExists(WORKSPACES);
}
