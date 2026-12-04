import { NotFoundError } from '@lightdash/common';
import type { Installation, InstallationQuery } from '@slack/bolt';
import { Knex } from 'knex';
import { CommercialSlackAuthenticationModel } from '../../ee/models/CommercialSlackAuthenticationModel';
import Logger from '../../logging/logger';
import { getSlackTeamFromContext } from './slackTeamContext';
import { SlackWorkspaceModel } from './SlackWorkspaceModel';
import { registerSlackWorkspaceModel } from './slackWorkspaceRegistry';

export const SECONDARY_INSTALL_FLAG = 'zazpaySlackWorkspace';

const teamIdOf = (installation: Installation): string | null =>
    (installation.isEnterpriseInstall
        ? installation.enterprise?.id
        : installation.team?.id) ?? null;

const parseMetadata = (installation: Installation): Record<string, unknown> => {
    try {
        return JSON.parse(installation.metadata || '{}');
    } catch {
        return {};
    }
};

// Upstream's model keeps one Slack installation per organization (slack_auth_tokens, the
// "primary" one: zazpay's). This subclass adds secondary workspaces (PrestaVale's) kept in
// zazpay_slack_workspaces: lookups by team fall back to them, and lookups by organization
// return the secondary installation while the current work belongs to that team
// (slackTeamContext). Wired in ee/index.ts.
export class ZazpaySlackAuthenticationModel extends CommercialSlackAuthenticationModel {
    readonly workspaces: SlackWorkspaceModel;

    constructor(args: { database: Knex }) {
        super(args);
        this.workspaces = new SlackWorkspaceModel(args.database);
        registerSlackWorkspaceModel(this.workspaces);
    }

    private async secondaryForOrganization(organizationUuid: string) {
        const teamId = getSlackTeamFromContext();
        if (!teamId) return null;
        const workspace = await this.workspaces.findSecondary(teamId);
        return workspace?.organizationUuid === organizationUuid
            ? workspace
            : null;
    }

    async createInstallation(installation: Installation) {
        const teamId = teamIdOf(installation);
        const metadata = parseMetadata(installation);
        const organizationUuid =
            typeof metadata.organizationUuid === 'string'
                ? metadata.organizationUuid
                : null;
        if (teamId && organizationUuid) {
            const existing = await this.workspaces.findSecondary(teamId);
            const primaryTeamId = await this.getSlackTeamIdFromOrganizationUuid(
                organizationUuid,
            ).catch(() => null);
            // A reinstall of a secondary workspace refreshes it; an install started from the
            // "add workspace" endpoint adds one unless it is the primary workspace itself.
            if (
                (existing && existing.organizationUuid === organizationUuid) ||
                (metadata[SECONDARY_INSTALL_FLAG] === 'secondary' &&
                    primaryTeamId !== null &&
                    primaryTeamId !== teamId)
            ) {
                await this.workspaces.upsertSecondary({
                    teamId,
                    organizationUuid,
                    installation,
                    createdByUserUuid:
                        typeof metadata.userUuid === 'string'
                            ? metadata.userUuid
                            : (existing?.createdByUserUuid ?? null),
                });
                Logger.info(
                    `Stored secondary Slack workspace ${teamId} for organization ${organizationUuid}`,
                );
                return;
            }
        }
        await super.createInstallation(installation);
    }

    async getInstallation(installQuery: InstallationQuery<boolean>) {
        try {
            return await super.getInstallation(installQuery);
        } catch (e) {
            const workspace = installQuery.teamId
                ? await this.workspaces.findSecondary(installQuery.teamId)
                : null;
            if (e instanceof NotFoundError && workspace) {
                return workspace.installation;
            }
            throw e;
        }
    }

    async getSlackUserId(installQuery: InstallationQuery<boolean>) {
        try {
            return await super.getSlackUserId(installQuery);
        } catch (e) {
            const workspace = installQuery.teamId
                ? await this.workspaces.findSecondary(installQuery.teamId)
                : null;
            if (e instanceof NotFoundError && workspace?.installation.user) {
                return workspace.installation.user.id;
            }
            throw e;
        }
    }

    async getOrganizationUuidFromTeamId(teamId: string) {
        try {
            return await super.getOrganizationUuidFromTeamId(teamId);
        } catch (e) {
            const workspace = await this.workspaces.findSecondary(teamId);
            if (e instanceof NotFoundError && workspace) {
                return workspace.organizationUuid;
            }
            throw e;
        }
    }

    async getUserUuid(teamId: string) {
        try {
            return await super.getUserUuid(teamId);
        } catch (e) {
            const workspace = await this.workspaces.findSecondary(teamId);
            if (e instanceof NotFoundError && workspace?.createdByUserUuid) {
                return workspace.createdByUserUuid;
            }
            throw e;
        }
    }

    async getUnfurlsEnabled(teamId: string): Promise<boolean> {
        const workspace = await this.workspaces.findSecondary(teamId);
        if (!workspace) return super.getUnfurlsEnabled(teamId);
        // Settings are organization-wide; they live on the primary installation.
        const primary = await super.getInstallationFromOrganizationUuid(
            workspace.organizationUuid,
        );
        return primary?.unfurlsEnabled ?? true;
    }

    async deleteInstallation(installQuery: InstallationQuery<boolean>) {
        const teamId =
            installQuery.teamId ??
            (installQuery as unknown as Installation).team?.id;
        const workspace = teamId
            ? await this.workspaces.findSecondary(teamId)
            : null;
        if (workspace) {
            await this.workspaces.deleteSecondary(workspace.teamId);
            return;
        }
        await super.deleteInstallation(installQuery);
    }

    async getInstallationFromOrganizationUuid(organizationUuid: string) {
        const primary = await super.getInstallationFromOrganizationUuid(
            organizationUuid,
        );
        const workspace = primary
            ? await this.secondaryForOrganization(organizationUuid)
            : null;
        if (!primary || !workspace) return primary;
        return {
            ...primary,
            appId: workspace.installation.appId ?? primary.appId,
            slackTeamName: workspace.installation.team?.name || 'Slack',
            token: workspace.installation.bot?.token,
            scopes: workspace.installation.bot?.scopes || [],
        };
    }

    async getRawInstallationFromOrganizationUuid(organizationUuid: string) {
        const workspace = await this.secondaryForOrganization(organizationUuid);
        return workspace
            ? workspace.installation
            : super.getRawInstallationFromOrganizationUuid(organizationUuid);
    }

    async getSlackTeamIdFromOrganizationUuid(organizationUuid: string) {
        const workspace = await this.secondaryForOrganization(organizationUuid);
        return workspace
            ? workspace.teamId
            : super.getSlackTeamIdFromOrganizationUuid(organizationUuid);
    }
}
