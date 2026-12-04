// ZAZPAY fork module: enforces pvDeliveryRules on PrestaVale scheduled
// deliveries. SchedulerModel calls assertCanDeliver when a delivery is created,
// edited or reassigned (every path, UI, API, MCP and agents, ends there), and
// SchedulerTask calls filterTargets before sending, so a recipient who lost
// access since is skipped.
import {
    ForbiddenError,
    SchedulerFormat,
    type CreateSchedulerTarget,
    type SchedulerAndTargets,
} from '@lightdash/common';
import type { Knex } from 'knex';
import { EmailTableName } from '../../database/entities/emails';
import { OrganizationMembershipsTableName } from '../../database/entities/organizationMemberships';
import { OrganizationTableName } from '../../database/entities/organizations';
import { ProjectTableName } from '../../database/entities/projects';
import { UserTableName } from '../../database/entities/users';
import { UserAttributesModel } from '../../models/UserAttributesModel';
import { PV_ATTRIBUTE } from '../pvAccessAudit/evaluatePvAccess';
import {
    pvDeliveryBlockedMessage,
    pvRecipientProblem,
    toPvScope,
    type PvRecipient,
    type PvRecipientProblem,
    type PvScope,
} from './pvDeliveryRules';
import { isPvGuardedProject } from './pvGuard';

type DeliveryTarget =
    | CreateSchedulerTarget
    | SchedulerAndTargets['targets'][number];

type DeliveryCheck = {
    projectUuid: string;
    creatorUuid: string;
    format: SchedulerFormat;
    targets: DeliveryTarget[];
};

const isEmail = (
    target: DeliveryTarget,
): target is Extract<DeliveryTarget, { recipient: string }> =>
    'recipient' in target;

const targetLabel = (target: DeliveryTarget) => {
    if ('channel' in target) return `Slack ${target.channel}`;
    if ('googleChatWebhook' in target) return 'Google Chat';
    if ('webhook' in target) return 'webhook';
    return 'canal';
};

export class PvDeliveryGuard {
    private readonly userAttributesModel: UserAttributesModel;

    constructor(private readonly database: Knex) {
        this.userAttributesModel = new UserAttributesModel({ database });
    }

    private async getOrganizationUuid(projectUuid: string) {
        const row = await this.database(ProjectTableName)
            .join(
                OrganizationTableName,
                `${OrganizationTableName}.organization_id`,
                `${ProjectTableName}.organization_id`,
            )
            .where(`${ProjectTableName}.project_uuid`, projectUuid)
            .first<{ organization_uuid: string }>(
                `${OrganizationTableName}.organization_uuid`,
            );
        return row?.organization_uuid ?? null;
    }

    private async getScope(organizationUuid: string, userUuid: string) {
        const values =
            await this.userAttributesModel.getAttributeValuesForOrgMember({
                organizationUuid,
                userUuid,
            });
        return toPvScope(values[PV_ATTRIBUTE]);
    }

    private async findOrgUserUuid(organizationUuid: string, address: string) {
        const row = await this.database(EmailTableName)
            .join(
                UserTableName,
                `${UserTableName}.user_id`,
                `${EmailTableName}.user_id`,
            )
            .join(
                OrganizationMembershipsTableName,
                `${OrganizationMembershipsTableName}.user_id`,
                `${UserTableName}.user_id`,
            )
            .join(
                OrganizationTableName,
                `${OrganizationTableName}.organization_id`,
                `${OrganizationMembershipsTableName}.organization_id`,
            )
            .whereRaw(`lower(${EmailTableName}.email) = lower(?)`, [address])
            .andWhere(
                `${OrganizationTableName}.organization_uuid`,
                organizationUuid,
            )
            .andWhere(`${UserTableName}.is_active`, true)
            .first<{ user_uuid: string }>(`${UserTableName}.user_uuid`);
        return row?.user_uuid ?? null;
    }

    private async evaluate({
        projectUuid,
        creatorUuid,
        format,
        targets,
    }: DeliveryCheck) {
        const organizationUuid = await this.getOrganizationUuid(projectUuid);
        if (!organizationUuid) {
            return { allowed: targets, blocked: [], googleSheets: false };
        }
        const creator = {
            userUuid: creatorUuid,
            scope: await this.getScope(organizationUuid, creatorUuid),
        };
        const scopes = new Map<string, PvScope>();
        const results = await Promise.all(
            targets.map(async (target) => {
                let recipient: PvRecipient;
                if (isEmail(target)) {
                    const userUuid = await this.findOrgUserUuid(
                        organizationUuid,
                        target.recipient,
                    );
                    let scope = userUuid ? scopes.get(userUuid) : undefined;
                    if (userUuid && !scope) {
                        scope = await this.getScope(organizationUuid, userUuid);
                        scopes.set(userUuid, scope);
                    }
                    recipient = {
                        kind: 'email',
                        address: target.recipient,
                        userUuid,
                        scope: scope ?? toPvScope([]),
                    };
                } else {
                    recipient = { kind: 'channel', label: targetLabel(target) };
                }
                return {
                    target,
                    label: isEmail(target)
                        ? target.recipient
                        : targetLabel(target),
                    problem: pvRecipientProblem(creator, recipient),
                };
            }),
        );
        return {
            allowed: results
                .filter((r) => r.problem === null)
                .map((r) => r.target),
            blocked: results
                .filter(
                    (r): r is typeof r & { problem: PvRecipientProblem } =>
                        r.problem !== null,
                )
                .map(({ label, problem }) => ({ label, problem })),
            googleSheets: format === SchedulerFormat.GSHEETS,
        };
    }

    async assertCanDeliver(check: DeliveryCheck): Promise<void> {
        if (!isPvGuardedProject(check.projectUuid)) return;
        const { blocked, googleSheets } = await this.evaluate(check);
        if (blocked.length > 0 || googleSheets) {
            throw new ForbiddenError(
                pvDeliveryBlockedMessage(blocked, googleSheets),
            );
        }
    }

    // For the send: the targets that may still receive it, and a message
    // naming the ones skipped (null when none were).
    async filterTargets<T extends DeliveryTarget>(
        check: Omit<DeliveryCheck, 'targets'> & { targets: T[] },
    ): Promise<{ targets: T[]; skippedMessage: string | null }> {
        if (!isPvGuardedProject(check.projectUuid)) {
            return { targets: check.targets, skippedMessage: null };
        }
        const { allowed, blocked, googleSheets } = await this.evaluate(check);
        return {
            targets: googleSheets ? [] : (allowed as T[]),
            skippedMessage:
                blocked.length > 0 || googleSheets
                    ? pvDeliveryBlockedMessage(blocked, googleSheets)
                    : null,
        };
    }
}
