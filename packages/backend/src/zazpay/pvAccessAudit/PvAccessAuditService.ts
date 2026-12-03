import {
    DashboardTileTypes,
    ForbiddenError,
    getErrorMessage,
    isCustomSqlDimension,
    isOrganizationMemberProfileWithGroups,
    isSqlTableCalculation,
    OrganizationMemberRole,
    parsePvAccessGroupName,
    PvAccessType,
    RequestMethod,
    type Group,
    type RegisteredAccount,
    type SchedulerAndTargets,
    type SessionUser,
} from '@lightdash/common';
import type { DashboardService } from '../../services/DashboardService/DashboardService';
import type { OrganizationService } from '../../services/OrganizationService/OrganizationService';
import type { ProjectService } from '../../services/ProjectService/ProjectService';
import type { SavedChartService } from '../../services/SavedChartsService/SavedChartService';
import type { SavedSqlService } from '../../services/SavedSqlService/SavedSqlService';
import type { SchedulerService } from '../../services/SchedulerService/SchedulerService';
import type { SpaceService } from '../../services/SpaceService/SpaceService';
import type { UserAttributesService } from '../../services/UserAttributesService/UserAttributesService';
import {
    evaluatePvAccess,
    PV_ALL_VALUE,
    PV_ATTRIBUTE,
    referencesPvAttribute,
    type PvAccessAuditReport,
    type PvAuditAttribute,
    type PvAuditChart,
    type PvAuditDashboard,
    type PvAuditExploreRule,
    type PvAuditScheduler,
    type PvAuditSpace,
    type PvAuditUser,
} from './evaluatePvAccess';

const PAGE = { page: 1, pageSize: 1000 };

export type PvAccessAuditResponse = PvAccessAuditReport & {
    loadErrors: string[];
};

type Dependencies = {
    organizationService: OrganizationService;
    userAttributesService: UserAttributesService;
    projectService: ProjectService;
    spaceService: SpaceService;
    dashboardService: DashboardService;
    savedChartService: SavedChartService;
    savedSqlService: SavedSqlService;
    schedulerService: SchedulerService;
};

const describeTargets = (scheduler: SchedulerAndTargets) => {
    const emailRecipients: string[] = [];
    const otherTargets: string[] = [];
    scheduler.targets.forEach((target) => {
        if ('recipient' in target) emailRecipients.push(target.recipient);
        else if ('channel' in target)
            otherTargets.push(`Slack ${target.channel}`);
        else otherTargets.push('webhook');
    });
    return { emailRecipients, otherTargets };
};

// Loads PrestaVale's users, content and deliveries through the existing
// services (as the calling admin) and hands them to evaluatePvAccess.
export class PvAccessAuditService {
    constructor(private readonly deps: Dependencies) {}

    async run(
        account: RegisteredAccount,
        user: SessionUser,
        projectUuid: string,
    ): Promise<PvAccessAuditResponse> {
        if (user.ability.cannot('manage', 'Organization')) {
            throw new ForbiddenError(
                'Only organization admins can run the audit',
            );
        }
        const loadErrors: string[] = [];
        const attempt = async <T>(
            label: string,
            fn: () => Promise<T>,
        ): Promise<T | null> => {
            try {
                return await fn();
            } catch (e) {
                loadErrors.push(`${label}: ${getErrorMessage(e)}`);
                return null;
            }
        };

        const members = await this.deps.organizationService.getUsers(
            user,
            100,
            PAGE,
        );
        const users: PvAuditUser[] = members.data.map((m) => ({
            userUuid: m.userUuid,
            email: m.email,
            name: `${m.firstName} ${m.lastName}`.trim(),
            organizationRole: m.role,
            isPending: m.isPending ?? false,
            groups: isOrganizationMemberProfileWithGroups(m)
                ? m.groups.map((g) => ({ uuid: g.uuid, name: g.name }))
                : [],
        }));

        const attributes = await this.deps.userAttributesService.getAll(
            account,
            RequestMethod.BACKEND,
        );
        const sucursal = attributes.find((a) => a.name === PV_ATTRIBUTE);
        const attribute: PvAuditAttribute | null = sucursal
            ? {
                  userValues: Object.fromEntries(
                      sucursal.users.map((u) => [u.userUuid, u.values]),
                  ),
                  groupValues: Object.fromEntries(
                      sucursal.groups.map((g) => [g.groupUuid, g.values]),
                  ),
                  defaults: sucursal.attributeDefaults,
              }
            : null;

        const { data: groups } =
            await this.deps.organizationService.listGroupsInOrganization(
                user,
                undefined,
                PAGE,
            );
        const branchLabels: Record<string, string> = {};
        (groups as Group[]).forEach((group) => {
            const parsed = parsePvAccessGroupName(group.name);
            const values = attribute?.groupValues[group.uuid] ?? [];
            if (parsed?.type === PvAccessType.SUCURSAL && values.length === 1) {
                branchLabels[values[0]] = parsed.label;
            }
        });

        // A space's `access` list leaves out users who reach the project through
        // a group, so inherited spaces count everyone with project access.
        const [directMembers, projectGroups] = await Promise.all([
            this.deps.projectService.getProjectAccess(user, projectUuid),
            this.deps.projectService.getProjectGroupAccesses(user, projectUuid),
        ]);
        const directUuids = new Set(directMembers.map((m) => m.userUuid));
        const projectGroupUuids = new Set(
            projectGroups.map((g) => g.groupUuid),
        );
        const projectUserUuids = users
            .filter(
                (u) =>
                    u.organizationRole !== OrganizationMemberRole.MEMBER ||
                    directUuids.has(u.userUuid) ||
                    u.groups.some((g) => projectGroupUuids.has(g.uuid)),
            )
            .map((u) => u.userUuid);
        const membersOfGroups = (groupUuids: string[]) =>
            users
                .filter((u) =>
                    u.groups.some((g) => groupUuids.includes(g.uuid)),
                )
                .map((u) => u.userUuid);

        const spaces: PvAuditSpace[] = [];
        const dashboardUuids = new Map<string, string>();
        const sqlCandidates = new Set<string>();
        const semanticUuids = new Set<string>();
        const summaries = await this.deps.projectService.getSpaces(
            user,
            projectUuid,
        );
        await Promise.all(
            summaries.map(async (summary) => {
                const space = await attempt(`space ${summary.name}`, () =>
                    this.deps.spaceService.getSpace(
                        projectUuid,
                        user,
                        summary.uuid,
                    ),
                );
                if (!space) return;
                const impact = await attempt(
                    `space ${summary.name} contents`,
                    () =>
                        this.deps.spaceService.getDeleteImpact(
                            user,
                            summary.uuid,
                        ),
                );
                const semantic = space.queries.map((q) => q.uuid);
                semantic.forEach((uuid) => semanticUuids.add(uuid));
                const allInSpace = (impact?.charts ?? [])
                    .filter((c) => c.spaceUuid === summary.uuid)
                    .map((c) => c.uuid);
                allInSpace
                    .filter((uuid) => !semantic.includes(uuid))
                    .forEach((uuid) => sqlCandidates.add(uuid));
                space.dashboards.forEach((d) =>
                    dashboardUuids.set(d.uuid, summary.uuid),
                );
                spaces.push({
                    uuid: summary.uuid,
                    name: summary.name,
                    viewerUserUuids: [
                        ...new Set([
                            ...space.access.map((a) => a.userUuid),
                            ...(space.inheritsFromOrgOrProject
                                ? projectUserUuids
                                : []),
                            ...membersOfGroups(
                                space.groupsAccess.map((g) => g.groupUuid),
                            ),
                        ]),
                    ],
                    chartUuids: [...new Set([...semantic, ...allInSpace])],
                });
            }),
        );

        const dashboards: PvAuditDashboard[] = [];
        await Promise.all(
            [...dashboardUuids.entries()].map(async ([uuid, spaceUuid]) => {
                const dashboard = await attempt(`dashboard ${uuid}`, () =>
                    this.deps.dashboardService.getByIdOrSlug(user, uuid),
                );
                if (!dashboard) return;
                const chartUuids: string[] = [];
                dashboard.tiles.forEach((tile) => {
                    if (
                        tile.type === DashboardTileTypes.SAVED_CHART &&
                        tile.properties.savedChartUuid
                    ) {
                        semanticUuids.add(tile.properties.savedChartUuid);
                        chartUuids.push(tile.properties.savedChartUuid);
                    } else if (
                        tile.type === DashboardTileTypes.SQL_CHART &&
                        tile.properties.savedSqlUuid
                    ) {
                        sqlCandidates.add(tile.properties.savedSqlUuid);
                        chartUuids.push(tile.properties.savedSqlUuid);
                    }
                });
                dashboards.push({
                    uuid,
                    name: dashboard.name,
                    spaceUuid,
                    chartUuids,
                });
            }),
        );

        const charts: PvAuditChart[] = [];
        await Promise.all(
            [...semanticUuids].map(async (uuid) => {
                const chart = await attempt(`chart ${uuid}`, () =>
                    this.deps.savedChartService.get(uuid, account, {
                        projectUuid,
                    }),
                );
                if (!chart) return;
                const { metricQuery } = chart;
                charts.push({
                    kind: 'semantic',
                    uuid,
                    name: chart.name,
                    exploreName: chart.tableName,
                    customSql: [
                        ...(metricQuery.customDimensions ?? [])
                            .filter(isCustomSqlDimension)
                            .map((d) => d.sql),
                        ...metricQuery.tableCalculations
                            .filter(isSqlTableCalculation)
                            .map((t) => t.sql),
                    ],
                });
            }),
        );
        await Promise.all(
            [...sqlCandidates]
                .filter((uuid) => !semanticUuids.has(uuid))
                .map(async (uuid) => {
                    // Composer charts share the listing; they are not SQL charts.
                    const sqlChart = await this.deps.savedSqlService
                        .getSqlChart(user, projectUuid, uuid)
                        .catch(() => null);
                    if (sqlChart) {
                        charts.push({
                            kind: 'sql',
                            uuid,
                            name: sqlChart.name,
                            sql: sqlChart.sql,
                        });
                    }
                }),
        );

        const explores: Record<string, PvAuditExploreRule> = {};
        await Promise.all(
            [
                ...new Set(
                    charts.flatMap((c) =>
                        c.kind === 'semantic' ? [c.exploreName] : [],
                    ),
                ),
            ].map(async (name) => {
                const explore = await attempt(`explore ${name}`, () =>
                    this.deps.projectService.getExplore(
                        account,
                        projectUuid,
                        name,
                    ),
                );
                const table = explore?.tables[explore.baseTable];
                if (!table) return;
                const required = table.requiredAttributes?.[PV_ATTRIBUTE];
                const requiredValues = Array.isArray(required)
                    ? required
                    : [required];
                explores[name] = {
                    branchFiltered: referencesPvAttribute(
                        table.uncompiledSqlWhere ?? table.sqlWhere,
                    ),
                    allOnly:
                        requiredValues.length === 1 &&
                        requiredValues[0] === PV_ALL_VALUE,
                };
            }),
        );

        const schedulerPage = await attempt('scheduled deliveries', () =>
            this.deps.schedulerService.getSchedulers(user, projectUuid, PAGE),
        );
        const schedulers: PvAuditScheduler[] = (schedulerPage?.data ?? []).map(
            (s) => ({
                uuid: s.schedulerUuid,
                name: s.name,
                enabled: s.enabled,
                createdByUserUuid: s.createdBy,
                resourceName: s.savedChartName ?? s.dashboardName ?? '',
                ...describeTargets(s),
            }),
        );

        const report = evaluatePvAccess({
            projectUuid,
            users,
            attribute,
            branchLabels,
            spaces,
            dashboards,
            charts,
            explores,
            schedulers,
        });
        return { ...report, loadErrors: loadErrors.sort() };
    }
}
