// Which workspace a Slack Web API call targets, from its arguments and the current context.

// Arguments that name the conversation or user a call acts on.
const CHANNEL_ARGUMENTS = ['channel', 'channel_id', 'user', 'users'] as const;

export const getTargetChannel = (
    options: Record<string, unknown> | undefined,
): string | null => {
    if (!options) return null;
    for (const key of CHANNEL_ARGUMENTS) {
        const value = options[key];
        // conversations.open takes a comma-separated user list: route by the first one.
        if (typeof value === 'string' && value.length > 0) {
            return value.split(',')[0].trim();
        }
    }
    return null;
};

// Channel ids carried by an incoming Slack payload (events, actions, commands, views).
export const getPayloadChannels = (body: unknown): string[] => {
    if (!body || typeof body !== 'object') return [];
    const b = body as Record<string, unknown>;
    const pick = (value: unknown): string | null =>
        typeof value === 'string' && value.length > 0 ? value : null;
    const nested = (value: unknown, key: string) =>
        value && typeof value === 'object'
            ? pick((value as Record<string, unknown>)[key])
            : null;
    const event = b.event as Record<string, unknown> | undefined;
    return [
        nested(event, 'channel'),
        nested(event?.item, 'channel'),
        nested(event, 'user'),
        nested(b.channel, 'id'),
        pick(b.channel_id),
        nested(b.container, 'channel_id'),
        nested(b.user, 'id'),
        pick(b.user_id),
    ].filter((id): id is string => id !== null);
};

export type SlackTeamChoice = {
    channelTeamId: string | null;
    contextTeamId: string | null;
};

// The channel's own workspace wins over the context: a call from a zazpay event that posts
// to a PrestaVale channel (or the reverse) must use the channel's workspace.
export const chooseSlackTeam = ({
    channelTeamId,
    contextTeamId,
}: SlackTeamChoice): string | null => channelTeamId ?? contextTeamId;

export const SECONDARY_CHANNEL_PREFIX = (teamName: string) => `[${teamName}] `;
