import {
    ForbiddenError,
    getPvEmailDomainError,
    NotFoundError,
    OrganizationMemberRole,
    ParameterError,
    parsePvAccessGroupName,
    PV_ALLOWED_EMAIL_DOMAINS,
    PvAccessType,
    type Group,
    type PvAccessOption,
    type PvProvisioningOptions,
    type PvProvisionUserRequest,
    type PvProvisionUserResult,
    type SessionUser,
} from '@lightdash/common';
import type { GroupsService } from '../../services/GroupService';
import type { OrganizationService } from '../../services/OrganizationService/OrganizationService';
import type { UserService } from '../../services/UserService';

const INVITE_EXPIRATION_DAYS = 30;
const GROUP_PAGE_SIZE = 500;

type Dependencies = {
    organizationService: OrganizationService;
    userService: UserService;
    groupsService: GroupsService;
};

// Orchestrates existing services with the caller's own account, so every
// permission check and audit entry stays native to Lightdash.
export class PvProvisioningService {
    private readonly organizationService: OrganizationService;

    private readonly userService: UserService;

    private readonly groupsService: GroupsService;

    constructor({
        organizationService,
        userService,
        groupsService,
    }: Dependencies) {
        this.organizationService = organizationService;
        this.userService = userService;
        this.groupsService = groupsService;
    }

    static canProvision(user: SessionUser): boolean {
        return (
            user.ability.can('create', 'InviteLink') &&
            user.ability.can('manage', 'Group')
        );
    }

    private static assertCanProvision(user: SessionUser) {
        if (!PvProvisioningService.canProvision(user)) {
            throw new ForbiddenError(
                'You need permission to invite users and manage groups',
            );
        }
    }

    private async listAccessOptions(
        user: SessionUser,
    ): Promise<PvAccessOption[]> {
        const { data } =
            await this.organizationService.listGroupsInOrganization(
                user,
                undefined,
                { page: 1, pageSize: GROUP_PAGE_SIZE },
            );
        return (data as Group[]).flatMap((group) => {
            const parsed = parsePvAccessGroupName(group.name);
            return parsed ? [{ groupUuid: group.uuid, ...parsed }] : [];
        });
    }

    async getOptions(user: SessionUser): Promise<PvProvisioningOptions> {
        PvProvisioningService.assertCanProvision(user);
        const options = await this.listAccessOptions(user);
        const byLabel = (a: PvAccessOption, b: PvAccessOption) =>
            a.label.localeCompare(b.label, 'es');
        return {
            sucursales: options
                .filter((o) => o.type === PvAccessType.SUCURSAL)
                .sort(byLabel),
            regiones: options
                .filter((o) => o.type === PvAccessType.REGION)
                .sort(byLabel),
            asesores:
                options.find((o) => o.type === PvAccessType.ASESOR) ?? null,
            corporativo:
                options.find((o) => o.type === PvAccessType.CORPORATIVO) ??
                null,
            allowedEmailDomains: PV_ALLOWED_EMAIL_DOMAINS,
        };
    }

    private async findMemberUuid(
        user: SessionUser,
        email: string,
    ): Promise<string | null> {
        try {
            const member = await this.organizationService.getMemberByEmail(
                user,
                email,
            );
            return member.userUuid;
        } catch (e) {
            if (e instanceof NotFoundError) return null;
            throw e;
        }
    }

    async provisionUser(
        user: SessionUser,
        request: PvProvisionUserRequest,
    ): Promise<PvProvisionUserResult> {
        PvProvisioningService.assertCanProvision(user);

        const email = request.email.trim().toLowerCase();
        const emailError = getPvEmailDomainError(email);
        if (emailError) throw new ParameterError(emailError);

        const access = (await this.listAccessOptions(user)).find(
            (option) => option.groupUuid === request.accessGroupUuid,
        );
        if (!access) {
            throw new ParameterError(
                'The selected access is not a PrestaVale access group',
            );
        }

        let userUuid = await this.findMemberUuid(user, email);
        let inviteUrl: string | null = null;
        if (userUuid === null) {
            const inviteLink =
                await this.userService.createPendingUserAndInviteLink(user, {
                    email,
                    role: OrganizationMemberRole.MEMBER,
                    expiresAt: new Date(
                        Date.now() +
                            INVITE_EXPIRATION_DAYS * 24 * 60 * 60 * 1000,
                    ),
                });
            userUuid = inviteLink.userUuid;
            inviteUrl = inviteLink.inviteUrl;
        }

        const membership = await this.groupsService.addGroupMember(user, {
            groupUuid: access.groupUuid,
            userUuid,
        });

        return {
            userUuid,
            email,
            access,
            invited: inviteUrl !== null,
            addedToGroup: membership !== undefined,
            inviteUrl,
        };
    }
}
