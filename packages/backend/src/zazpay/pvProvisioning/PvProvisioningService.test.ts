import {
    ForbiddenError,
    NotFoundError,
    OrganizationMemberRole,
    ParameterError,
    PvAccessType,
    type SessionUser,
} from '@lightdash/common';
import { describe, expect, it, vi } from 'vitest';
import type { GroupsService } from '../../services/GroupService';
import type { OrganizationService } from '../../services/OrganizationService/OrganizationService';
import type { UserService } from '../../services/UserService';
import { PvProvisioningService } from './PvProvisioningService';

const groups = [
    { uuid: 'g-culiacan', name: 'PV Sucursal - Culiacan' },
    { uuid: 'g-durango', name: 'PV Sucursal - Durango' },
    { uuid: 'g-norte', name: 'PV Región - Norte' },
    { uuid: 'g-asesores', name: 'PV Asesores' },
    { uuid: 'g-promotoria', name: 'PV Promotoría' },
    { uuid: 'g-corp', name: 'PV Corporativo' },
    { uuid: 'g-zazpay', name: 'ZAZPAY Data' },
];

const makeUser = (allowed: boolean): SessionUser =>
    ({
        userUuid: 'provisioner',
        organizationUuid: 'org',
        ability: { can: () => allowed },
    }) as unknown as SessionUser;

const setup = ({
    existingMemberUuid = null,
}: { existingMemberUuid?: string | null } = {}) => {
    const organizationService = {
        listGroupsInOrganization: vi
            .fn()
            .mockResolvedValue({ data: groups, pagination: undefined }),
        getMemberByEmail: vi.fn().mockImplementation(async () => {
            if (existingMemberUuid === null) throw new NotFoundError('nope');
            return { userUuid: existingMemberUuid };
        }),
    };
    const userService = {
        createPendingUserAndInviteLink: vi.fn().mockResolvedValue({
            userUuid: 'new-user',
            inviteUrl: 'https://example.test/invite/abc',
        }),
    };
    const groupsService = {
        addGroupMember: vi
            .fn()
            .mockImplementation(async (_user, membership) => membership),
    };
    const service = new PvProvisioningService({
        organizationService:
            organizationService as unknown as OrganizationService,
        userService: userService as unknown as UserService,
        groupsService: groupsService as unknown as GroupsService,
    });
    return { service, organizationService, userService, groupsService };
};

describe('PvProvisioningService', () => {
    it('lists only PrestaVale access groups, sorted by label', async () => {
        const { service } = setup();
        const { accessOptions } = await service.getOptions(makeUser(true));
        expect(accessOptions).toEqual([
            {
                groupUuid: 'g-asesores',
                type: PvAccessType.ASESOR,
                label: 'Asesor',
            },
            {
                groupUuid: 'g-corp',
                type: PvAccessType.CORPORATIVO,
                label: 'Corporativo',
            },
            {
                groupUuid: 'g-culiacan',
                type: PvAccessType.SUCURSAL,
                label: 'Culiacan',
            },
            {
                groupUuid: 'g-durango',
                type: PvAccessType.SUCURSAL,
                label: 'Durango',
            },
            { groupUuid: 'g-norte', type: PvAccessType.REGION, label: 'Norte' },
            {
                groupUuid: 'g-promotoria',
                type: PvAccessType.PROMOTORIA,
                label: 'Promotoría',
            },
        ]);
    });

    it('refuses users who cannot invite and manage groups', async () => {
        const { service } = setup();
        await expect(service.getOptions(makeUser(false))).rejects.toThrow(
            ForbiddenError,
        );
    });

    it('invites a new user as member and adds them to the group', async () => {
        const { service, userService, groupsService } = setup();
        const result = await service.provisionUser(makeUser(true), {
            email: ' Ana.Lopez@PrestaVale.mx ',
            accessGroupUuid: 'g-culiacan',
        });
        expect(userService.createPendingUserAndInviteLink).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({
                email: 'ana.lopez@prestavale.mx',
                role: OrganizationMemberRole.MEMBER,
            }),
        );
        expect(groupsService.addGroupMember).toHaveBeenCalledWith(
            expect.anything(),
            { groupUuid: 'g-culiacan', userUuid: 'new-user' },
        );
        expect(result).toMatchObject({
            invited: true,
            addedToGroup: true,
            inviteUrl: 'https://example.test/invite/abc',
        });
    });

    it('adds an existing member to the group without a new invite', async () => {
        const { service, userService } = setup({
            existingMemberUuid: 'existing-user',
        });
        const result = await service.provisionUser(makeUser(true), {
            email: 'ana@prestavale.mx',
            accessGroupUuid: 'g-corp',
        });
        expect(
            userService.createPendingUserAndInviteLink,
        ).not.toHaveBeenCalled();
        expect(result).toMatchObject({
            userUuid: 'existing-user',
            invited: false,
            inviteUrl: null,
        });
    });

    it('rejects groups outside PrestaVale access', async () => {
        const { service, groupsService } = setup();
        await expect(
            service.provisionUser(makeUser(true), {
                email: 'ana@prestavale.mx',
                accessGroupUuid: 'g-zazpay',
            }),
        ).rejects.toThrow(ParameterError);
        expect(groupsService.addGroupMember).not.toHaveBeenCalled();
    });

    it('rejects emails outside the allowed domains', async () => {
        const { service, userService } = setup();
        await expect(
            service.provisionUser(makeUser(true), {
                email: 'ana@gmail.com',
                accessGroupUuid: 'g-culiacan',
            }),
        ).rejects.toThrow(ParameterError);
        expect(
            userService.createPendingUserAndInviteLink,
        ).not.toHaveBeenCalled();
    });
});
