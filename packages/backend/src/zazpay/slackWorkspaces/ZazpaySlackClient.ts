import { getErrorMessage } from '@lightdash/common';
import type { WebClient } from '@slack/web-api';
import type { Express } from 'express';
import { SlackClientArguments } from '../../clients/Slack/SlackClient';
import { CommercialSlackClient } from '../../ee/clients/Slack/SlackClient';
import Logger from '../../logging/logger';
import { getPayloadChannels, SECONDARY_CHANNEL_PREFIX } from './routing';
import { RoutingWebClient } from './RoutingWebClient';
import { runWithSlackTeam } from './slackTeamContext';
import { ZazpaySlackAuthenticationModel } from './ZazpaySlackAuthenticationModel';

type ZazpaySlackClientArguments = Omit<
    SlackClientArguments,
    'slackAuthenticationModel'
> & {
    slackAuthenticationModel: ZazpaySlackAuthenticationModel;
};

type CachedChannel = Awaited<
    ReturnType<CommercialSlackClient['fetchAllChannelsForCache']>
>[number];

// Slack client that serves several Slack workspaces per organization (see
// zazpay/README.md › slackWorkspaces). Wired in ee/index.ts.
export class ZazpaySlackClient extends CommercialSlackClient {
    slackAuthenticationModel: ZazpaySlackAuthenticationModel;

    constructor(args: ZazpaySlackClientArguments) {
        super(args);
        this.slackAuthenticationModel = args.slackAuthenticationModel;
    }

    private get workspaces() {
        return this.slackAuthenticationModel.workspaces;
    }

    // Every call picks the token of the workspace it targets (RoutingWebClient).
    async getWebClient(organizationUuid: string): Promise<WebClient> {
        const client = await super.getWebClient(organizationUuid);
        return new RoutingWebClient(client.token, {
            organizationUuid,
            workspaces: this.workspaces,
        });
    }

    // Streams name their recipient's team: run them as the channel's workspace.
    async startAgentStream(
        args: Parameters<CommercialSlackClient['startAgentStream']>[0],
    ) {
        const teamId = await this.workspaces.findTeamForChannel(args.channelId);
        return runWithSlackTeam(teamId, () => super.startAgentStream(args));
    }

    // The channel cache (and the channel picker) also lists every secondary workspace's
    // channels and users, prefixed with the workspace name, and records which workspace
    // each belongs to.
    async fetchAllChannelsForCache(
        organizationUuid: string,
    ): Promise<CachedChannel[]> {
        const channels = await super.fetchAllChannelsForCache(organizationUuid);
        const secondaries =
            await this.workspaces.listSecondaries(organizationUuid);
        for (const workspace of secondaries) {
            try {
                // eslint-disable-next-line no-await-in-loop
                const fetched = await runWithSlackTeam(workspace.teamId, () =>
                    super.fetchAllChannelsForCache(organizationUuid),
                );
                // eslint-disable-next-line no-await-in-loop
                await this.workspaces.recordChannels(
                    workspace.teamId,
                    fetched.map((c) => c.channelId),
                );
                const prefix = SECONDARY_CHANNEL_PREFIX(
                    workspace.installation.team?.name ?? workspace.teamId,
                );
                channels.push(
                    ...fetched.map((c) => ({
                        ...c,
                        channelName: `${prefix}${c.channelName}`,
                    })),
                );
            } catch (e) {
                Logger.warn(
                    `Slack channel sync skipped secondary workspace ${workspace.teamId}: ${getErrorMessage(e)}`,
                );
            }
        }
        return channels;
    }

    // Incoming events from any workspace run in that workspace's context; channels and users
    // seen in a secondary workspace are recorded so later replies go through it.
    async start(expressApp: Express) {
        await super.start(expressApp);
        this.getApp()?.use(async ({ context, body, next }) => {
            const teamId = context.teamId ?? context.enterpriseId ?? null;
            if (teamId) {
                try {
                    const workspace =
                        await this.workspaces.findSecondary(teamId);
                    if (workspace) {
                        await this.workspaces.recordChannels(
                            teamId,
                            getPayloadChannels(body),
                        );
                    }
                } catch (e) {
                    Logger.warn(
                        `Could not record Slack channels for team ${teamId}: ${getErrorMessage(e)}`,
                    );
                }
            }
            await runWithSlackTeam(teamId, () => next());
        });
    }
}
