// ZAZPAY fork module: refuses, at execution time, any query that would skip the
// dbt sql_filter for a user without `corporativo`. Every warehouse query runs
// through AsyncQueryService.executePreparedAsyncQuery, so this holds however
// the content was created, moved or shared.
import {
    ForbiddenError,
    getNewHandWrittenAdditionalMetrics,
    type UserAttributeValueMap,
} from '@lightdash/common';
import { MergeQueryComposer } from '../../utils/QueryBuilder/MergeQueryComposer';
import type { QueryComposer } from '../../utils/QueryBuilder/QueryComposer';
import { SqlQueryComposer } from '../../utils/QueryBuilder/SqlQueryComposer';
import { isPvCorporativo } from '../pvAccess';
import {
    findPvBypassReasons,
    isPvGuardedProject,
    PvBypassReason,
    pvQueryBlockedMessage,
} from './pvGuard';

type GetUserAttributes = () => Promise<{
    userAttributes: UserAttributeValueMap;
}>;

export const assertPvQueryAllowed = async ({
    projectUuid,
    queryComposer,
    getUserAttributes,
}: {
    projectUuid: string;
    queryComposer: QueryComposer;
    getUserAttributes: GetUserAttributes;
}): Promise<void> => {
    if (!isPvGuardedProject(projectUuid)) return;
    const { userAttributes } = await getUserAttributes();
    if (isPvCorporativo(userAttributes)) return;

    const isRawSql = queryComposer instanceof SqlQueryComposer;
    const isMerge = queryComposer instanceof MergeQueryComposer;
    const explore = queryComposer.getExplore();
    const metricQuery =
        isRawSql || isMerge ? null : queryComposer.getMetricQuery();
    const handWrittenMetricCount = metricQuery
        ? getNewHandWrittenAdditionalMetrics(
              metricQuery.additionalMetrics ?? [],
              [],
              explore.tables,
          ).length
        : 0;

    const reasons = findPvBypassReasons({
        isRawSql,
        isMerge,
        exploreType: explore.type,
        metricQuery,
        handWrittenMetricCount,
    });
    if (reasons.length > 0) {
        throw new ForbiddenError(pvQueryBlockedMessage(reasons));
    }
};

// External SQL never reaches executePreparedAsyncQuery.
export const assertPvExternalSqlAllowed = async ({
    projectUuid,
    getUserAttributes,
}: {
    projectUuid: string;
    getUserAttributes: GetUserAttributes;
}): Promise<void> => {
    if (!isPvGuardedProject(projectUuid)) return;
    const { userAttributes } = await getUserAttributes();
    if (!isPvCorporativo(userAttributes)) {
        throw new ForbiddenError(
            pvQueryBlockedMessage([PvBypassReason.EXTERNAL_SQL]),
        );
    }
};
