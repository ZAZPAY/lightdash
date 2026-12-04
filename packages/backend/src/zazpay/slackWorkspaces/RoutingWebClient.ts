import {
    WebClient,
    type FilesUploadV2Arguments,
    type WebAPICallOptions,
    type WebAPICallResult,
} from '@slack/web-api';
import { chooseSlackTeam, getTargetChannel } from './routing';
import { getSlackTeamFromContext, runWithSlackTeam } from './slackTeamContext';
import type { SlackWorkspaceModel } from './SlackWorkspaceModel';

// A WebClient for an organization that sends each call with the token of the workspace it
// targets: the workspace of the call's channel or user when it is a known secondary one,
// else the workspace of the current context, else the client's own (primary) token.
export class RoutingWebClient extends WebClient {
    private readonly organizationUuid: string;

    private readonly workspaces: SlackWorkspaceModel;

    constructor(
        token: string | undefined,
        args: { organizationUuid: string; workspaces: SlackWorkspaceModel },
    ) {
        super(token);
        this.organizationUuid = args.organizationUuid;
        this.workspaces = args.workspaces;
    }

    private async resolveSecondary(options?: Record<string, unknown>) {
        const channel = getTargetChannel(options);
        const teamId = chooseSlackTeam({
            channelTeamId: channel
                ? await this.workspaces.findTeamForChannel(channel)
                : null,
            contextTeamId: getSlackTeamFromContext(),
        });
        if (!teamId) return null;
        const workspace = await this.workspaces.findSecondary(teamId);
        return workspace?.organizationUuid === this.organizationUuid
            ? workspace
            : null;
    }

    async apiCall(
        method: string,
        options?: WebAPICallOptions,
    ): Promise<WebAPICallResult> {
        if (options?.token) return super.apiCall(method, options);
        const workspace = await this.resolveSecondary(options);
        const token = workspace?.installation.bot?.token;
        if (!workspace || !token) return super.apiCall(method, options);
        return runWithSlackTeam(workspace.teamId, () =>
            super.apiCall(method, { ...options, token }),
        );
    }

    // The upload runs several calls without a channel argument; keep them on the channel's
    // workspace.
    async filesUploadV2(
        options: FilesUploadV2Arguments,
    ): Promise<WebAPICallResult> {
        if (options.token) return super.filesUploadV2(options);
        const workspace = await this.resolveSecondary(
            options as unknown as Record<string, unknown>,
        );
        const token = workspace?.installation.bot?.token;
        if (!workspace || !token) return super.filesUploadV2(options);
        return runWithSlackTeam(workspace.teamId, () =>
            super.filesUploadV2({ ...options, token }),
        );
    }
}
