import {
    ForbiddenError,
    type SessionUser,
    type ZazpaySlackWorkspaces,
} from '@lightdash/common';
import type { SlackIntegrationService } from '../../services/SlackIntegrationService/SlackIntegrationService';
import type { SlackWorkspaceModel } from './SlackWorkspaceModel';
import { SECONDARY_INSTALL_FLAG } from './ZazpaySlackAuthenticationModel';

type Dependencies = {
    slackIntegrationService: Pick<
        SlackIntegrationService,
        'getInstallationFromOrganizationUuid' | 'getSlackInstallOptions'
    >;
    workspaces: Pick<
        SlackWorkspaceModel,
        'listSecondaries' | 'setProjects' | 'deleteSecondary' | 'findSecondary'
    >;
};

// Admin operations on an organization's Slack workspaces (org admins only).
export class SlackWorkspacesService {
    constructor(private readonly deps: Dependencies) {}

    private static assertAdmin(user: SessionUser): string {
        if (
            !user.organizationUuid ||
            user.ability.cannot('manage', 'Organization')
        ) {
            throw new ForbiddenError(
                'Only organization admins can manage Slack workspaces',
            );
        }
        return user.organizationUuid;
    }

    async list(user: SessionUser): Promise<ZazpaySlackWorkspaces> {
        const organizationUuid = SlackWorkspacesService.assertAdmin(user);
        const primary =
            await this.deps.slackIntegrationService.getInstallationFromOrganizationUuid(
                user,
            );
        const secondaries =
            await this.deps.workspaces.listSecondaries(organizationUuid);
        return {
            workspaces: [
                ...(primary
                    ? [
                          {
                              slackTeamId: null,
                              teamName: primary.slackTeamName,
                              isPrimary: true,
                              projectUuids: [],
                              createdAt: primary.createdAt ?? null,
                          },
                      ]
                    : []),
                ...secondaries.map((workspace) => ({
                    slackTeamId: workspace.teamId,
                    teamName: workspace.installation.team?.name ?? 'Slack',
                    isPrimary: false,
                    projectUuids: workspace.projectUuids,
                    createdAt: workspace.createdAt,
                })),
            ],
        };
    }

    // Options for Slack's OAuth install page; the callback stores the workspace as secondary.
    async getSecondaryInstallOptions(user: SessionUser) {
        SlackWorkspacesService.assertAdmin(user);
        const { slackOptions, metadata } =
            await this.deps.slackIntegrationService.getSlackInstallOptions(
                user,
            );
        return {
            slackOptions,
            metadata: {
                ...metadata,
                userUuid: user.userUuid,
                [SECONDARY_INSTALL_FLAG]: 'secondary',
            },
        };
    }

    async setProjects(
        user: SessionUser,
        slackTeamId: string,
        projectUuids: string[],
    ): Promise<ZazpaySlackWorkspaces> {
        const organizationUuid = SlackWorkspacesService.assertAdmin(user);
        await this.deps.workspaces.setProjects(
            organizationUuid,
            slackTeamId,
            projectUuids,
        );
        return this.list(user);
    }

    async remove(user: SessionUser, slackTeamId: string): Promise<void> {
        const organizationUuid = SlackWorkspacesService.assertAdmin(user);
        const workspace = await this.deps.workspaces.findSecondary(slackTeamId);
        if (workspace?.organizationUuid !== organizationUuid) {
            throw new ForbiddenError('Slack workspace not found');
        }
        await this.deps.workspaces.deleteSecondary(slackTeamId);
    }
}
