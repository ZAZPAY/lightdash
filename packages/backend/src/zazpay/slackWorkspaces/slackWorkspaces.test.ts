import { NotFoundError, ParameterError } from '@lightdash/common';
import type { Installation } from '@slack/bolt';
import { WebClient } from '@slack/web-api';
import type { Knex } from 'knex';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommercialSlackAuthenticationModel } from '../../ee/models/CommercialSlackAuthenticationModel';
import {
    assertSlackChannelsInProjectWorkspace,
    getSlackChannelsOutsideProjectWorkspace,
} from './projectChannels';
import {
    chooseSlackTeam,
    getPayloadChannels,
    getTargetChannel,
} from './routing';
import { RoutingWebClient } from './RoutingWebClient';
import { getSlackTeamFromContext, runWithSlackTeam } from './slackTeamContext';
import type {
    SecondarySlackWorkspace,
    SlackWorkspaceModel,
} from './SlackWorkspaceModel';
import { ZazpaySlackAuthenticationModel } from './ZazpaySlackAuthenticationModel';

const ORG = 'org-1';
const PV_TEAM = 'T_PV';

const pvWorkspace: SecondarySlackWorkspace = {
    teamId: PV_TEAM,
    organizationUuid: ORG,
    installation: {
        team: { id: PV_TEAM, name: 'PrestaVale' },
        bot: { token: 'xoxb-pv', scopes: ['chat:write'] },
        appId: 'A1',
        user: { id: 'U_INSTALLER' },
    } as unknown as Installation,
    createdByUserUuid: 'user-pv',
    createdAt: new Date('2026-12-04'),
    projectUuids: ['project-pv'],
};

const fakeWorkspaces = (
    channelTeams: Record<string, string> = {},
    projectTeams: Record<string, string> = {},
) =>
    ({
        findSecondary: vi.fn(async (teamId: string) =>
            teamId === PV_TEAM ? pvWorkspace : null,
        ),
        findTeamForChannel: vi.fn(
            async (channelId: string) => channelTeams[channelId] ?? null,
        ),
        findTeamForProject: vi.fn(
            async (projectUuid: string) => projectTeams[projectUuid] ?? null,
        ),
        upsertSecondary: vi.fn(async () => undefined),
        deleteSecondary: vi.fn(async () => undefined),
        listSecondaries: vi.fn(async () => [pvWorkspace]),
        recordChannels: vi.fn(async () => undefined),
    }) as unknown as SlackWorkspaceModel & {
        upsertSecondary: ReturnType<typeof vi.fn>;
        deleteSecondary: ReturnType<typeof vi.fn>;
    };

afterEach(() => {
    vi.restoreAllMocks();
});

describe('routing helpers', () => {
    it('reads the channel or user a call targets', () => {
        expect(getTargetChannel({ channel: 'C1', text: 'hi' })).toBe('C1');
        expect(getTargetChannel({ channel_id: 'C2' })).toBe('C2');
        expect(getTargetChannel({ users: 'U1, U2' })).toBe('U1');
        expect(getTargetChannel({ limit: 10 })).toBeNull();
        expect(getTargetChannel(undefined)).toBeNull();
    });

    it('collects the channels and users of incoming payloads', () => {
        expect(
            getPayloadChannels({
                event: { channel: 'C1', user: 'U1' },
            }),
        ).toEqual(['C1', 'U1']);
        expect(
            getPayloadChannels({
                channel: { id: 'C2' },
                user: { id: 'U2' },
                container: { channel_id: 'C2' },
            }),
        ).toEqual(['C2', 'C2', 'U2']);
        expect(getPayloadChannels(null)).toEqual([]);
    });

    it("prefers the channel's workspace over the context", () => {
        expect(
            chooseSlackTeam({ channelTeamId: 'T_A', contextTeamId: 'T_B' }),
        ).toBe('T_A');
        expect(
            chooseSlackTeam({ channelTeamId: null, contextTeamId: 'T_B' }),
        ).toBe('T_B');
        expect(
            chooseSlackTeam({ channelTeamId: null, contextTeamId: null }),
        ).toBeNull();
    });

    it('keeps the team context across awaits', async () => {
        expect(getSlackTeamFromContext()).toBeNull();
        await runWithSlackTeam(PV_TEAM, async () => {
            await Promise.resolve();
            expect(getSlackTeamFromContext()).toBe(PV_TEAM);
        });
        expect(getSlackTeamFromContext()).toBeNull();
    });
});

describe('RoutingWebClient', () => {
    const tokensSent = () => {
        const sent: (string | undefined)[] = [];
        vi.spyOn(WebClient.prototype, 'apiCall').mockImplementation(
            async (_method, options) => {
                sent.push((options as { token?: string } | undefined)?.token);
                return { ok: true };
            },
        );
        return sent;
    };

    it('sends calls to a PrestaVale channel with its token and others with the primary one', async () => {
        const sent = tokensSent();
        const client = new RoutingWebClient('xoxb-primary', {
            organizationUuid: ORG,
            workspaces: fakeWorkspaces({ C_PV: PV_TEAM }),
        });
        await client.chat.postMessage({ channel: 'C_PV', text: 'hola' });
        await client.chat.postMessage({ channel: 'C_ZAZ', text: 'hi' });
        expect(sent).toEqual(['xoxb-pv', undefined]);
    });

    it('uses the context workspace for calls without a channel', async () => {
        const sent = tokensSent();
        const client = new RoutingWebClient('xoxb-primary', {
            organizationUuid: ORG,
            workspaces: fakeWorkspaces(),
        });
        await runWithSlackTeam(PV_TEAM, () =>
            client.conversations.list({ limit: 10 }),
        );
        await client.conversations.list({ limit: 10 });
        expect(sent).toEqual(['xoxb-pv', undefined]);
    });

    it("ignores another organization's workspace", async () => {
        const sent = tokensSent();
        const client = new RoutingWebClient('xoxb-other', {
            organizationUuid: 'org-2',
            workspaces: fakeWorkspaces({ C_PV: PV_TEAM }),
        });
        await client.chat.postMessage({ channel: 'C_PV', text: 'hola' });
        expect(sent).toEqual([undefined]);
    });
});

describe('ZazpaySlackAuthenticationModel', () => {
    const build = (workspaces: SlackWorkspaceModel) => {
        const model = new ZazpaySlackAuthenticationModel({
            database: {} as Knex,
        });
        Object.defineProperty(model, 'workspaces', { value: workspaces });
        return model;
    };

    const installation = (teamId: string, metadata: object) =>
        ({
            team: { id: teamId, name: teamId },
            metadata: JSON.stringify(metadata),
        }) as unknown as Installation;

    it('stores an install from the add-workspace flow as a secondary workspace', async () => {
        const workspaces = fakeWorkspaces();
        const model = build(workspaces);
        vi.spyOn(
            CommercialSlackAuthenticationModel.prototype,
            'getSlackTeamIdFromOrganizationUuid',
        ).mockResolvedValue('T_ZAZ');
        const primaryInstall = vi
            .spyOn(
                CommercialSlackAuthenticationModel.prototype,
                'createInstallation',
            )
            .mockResolvedValue(undefined);

        await model.createInstallation(
            installation('T_NEW', {
                organizationUuid: ORG,
                userUuid: 'user-1',
                zazpaySlackWorkspace: 'secondary',
            }),
        );

        expect(workspaces.upsertSecondary).toHaveBeenCalledWith(
            expect.objectContaining({
                teamId: 'T_NEW',
                organizationUuid: ORG,
                createdByUserUuid: 'user-1',
            }),
        );
        expect(primaryInstall).not.toHaveBeenCalled();
    });

    it('keeps the normal install (and a primary reinstall) on the primary installation', async () => {
        const workspaces = fakeWorkspaces();
        const model = build(workspaces);
        vi.spyOn(
            CommercialSlackAuthenticationModel.prototype,
            'getSlackTeamIdFromOrganizationUuid',
        ).mockResolvedValue('T_ZAZ');
        const primaryInstall = vi
            .spyOn(
                CommercialSlackAuthenticationModel.prototype,
                'createInstallation',
            )
            .mockResolvedValue(undefined);

        await model.createInstallation(
            installation('T_ZAZ', { organizationUuid: ORG }),
        );
        await model.createInstallation(
            installation('T_ZAZ', {
                organizationUuid: ORG,
                zazpaySlackWorkspace: 'secondary',
            }),
        );

        expect(primaryInstall).toHaveBeenCalledTimes(2);
        expect(workspaces.upsertSecondary).not.toHaveBeenCalled();
    });

    it('refreshes a secondary workspace when it is reinstalled', async () => {
        const workspaces = fakeWorkspaces();
        const model = build(workspaces);
        vi.spyOn(
            CommercialSlackAuthenticationModel.prototype,
            'getSlackTeamIdFromOrganizationUuid',
        ).mockResolvedValue('T_ZAZ');
        const primaryInstall = vi
            .spyOn(
                CommercialSlackAuthenticationModel.prototype,
                'createInstallation',
            )
            .mockResolvedValue(undefined);

        await model.createInstallation(
            installation(PV_TEAM, { organizationUuid: ORG }),
        );

        expect(workspaces.upsertSecondary).toHaveBeenCalledOnce();
        expect(primaryInstall).not.toHaveBeenCalled();
    });

    it('falls back to secondary workspaces for lookups by team', async () => {
        const model = build(fakeWorkspaces());
        vi.spyOn(
            CommercialSlackAuthenticationModel.prototype,
            'getOrganizationUuidFromTeamId',
        ).mockRejectedValue(new NotFoundError('no team'));
        vi.spyOn(
            CommercialSlackAuthenticationModel.prototype,
            'getInstallation',
        ).mockRejectedValue(new NotFoundError('no team'));

        await expect(
            model.getOrganizationUuidFromTeamId(PV_TEAM),
        ).resolves.toBe(ORG);
        await expect(
            model.getInstallation({
                teamId: PV_TEAM,
                isEnterpriseInstall: false,
                enterpriseId: undefined,
            }),
        ).resolves.toBe(pvWorkspace.installation);
        await expect(
            model.getOrganizationUuidFromTeamId('T_UNKNOWN'),
        ).rejects.toBeInstanceOf(NotFoundError);
    });

    it("returns the secondary token while working in that workspace's context", async () => {
        const model = build(fakeWorkspaces());
        vi.spyOn(
            CommercialSlackAuthenticationModel.prototype,
            'getInstallationFromOrganizationUuid',
        ).mockResolvedValue({
            appId: 'A1',
            createdAt: new Date(),
            slackTeamName: 'zazpay',
            organizationUuid: ORG,
            token: 'xoxb-primary',
            scopes: [],
            notificationChannel: undefined,
            appProfilePhotoUrl: undefined,
            aiRequireOAuth: true,
        });

        const outside = await model.getInstallationFromOrganizationUuid(ORG);
        const inside = await runWithSlackTeam(PV_TEAM, () =>
            model.getInstallationFromOrganizationUuid(ORG),
        );

        expect(outside?.token).toBe('xoxb-primary');
        expect(inside).toMatchObject({
            token: 'xoxb-pv',
            slackTeamName: 'PrestaVale',
            aiRequireOAuth: true,
        });
    });
});

describe('project workspace check for deliveries', () => {
    it('flags channels of the other workspace', async () => {
        const workspaces = fakeWorkspaces(
            { C_PV: PV_TEAM },
            { 'project-pv': PV_TEAM },
        );
        await expect(
            getSlackChannelsOutsideProjectWorkspace(workspaces, 'project-pv', [
                'C_PV',
                'C_ZAZ',
            ]),
        ).resolves.toEqual(['C_ZAZ']);
        await expect(
            getSlackChannelsOutsideProjectWorkspace(
                workspaces,
                'project-zazpay',
                ['C_PV', 'C_ZAZ'],
            ),
        ).resolves.toEqual(['C_PV']);
        await expect(
            assertSlackChannelsInProjectWorkspace(workspaces, 'project-pv', [
                'C_ZAZ',
            ]),
        ).rejects.toBeInstanceOf(ParameterError);
    });
});
