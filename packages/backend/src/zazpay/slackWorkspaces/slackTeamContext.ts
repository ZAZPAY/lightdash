import { AsyncLocalStorage } from 'node:async_hooks';

// The Slack workspace (team) the current work belongs to: set for every incoming Slack event
// and around outgoing calls whose channel belongs to a secondary workspace. Code that only
// knows the organization (SlackAuthenticationModel, SlackClient.getWebClient) reads it to pick
// the right installation.
const slackTeamStorage = new AsyncLocalStorage<{ teamId: string }>();

export const runWithSlackTeam = <T>(
    teamId: string | null | undefined,
    fn: () => T,
): T => (teamId ? slackTeamStorage.run({ teamId }, fn) : fn());

export const getSlackTeamFromContext = (): string | null =>
    slackTeamStorage.getStore()?.teamId ?? null;
