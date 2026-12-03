// ZAZPAY fork module: pure evaluation of who in PrestaVale can see what, and
// which content can show a user rows outside their branches.

export const PV_ATTRIBUTE = 'sucursal';
export const PV_ALL_VALUE = 'todas';
export const PV_ASESOR_VALUE = 'asesor';

const ATTRIBUTE_REF = new RegExp(
    String.raw`\$\{\s*(?:lightdash|ld)\.(?:attributes|attribute|attr)\.` +
        PV_ATTRIBUTE +
        String.raw`\s*\}`,
);

export const referencesPvAttribute = (sql: string | undefined | null) =>
    !!sql && ATTRIBUTE_REF.test(sql);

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
    branchFiltered: boolean;
    allOnly: boolean;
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
    attribute: PvAuditAttribute | null;
    branchLabels: Record<string, string>;
    spaces: PvAuditSpace[];
    dashboards: PvAuditDashboard[];
    charts: PvAuditChart[];
    explores: Record<string, PvAuditExploreRule>;
    schedulers: PvAuditScheduler[];
};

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

export type PvAuditUserReport = {
    email: string;
    name: string;
    isPending: boolean;
    groups: string[];
    scope: PvUserScope;
    branches: string[];
    visibleChartCount: number;
};

export type PvAccessAuditReport = {
    generatedAt: string;
    projectUuid: string;
    summary: {
        users: number;
        allScopeUsers: number;
        branchScopeUsers: number;
        asesorScopeUsers: number;
        usersWithoutScope: number;
        criticalFindings: number;
        warningFindings: number;
    };
    users: PvAuditUserReport[];
    findings: PvAuditFinding[];
};

const unique = <T>(values: T[]) => [...new Set(values)];

export const getEffectiveValues = (
    user: PvAuditUser,
    attribute: PvAuditAttribute | null,
): string[] => {
    if (!attribute) return [];
    const values = [
        ...(attribute.userValues[user.userUuid] ?? []),
        ...user.groups.flatMap((g) => attribute.groupValues[g.uuid] ?? []),
    ];
    return unique(values.length ? values : (attribute.defaults ?? []));
};

const scopeOf = (values: string[]): PvUserScope => {
    if (values.includes(PV_ALL_VALUE)) return PvUserScope.ALL;
    if (values.length && values.every((v) => v === PV_ASESOR_VALUE))
        return PvUserScope.ASESOR;
    return values.length ? PvUserScope.BRANCHES : PvUserScope.NONE;
};

export const evaluatePvAccess = (
    input: PvAuditInput,
    now: Date = new Date(),
): PvAccessAuditReport => {
    const userByUuid = new Map(input.users.map((u) => [u.userUuid, u]));
    const scopeByUser = new Map(
        input.users.map((u) => {
            const values = getEffectiveValues(u, input.attribute);
            return [u.userUuid, { values, scope: scopeOf(values) }];
        }),
    );
    const isRestricted = (userUuid: string) =>
        scopeByUser.get(userUuid)?.scope !== PvUserScope.ALL;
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
        const restrictedViewers = [...(chartViewers.get(chart.uuid) ?? [])]
            .filter(isRestricted)
            .filter((uuid) => userByUuid.has(uuid));
        if (!restrictedViewers.length) return;
        const affectedEmails = emailsOf(restrictedViewers);

        if (chart.kind === 'sql') {
            if (!referencesPvAttribute(chart.sql)) {
                findings.push({
                    severity: PvFindingSeverity.CRITICAL,
                    kind: PvFindingKind.UNFILTERED_SQL_CHART,
                    resourceType: 'sql_chart',
                    resourceUuid: chart.uuid,
                    resourceName: chart.name,
                    reason: 'SQL chart without a filter on the sucursal attribute, visible to branch-scoped users',
                    affectedEmails,
                });
            }
            return;
        }

        // An explore that failed to load is reported by the loader, not here.
        const rule = input.explores[chart.exploreName];
        if (rule && !rule.branchFiltered && !rule.allOnly) {
            findings.push({
                severity: PvFindingSeverity.CRITICAL,
                kind: PvFindingKind.UNPROTECTED_EXPLORE,
                resourceType: 'chart',
                resourceUuid: chart.uuid,
                resourceName: chart.name,
                reason: `Explore ${chart.exploreName} has no row-access rule, so every branch's rows show`,
                affectedEmails,
            });
        } else if (rule && !rule.branchFiltered && rule.allOnly) {
            findings.push({
                severity: PvFindingSeverity.WARNING,
                kind: PvFindingKind.CHART_FORBIDDEN_FOR_VIEWERS,
                resourceType: 'chart',
                resourceUuid: chart.uuid,
                resourceName: chart.name,
                reason: `Explore ${chart.exploreName} is restricted to "todas": branch-scoped viewers get an error`,
                affectedEmails,
            });
        }
        if (chart.customSql.length) {
            findings.push({
                severity: PvFindingSeverity.WARNING,
                kind: PvFindingKind.CUSTOM_SQL,
                resourceType: 'chart',
                resourceUuid: chart.uuid,
                resourceName: chart.name,
                reason: 'Custom SQL (dimension, metric or table calculation) runs as written; check it reads only the explore',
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
            const creatorScope = scopeByUser.get(s.createdByUserUuid);
            if (!creatorScope || creatorScope.values.length === 0) return;
            const creatorValues = new Set(creatorScope.values);
            const outsiders = s.emailRecipients.filter((email) => {
                const uuid = userByEmail.get(email.toLowerCase());
                if (!uuid) return true;
                const recipient = scopeByUser.get(uuid);
                if (!recipient || recipient.scope === PvUserScope.ALL)
                    return false;
                if (creatorScope.scope === PvUserScope.ALL) return true;
                return [...creatorValues].some(
                    (v) => !recipient.values.includes(v),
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
                reason: `Runs with its creator's access (${creatorScope.values.join(', ')}) and goes to recipients who may see fewer branches${broaderTargets ? `, plus ${s.otherTargets.join(', ')}` : ''}`,
                affectedEmails: unique(outsiders).sort(),
            });
        });

    const viewersOfAnything = new Set(
        input.spaces.flatMap((s) => s.viewerUserUuids),
    );
    input.users
        .filter(
            (u) =>
                viewersOfAnything.has(u.userUuid) &&
                scopeByUser.get(u.userUuid)?.scope === PvUserScope.NONE,
        )
        .forEach((u) =>
            findings.push({
                severity: PvFindingSeverity.WARNING,
                kind: PvFindingKind.USER_WITHOUT_SCOPE,
                resourceType: 'user',
                resourceUuid: u.userUuid,
                resourceName: u.email,
                reason: 'Has PrestaVale content access but no sucursal value: filtered explores return an error',
                affectedEmails: [u.email],
            }),
        );

    const users = input.users
        .filter((u) => viewersOfAnything.has(u.userUuid))
        .map((u): PvAuditUserReport => {
            const { values, scope } = scopeByUser.get(u.userUuid)!;
            return {
                email: u.email,
                name: u.name,
                isPending: u.isPending,
                groups: u.groups.map((g) => g.name).sort(),
                scope,
                branches:
                    scope === PvUserScope.BRANCHES
                        ? values
                              .filter((v) => v !== PV_ASESOR_VALUE)
                              .map((v) => input.branchLabels[v] ?? v)
                              .sort()
                        : [],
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
            allScopeUsers: users.filter((u) => u.scope === PvUserScope.ALL)
                .length,
            branchScopeUsers: users.filter(
                (u) => u.scope === PvUserScope.BRANCHES,
            ).length,
            asesorScopeUsers: users.filter(
                (u) => u.scope === PvUserScope.ASESOR,
            ).length,
            usersWithoutScope: users.filter((u) => u.scope === PvUserScope.NONE)
                .length,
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
