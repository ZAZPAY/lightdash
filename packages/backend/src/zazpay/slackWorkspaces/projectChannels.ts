import { ParameterError } from '@lightdash/common';
import type { SlackWorkspaceModel } from './SlackWorkspaceModel';

// A project's Slack deliveries may only target channels of the project's workspace (its
// mapped secondary workspace, or the primary one when unmapped). Channels never seen in a
// secondary workspace count as primary. For delivery validation (scheduler create/update).
export const getSlackChannelsOutsideProjectWorkspace = async (
    workspaces: Pick<
        SlackWorkspaceModel,
        'findTeamForProject' | 'findTeamForChannel'
    >,
    projectUuid: string,
    channelIds: string[],
): Promise<string[]> => {
    const projectTeam = await workspaces.findTeamForProject(projectUuid);
    const channelTeams = await Promise.all(
        channelIds.map(async (channelId) => ({
            channelId,
            teamId: await workspaces.findTeamForChannel(channelId),
        })),
    );
    return channelTeams
        .filter(({ teamId }) => teamId !== projectTeam)
        .map(({ channelId }) => channelId);
};

export const assertSlackChannelsInProjectWorkspace = async (
    workspaces: Pick<
        SlackWorkspaceModel,
        'findTeamForProject' | 'findTeamForChannel'
    >,
    projectUuid: string,
    channelIds: string[],
): Promise<void> => {
    const outside = await getSlackChannelsOutsideProjectWorkspace(
        workspaces,
        projectUuid,
        channelIds,
    );
    if (outside.length > 0) {
        throw new ParameterError(
            `These Slack channels belong to another company's Slack workspace and can't receive this project's deliveries: ${outside.join(', ')}`,
        );
    }
};
