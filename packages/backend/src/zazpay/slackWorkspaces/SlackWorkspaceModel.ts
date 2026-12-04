import { NotFoundError, ParameterError } from '@lightdash/common';
import type { Installation } from '@slack/bolt';
import { Knex } from 'knex';

export const SlackWorkspacesTableName = 'zazpay_slack_workspaces';
export const SlackWorkspaceProjectsTableName =
    'zazpay_slack_workspace_projects';
export const SlackChannelTeamsTableName = 'zazpay_slack_channel_teams';

type DbSlackWorkspace = {
    slack_team_id: string;
    organization_uuid: string;
    installation: Installation;
    created_by_user_uuid: string | null;
    created_at: Date;
};

export type SecondarySlackWorkspace = {
    teamId: string;
    organizationUuid: string;
    installation: Installation;
    createdByUserUuid: string | null;
    createdAt: Date;
    projectUuids: string[];
};

const toWorkspace = (
    row: DbSlackWorkspace,
    projectUuids: string[],
): SecondarySlackWorkspace => ({
    teamId: row.slack_team_id,
    organizationUuid: row.organization_uuid,
    installation: row.installation,
    createdByUserUuid: row.created_by_user_uuid,
    createdAt: row.created_at,
    projectUuids,
});

const CACHE_MS = 60_000;

// Secondary Slack workspaces of an organization (the primary one stays in slack_auth_tokens),
// the projects mapped to each and the channels known to belong to each.
export class SlackWorkspaceModel {
    private readonly database: Knex;

    private readonly teamCache = new Map<
        string,
        { value: SecondarySlackWorkspace | null; at: number }
    >();

    private readonly channelCache = new Map<
        string,
        { value: string | null; at: number }
    >();

    constructor(database: Knex) {
        this.database = database;
    }

    private clearCaches() {
        this.teamCache.clear();
        this.channelCache.clear();
    }

    async findSecondary(
        teamId: string,
    ): Promise<SecondarySlackWorkspace | null> {
        const cached = this.teamCache.get(teamId);
        if (cached && Date.now() - cached.at < CACHE_MS) return cached.value;
        const row = await this.database<DbSlackWorkspace>(
            SlackWorkspacesTableName,
        )
            .where('slack_team_id', teamId)
            .first();
        const value = row
            ? toWorkspace(
                  row,
                  await this.database(SlackWorkspaceProjectsTableName)
                      .where('slack_team_id', teamId)
                      .pluck('project_uuid'),
              )
            : null;
        this.teamCache.set(teamId, { value, at: Date.now() });
        return value;
    }

    async listSecondaries(
        organizationUuid: string,
    ): Promise<SecondarySlackWorkspace[]> {
        const rows = await this.database<DbSlackWorkspace>(
            SlackWorkspacesTableName,
        )
            .where('organization_uuid', organizationUuid)
            .orderBy('created_at');
        const mappings: { slack_team_id: string; project_uuid: string }[] =
            await this.database(SlackWorkspaceProjectsTableName)
                .whereIn(
                    'slack_team_id',
                    rows.map((r) => r.slack_team_id),
                )
                .select('slack_team_id', 'project_uuid');
        return rows.map((row) =>
            toWorkspace(
                row,
                mappings
                    .filter((m) => m.slack_team_id === row.slack_team_id)
                    .map((m) => m.project_uuid),
            ),
        );
    }

    async upsertSecondary(args: {
        teamId: string;
        organizationUuid: string;
        installation: Installation;
        createdByUserUuid: string | null;
    }): Promise<void> {
        const existing = await this.database<DbSlackWorkspace>(
            SlackWorkspacesTableName,
        )
            .where('slack_team_id', args.teamId)
            .first();
        if (existing && existing.organization_uuid !== args.organizationUuid) {
            throw new ParameterError(
                'This Slack workspace is already connected to another organization',
            );
        }
        await this.database(SlackWorkspacesTableName)
            .insert({
                slack_team_id: args.teamId,
                organization_uuid: args.organizationUuid,
                installation: JSON.stringify(args.installation),
                created_by_user_uuid: args.createdByUserUuid,
            })
            .onConflict('slack_team_id')
            .merge(['installation', 'created_by_user_uuid']);
        this.clearCaches();
    }

    async deleteSecondary(teamId: string): Promise<void> {
        await this.database(SlackWorkspacesTableName)
            .where('slack_team_id', teamId)
            .delete();
        this.clearCaches();
    }

    async setProjects(
        organizationUuid: string,
        teamId: string,
        projectUuids: string[],
    ): Promise<void> {
        const workspace = await this.findSecondary(teamId);
        if (!workspace || workspace.organizationUuid !== organizationUuid) {
            throw new NotFoundError(`Slack workspace ${teamId} not found`);
        }
        const unique = [...new Set(projectUuids)];
        const found: string[] = await this.database('projects')
            .join(
                'organizations',
                'projects.organization_id',
                'organizations.organization_id',
            )
            .where('organizations.organization_uuid', organizationUuid)
            .whereIn('projects.project_uuid', unique)
            .pluck('projects.project_uuid');
        const missing = unique.filter((uuid) => !found.includes(uuid));
        if (missing.length > 0) {
            throw new ParameterError(
                `Projects not in this organization: ${missing.join(', ')}`,
            );
        }
        await this.database.transaction(async (trx) => {
            await trx(SlackWorkspaceProjectsTableName)
                .where('slack_team_id', teamId)
                .delete();
            if (unique.length === 0) return;
            await trx(SlackWorkspaceProjectsTableName)
                .insert(
                    unique.map((projectUuid) => ({
                        project_uuid: projectUuid,
                        slack_team_id: teamId,
                    })),
                )
                // A project belongs to one workspace: mapping it here moves it.
                .onConflict('project_uuid')
                .merge(['slack_team_id']);
        });
        this.clearCaches();
    }

    async findTeamForProject(projectUuid: string): Promise<string | null> {
        const row = await this.database<{ slack_team_id: string }>(
            SlackWorkspaceProjectsTableName,
        )
            .where('project_uuid', projectUuid)
            .first('slack_team_id');
        return row?.slack_team_id ?? null;
    }

    async findTeamForChannel(channelId: string): Promise<string | null> {
        const cached = this.channelCache.get(channelId);
        if (cached && Date.now() - cached.at < CACHE_MS) return cached.value;
        const row = await this.database<{ slack_team_id: string }>(
            SlackChannelTeamsTableName,
        )
            .where('channel_id', channelId)
            .first('slack_team_id');
        const value = row?.slack_team_id ?? null;
        this.channelCache.set(channelId, { value, at: Date.now() });
        return value;
    }

    async recordChannels(teamId: string, channelIds: string[]): Promise<void> {
        const unique = [...new Set(channelIds.filter(Boolean))];
        if (unique.length === 0) return;
        const fresh = unique.filter(
            (id) => this.channelCache.get(id)?.value !== teamId,
        );
        if (fresh.length === 0) return;
        for (let i = 0; i < fresh.length; i += 1000) {
            // eslint-disable-next-line no-await-in-loop
            await this.database(SlackChannelTeamsTableName)
                .insert(
                    fresh.slice(i, i + 1000).map((channelId) => ({
                        channel_id: channelId,
                        slack_team_id: teamId,
                        updated_at: new Date(),
                    })),
                )
                .onConflict('channel_id')
                .merge(['slack_team_id', 'updated_at']);
        }
        fresh.forEach((id) =>
            this.channelCache.set(id, { value: teamId, at: Date.now() }),
        );
    }
}
