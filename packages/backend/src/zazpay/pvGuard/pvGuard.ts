// ZAZPAY fork module: enforces PrestaVale's row access by area everywhere data
// leaves the server. Pure rules and messages; the services in this folder call
// them. Rules and the explores to use: analytics-pv docs/lightdash-access.md.
import {
    ExploreType,
    isCustomSqlDimension,
    isSqlTableCalculation,
    type MetricQuery,
} from '@lightdash/common';
import { PV_FILTERED_EXPLORES, PvArea } from '../pvAccess';

// Projects whose content must respect PrestaVale's row access. Set per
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

export const PV_HOW_TO_BUILD = `Construye el contenido sobre los explores con filtro del área de quien lo verá (plazas: ${PV_FILTERED_EXPLORES[
    PvArea.SUCURSAL
].join(', ')}; promotoría: ${PV_FILTERED_EXPLORES[PvArea.PROMOTORIA].join(
    ', ',
)}), con dimensiones, métricas y fórmulas normales: sin SQL, sin merges y sin dimensiones o métricas con SQL personalizado. Lo que necesite SQL guárdalo en un espacio solo para corporativo.`;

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

// Shown to a user without `corporativo` when a query would skip the row
// filter: on a dashboard, in the UI, in an agent or through MCP.
export const pvQueryBlockedMessage = (reasons: PvBypassReason[]) =>
    `Acceso por área: esta consulta ${describePvBypass(
        reasons,
    )}, lo que no aplica el filtro de filas, y solo la puede ver corporativo. Pide a corporativo que la reconstruya. ${PV_HOW_TO_BUILD}`;
