// ZAZPAY fork module: pure evaluation of who in PrestaVale can see what, and
// which content can show a user rows outside their access.
import type { UserAttributeValueMap } from '@lightdash/common';
import { checkUserAttributesAccess } from '../../services/UserAttributesService/UserAttributeUtils';
import {
    findPvAttributeReferences,
    isEmptyPvScope,
    mapPvAreas,
    PV_ALL_VALUE,
    PV_ASESOR_VALUE,
    PvArea,
    pvScopeCovers,
    toPvScope,
    type PvScope,
} from '../pvAccess';

export type PvAuditUser = {
    userUuid: string;
    email: string;
    name: string;
    organizationRole: string;
    isPending: boolean;
    groups: { uuid: string; name: string }[];
};

export type PvAuditAttribute = {
    userValues: Record<string, string[]>;
    groupValues: Record<string, string[]>;
    defaults: string[] | null;
};

export type PvAuditExploreRule = {
    // User attributes the base table's sql_filter reads.
    filterAttributes: string[];
    requiredAttributes?: Record<string, string | string[]>;
    anyAttributes?: Record<string, string | string[]>;
};

export type PvAuditSemanticChart = {
    kind: 'semantic';
    uuid: string;
    name: string;
    exploreName: string;
    customSql: string[];
};

export type PvAuditSqlChart = {
    kind: 'sql';
    uuid: string;
    name: string;
    sql: string;
};

export type PvAuditChart = PvAuditSemanticChart | PvAuditSqlChart;

export type PvAuditDashboard = {
    uuid: string;
    name: string;
    spaceUuid: string;
    chartUuids: string[];
};

export type PvAuditSpace = {
    uuid: string;
    name: string;
    viewerUserUuids: string[];
    chartUuids: string[];
};

export type PvAuditScheduler = {
    uuid: string;
    name: string;
    enabled: boolean;
    createdByUserUuid: string;
    resourceName: string;
    emailRecipients: string[];
    otherTargets: string[];
};

export type PvAuditInput = {
    projectUuid: string;
    users: PvAuditUser[];
    // The organization's user attributes, by name.
    attributes: Record<string, PvAuditAttribute>;
    branchLabels: Record<string, string>;
    spaces: PvAuditSpace[];
    dashboards: PvAuditDashboard[];
    charts: PvAuditChart[];
    explores: Record<string, PvAuditExploreRule>;
    schedulers: PvAuditScheduler[];
};

// A user's scope in one area. The values are read by analytics-pv's audit
// script (scripts/ci/lightdash_access_audit.py).
export enum PvUserScope {
    ALL = 'todas',
    BRANCHES = 'sucursales',
    ASESOR = 'asesor',
    NONE = 'sin_valor',
}

export enum PvFindingSeverity {
    CRITICAL = 'critical',
    WARNING = 'warning',
}

export enum PvFindingKind {
    UNPROTECTED_EXPLORE = 'unprotected_explore',
    UNFILTERED_SQL_CHART = 'unfiltered_sql_chart',
    CUSTOM_SQL = 'custom_sql',
    DELIVERY_BROADER_THAN_RECIPIENTS = 'delivery_broader_than_recipients',
    USER_WITHOUT_SCOPE = 'user_without_scope',
    CHART_FORBIDDEN_FOR_VIEWERS = 'chart_forbidden_for_viewers',
}

export type PvAuditFinding = {
    severity: PvFindingSeverity;
    kind: PvFindingKind;
    resourceType: 'chart' | 'sql_chart' | 'scheduler' | 'user';
    resourceUuid: string;
    resourceName: string;
    reason: string;
    affectedEmails: string[];
};

export type PvAuditAreaReport = {
    scope: PvUserScope;
    branches: string[];
};

export type PvAuditUserReport = {
    email: string;
    name: string;
    isPending: boolean;
    groups: string[];
    corporativo: boolean;
    areas: Record<PvArea, PvAuditAreaReport>;
    visibleChartCount: number;
};

export type PvAccessAuditReport = {
    generatedAt: string;
    projectUuid: string;
    summary: {
        users: number;
        corporativoUsers: number;
        usersWithoutScope: number;
        criticalFindings: number;
        warningFindings: number;
    };
    users: PvAuditUserReport[];
    findings: PvAuditFinding[];
};

const unique = <T>(values: T[]) => [...new Set(values)];

// A user's values for each attribute: their own and their groups', else the
// attribute's default, as Lightdash resolves them.
export const getEffectiveValues = (
    user: PvAuditUser,
    attributes: Record<string, PvAuditAttribute>,
): UserAttributeValueMap =>
    Object.fromEntries(
        Object.entries(attributes).map(([name, attribute]) => {
            const values = [
                ...(attribute.userValues[user.userUuid] ?? []),
                ...user.groups.flatMap(
                    (g) => attribute.groupValues[g.uuid] ?? [],
                ),
            ];
            return [
                name,
                unique(values.length ? values : (attribute.defaults ?? [])),
            ];
        }),
    );

const describeValues = (values: UserAttributeValueMap) =>
    Object.entries(values)
        .filter(([, list]) => list.length > 0)
        .map(([name, list]) => `${name}: ${list.join(', ')}`)
        .join('; ');

const describeAttributes = (
    attributes: Record<string, string | string[]> | undefined,
    separator: string,
) =>
    Object.entries(attributes ?? {})
        .map(([name, value]) => `${name}: ${[value].flat().join(' or ')}`)
        .join(separator);

const describeRule = (rule: PvAuditExploreRule) =>
    [
        ...rule.filterAttributes.map((name) => `a ${name} value`),
        describeAttributes(rule.requiredAttributes, ' and '),
        rule.anyAttributes &&
            `one of ${describeAttributes(rule.anyAttributes, ', ')}`,
    ]
        .filter(Boolean)
        .join(' and ');

const isUnprotected = (rule: PvAuditExploreRule) =>
    rule.filterAttributes.length === 0 &&
    rule.requiredAttributes === undefined &&
    rule.anyAttributes === undefined;

// Lightdash refuses a query whose sql_filter reads an attribute the user has
// no value for, and hides an explore whose attribute rules they don't meet.
const canQuery = (values: UserAttributeValueMap, rule: PvAuditExploreRule) =>
    rule.filterAttributes.every((name) => (values[name] ?? []).length > 0) &&
    checkUserAttributesAccess(
        rule.requiredAttributes,
        rule.anyAttributes,
        values,
    );

const areaReport = (
    values: string[],
    branchLabels: Record<string, string>,
): PvAuditAreaReport => {
    if (values.includes(PV_ALL_VALUE)) {
        return { scope: PvUserScope.ALL, branches: [] };
    }
    const branches = values.filter((v) => v !== PV_ASESOR_VALUE);
    if (branches.length) {
        return {
            scope: PvUserScope.BRANCHES,
            branches: branches.map((v) => branchLabels[v] ?? v).sort(),
        };
    }
    return {
        scope: values.length ? PvUserScope.ASESOR : PvUserScope.NONE,
        branches: [],
    };
};

export const evaluatePvAccess = (
    input: PvAuditInput,
    now: Date = new Date(),
): PvAccessAuditReport => {
    const userByUuid = new Map(input.users.map((u) => [u.userUuid, u]));
    const accessByUser = new Map<
        string,
        { values: UserAttributeValueMap; scope: PvScope }
    >(
        input.users.map((u) => {
            const values = getEffectiveValues(u, input.attributes);
            return [u.userUuid, { values, scope: toPvScope(values) }];
        }),
    );
    const isRestricted = (userUuid: string) =>
        !accessByUser.get(userUuid)?.scope.corporativo;
    const emailsOf = (uuids: Iterable<string>) =>
        unique(
            [...uuids].flatMap((uuid) => {
                const email = userByUuid.get(uuid)?.email;
                return email ? [email] : [];
            }),
        ).sort();

    // Who can open each chart: viewers of its own space plus viewers of any
    // dashboard space that shows it.
    const spaceViewers = new Map(
        input.spaces.map((s) => [s.uuid, s.viewerUserUuids]),
    );
    const chartViewers = new Map<string, Set<string>>();
    const addViewers = (chartUuid: string, viewers: string[] | undefined) => {
        const set = chartViewers.get(chartUuid) ?? new Set<string>();
        (viewers ?? []).forEach((v) => set.add(v));
        chartViewers.set(chartUuid, set);
    };
    input.spaces.forEach((s) =>
        s.chartUuids.forEach((c) => addViewers(c, s.viewerUserUuids)),
    );
    input.dashboards.forEach((d) =>
        d.chartUuids.forEach((c) =>
            addViewers(c, spaceViewers.get(d.spaceUuid)),
        ),
    );

    const findings: PvAuditFinding[] = [];

    input.charts.forEach((chart) => {
        const viewers = [...(chartViewers.get(chart.uuid) ?? [])].filter(
            (uuid) => userByUuid.has(uuid),
        );
        const restrictedViewers = viewers.filter(isRestricted);
        const affectedEmails = emailsOf(restrictedViewers);

        if (chart.kind === 'sql') {
            if (!restrictedViewers.length) return;
            const filtered = findPvAttributeReferences(chart.sql).length > 0;
            findings.push(
                filtered
                    ? {
                          severity: PvFindingSeverity.WARNING,
                          kind: PvFindingKind.CHART_FORBIDDEN_FOR_VIEWERS,
                          resourceType: 'sql_chart',
                          resourceUuid: chart.uuid,
                          resourceName: chart.name,
                          reason: 'SQL chart: the guard refuses it for viewers without corporativo, so these viewers get an error',
                          affectedEmails,
                      }
                    : {
                          severity: PvFindingSeverity.CRITICAL,
                          kind: PvFindingKind.UNFILTERED_SQL_CHART,
                          resourceType: 'sql_chart',
                          resourceUuid: chart.uuid,
                          resourceName: chart.name,
                          reason: 'SQL chart without a filter on a PrestaVale attribute, visible to users without corporativo',
                          affectedEmails,
                      },
            );
            return;
        }

        // An explore that failed to load is reported by the loader, not here.
        const rule = input.explores[chart.exploreName];
        if (rule && isUnprotected(rule)) {
            if (!restrictedViewers.length) return;
            findings.push({
                severity: PvFindingSeverity.CRITICAL,
                kind: PvFindingKind.UNPROTECTED_EXPLORE,
                resourceType: 'chart',
                resourceUuid: chart.uuid,
                resourceName: chart.name,
                reason: `Explore ${chart.exploreName} has no row-access rule, so every area's rows show`,
                affectedEmails,
            });
        } else if (rule) {
            const blockedViewers = viewers.filter(
                (uuid) => !canQuery(accessByUser.get(uuid)!.values, rule),
            );
            if (blockedViewers.length) {
                findings.push({
                    severity: PvFindingSeverity.WARNING,
                    kind: PvFindingKind.CHART_FORBIDDEN_FOR_VIEWERS,
                    resourceType: 'chart',
                    resourceUuid: chart.uuid,
                    resourceName: chart.name,
                    reason: `Explore ${
                        chart.exploreName
                    } needs ${describeRule(rule)}: these viewers get an error`,
                    affectedEmails: emailsOf(blockedViewers),
                });
            }
        }
        if (chart.customSql.length && restrictedViewers.length) {
            findings.push({
                severity: PvFindingSeverity.WARNING,
                kind: PvFindingKind.CUSTOM_SQL,
                resourceType: 'chart',
                resourceUuid: chart.uuid,
                resourceName: chart.name,
                reason: 'Custom SQL (dimension, metric or table calculation): the guard refuses it for viewers without corporativo, so these viewers get an error',
                affectedEmails,
            });
        }
    });

    const userByEmail = new Map(
        input.users.map((u) => [u.email.toLowerCase(), u.userUuid]),
    );
    input.schedulers
        .filter((s) => s.enabled)
        .forEach((s) => {
            const creator = accessByUser.get(s.createdByUserUuid);
            if (!creator || isEmptyPvScope(creator.scope)) return;
            const outsiders = s.emailRecipients.filter((email) => {
                const uuid = userByEmail.get(email.toLowerCase());
                if (!uuid) return true;
                if (uuid === s.createdByUserUuid) return false;
                const recipient = accessByUser.get(uuid);
                return (
                    !recipient || !pvScopeCovers(recipient.scope, creator.scope)
                );
            });
            const broaderTargets = s.otherTargets.length > 0;
            if (!outsiders.length && !broaderTargets) return;
            findings.push({
                severity: PvFindingSeverity.CRITICAL,
                kind: PvFindingKind.DELIVERY_BROADER_THAN_RECIPIENTS,
                resourceType: 'scheduler',
                resourceUuid: s.uuid,
                resourceName: `${s.name} (${s.resourceName})`,
                reason: `Runs with its creator's access (${describeValues(
                    creator.values,
                )}) and goes to recipients with less access${
                    broaderTargets ? `, plus ${s.otherTargets.join(', ')}` : ''
                }`,
                affectedEmails: unique(outsiders).sort(),
            });
        });

    const viewersOfAnything = new Set(
        input.spaces.flatMap((s) => s.viewerUserUuids),
    );
    const usersWithoutScope = input.users.filter(
        (u) =>
            viewersOfAnything.has(u.userUuid) &&
            isEmptyPvScope(accessByUser.get(u.userUuid)!.scope),
    );
    usersWithoutScope.forEach((u) =>
        findings.push({
            severity: PvFindingSeverity.WARNING,
            kind: PvFindingKind.USER_WITHOUT_SCOPE,
            resourceType: 'user',
            resourceUuid: u.userUuid,
            resourceName: u.email,
            reason: 'Has PrestaVale content access but no value in sucursal, promotoria, rrhh or corporativo: every protected explore returns an error',
            affectedEmails: [u.email],
        }),
    );

    const users = input.users
        .filter((u) => viewersOfAnything.has(u.userUuid))
        .map((u): PvAuditUserReport => {
            const { values, scope } = accessByUser.get(u.userUuid)!;
            return {
                email: u.email,
                name: u.name,
                isPending: u.isPending,
                groups: u.groups.map((g) => g.name).sort(),
                corporativo: scope.corporativo,
                areas: mapPvAreas((area) =>
                    areaReport(values[area] ?? [], input.branchLabels),
                ),
                visibleChartCount: [...chartViewers.values()].filter((set) =>
                    set.has(u.userUuid),
                ).length,
            };
        })
        .sort((a, b) => a.email.localeCompare(b.email));

    const severityRank = { critical: 0, warning: 1 };
    findings.sort(
        (a, b) =>
            severityRank[a.severity] - severityRank[b.severity] ||
            a.resourceName.localeCompare(b.resourceName),
    );

    return {
        generatedAt: now.toISOString(),
        projectUuid: input.projectUuid,
        summary: {
            users: users.length,
            corporativoUsers: users.filter((u) => u.corporativo).length,
            usersWithoutScope: usersWithoutScope.length,
            criticalFindings: findings.filter(
                (f) => f.severity === PvFindingSeverity.CRITICAL,
            ).length,
            warningFindings: findings.filter(
                (f) => f.severity === PvFindingSeverity.WARNING,
            ).length,
        },
        users,
        findings,
    };
};
