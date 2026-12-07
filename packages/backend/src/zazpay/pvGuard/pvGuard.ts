// ZAZPAY fork module: enforces PrestaVale's branch row access everywhere data
// leaves the server. Pure rules and messages; the services in this folder call
// them. Rules and the explores to use: analytics-pv docs/lightdash-access.md.
import {
    ExploreType,
    isCustomSqlDimension,
    isSqlTableCalculation,
    type MetricQuery,
    type UserAttributeValueMap,
} from '@lightdash/common';
import { PV_ALL_VALUE, PV_ATTRIBUTE } from '../pvAccessAudit/evaluatePvAccess';

// Projects whose content must respect the `sucursal` row access. Set per
// deployment (k8-manifests); empty turns every guard off.
export const getPvGuardedProjectUuids = (
    env: NodeJS.ProcessEnv = process.env,
): Set<string> =>
    new Set(
        (env.ZAZPAY_PV_GUARD_PROJECTS ?? '')
            .split(',')
            .map((value) => value.trim())
            .filter(Boolean),
    );

export const hasPvGuardedProjects = (env: NodeJS.ProcessEnv = process.env) =>
    getPvGuardedProjectUuids(env).size > 0;

export const isPvGuardedProject = (
    projectUuid: string,
    env: NodeJS.ProcessEnv = process.env,
) => getPvGuardedProjectUuids(env).has(projectUuid);

export const hasPvAllScope = (
    userAttributes: UserAttributeValueMap | undefined,
) => (userAttributes?.[PV_ATTRIBUTE] ?? []).includes(PV_ALL_VALUE);

// Explores whose rows carry the branch filter. Kept in sync with the dbt models
// that have a `sucursal` sql_filter (analytics-pv docs/lightdash-access.md).
export const PV_BRANCH_FILTERED_EXPLORES = [
    'int_spine__vales',
    'int_spine__prestamos_personales',
    'int_colocacion__creditos',
    'int_distribuidoras__distribuidoras',
    'int_cobranza__cuotas',
    'int_cartera__distribuidoras',
    'int_metas__metas',
    'int_metas__avance',
];

export enum PvBypassReason {
    RAW_SQL = 'raw_sql',
    MERGE = 'merge',
    NON_DBT_EXPLORE = 'non_dbt_explore',
    CUSTOM_SQL_DIMENSION = 'custom_sql_dimension',
    SQL_TABLE_CALCULATION = 'sql_table_calculation',
    CUSTOM_SQL_METRIC = 'custom_sql_metric',
    EXTERNAL_SQL = 'external_sql',
}

const REASON_TEXT: Record<PvBypassReason, string> = {
    [PvBypassReason.RAW_SQL]:
        'usa SQL escrito a mano (gráfica SQL, SQL Runner o nodo SQL)',
    [PvBypassReason.MERGE]: 'combina consultas (merge)',
    [PvBypassReason.NON_DBT_EXPLORE]:
        'usa un explore que no viene de dbt (vista virtual o fuente externa)',
    [PvBypassReason.CUSTOM_SQL_DIMENSION]:
        'tiene una dimensión con SQL personalizado',
    [PvBypassReason.SQL_TABLE_CALCULATION]: 'tiene un cálculo de tabla en SQL',
    [PvBypassReason.CUSTOM_SQL_METRIC]:
        'tiene una métrica con SQL escrito a mano',
    [PvBypassReason.EXTERNAL_SQL]: 'consulta una fuente externa con SQL',
};

export const describePvBypass = (reasons: PvBypassReason[]) =>
    [...new Set(reasons)].map((reason) => REASON_TEXT[reason]).join('; ');

export const PV_HOW_TO_BUILD = `Para sucursales, regiones o asesores construye el contenido sobre un explore con filtro por sucursal (${PV_BRANCH_FILTERED_EXPLORES.join(
    ', ',
)}), con dimensiones, métricas y fórmulas normales: sin SQL, sin merges y sin dimensiones o métricas con SQL personalizado. Lo que necesite SQL guárdalo en un espacio solo para PV Corporativo.`;

export type PvQueryShape = {
    isRawSql: boolean;
    isMerge: boolean;
    exploreType: ExploreType | undefined;
    metricQuery: Pick<
        MetricQuery,
        'customDimensions' | 'tableCalculations'
    > | null;
    handWrittenMetricCount: number;
};

// Why a query skips the dbt sql_filter, or an empty list when it doesn't.
export const findPvBypassReasons = (query: PvQueryShape): PvBypassReason[] => {
    const reasons: PvBypassReason[] = [];
    if (query.isRawSql) reasons.push(PvBypassReason.RAW_SQL);
    if (query.isMerge) reasons.push(PvBypassReason.MERGE);
    if (
        !query.isRawSql &&
        query.exploreType !== undefined &&
        query.exploreType !== ExploreType.DEFAULT &&
        query.exploreType !== ExploreType.PRE_AGGREGATE
    ) {
        reasons.push(PvBypassReason.NON_DBT_EXPLORE);
    }
    if (query.metricQuery) {
        if (
            (query.metricQuery.customDimensions ?? []).some(
                isCustomSqlDimension,
            )
        ) {
            reasons.push(PvBypassReason.CUSTOM_SQL_DIMENSION);
        }
        if (
            (query.metricQuery.tableCalculations ?? []).some(
                isSqlTableCalculation,
            )
        ) {
            reasons.push(PvBypassReason.SQL_TABLE_CALCULATION);
        }
    }
    if (query.handWrittenMetricCount > 0) {
        reasons.push(PvBypassReason.CUSTOM_SQL_METRIC);
    }
    return reasons;
};

// Shown to a user without access to every branch when a query would skip the
// branch filter: on a dashboard, in the UI, in an agent or through MCP.
export const pvQueryBlockedMessage = (reasons: PvBypassReason[]) =>
    `Acceso por sucursal: esta consulta ${describePvBypass(
        reasons,
    )}, lo que no aplica el filtro por sucursal, y solo la pueden ver usuarios con acceso a todas las sucursales. Pide a corporativo que la reconstruya. ${PV_HOW_TO_BUILD}`;
