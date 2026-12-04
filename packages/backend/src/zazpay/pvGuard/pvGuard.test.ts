import {
    CustomDimensionType,
    DimensionType,
    ExploreType,
    TableCalculationType,
    type MetricQuery,
} from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import {
    pvRecipientProblem,
    PvRecipientProblem,
    toPvScope,
} from './pvDeliveryRules';
import {
    findPvBypassReasons,
    getPvGuardedProjectUuids,
    hasPvAllScope,
    PvBypassReason,
    pvQueryBlockedMessage,
} from './pvGuard';
import { getPvAgentInstructions, getPvMcpInstructions } from './pvInstructions';

const PV = '54902a04-b6b7-43ef-8536-e171aeef5c33';

const semantic = (
    overrides: Partial<
        Pick<MetricQuery, 'customDimensions' | 'tableCalculations'>
    > = {},
) => ({
    isRawSql: false,
    isMerge: false,
    exploreType: ExploreType.DEFAULT,
    metricQuery: { customDimensions: [], tableCalculations: [], ...overrides },
    handWrittenMetricCount: 0,
});

describe('pvGuard config and scope', () => {
    it('reads the guarded projects from the environment', () => {
        expect([
            ...getPvGuardedProjectUuids({
                ZAZPAY_PV_GUARD_PROJECTS: ` ${PV} , ,other`,
            }),
        ]).toEqual([PV, 'other']);
        expect(getPvGuardedProjectUuids({}).size).toBe(0);
    });

    it('treats only todas as access to every branch', () => {
        expect(hasPvAllScope({ sucursal: ['todas'] })).toBe(true);
        expect(hasPvAllScope({ sucursal: ['b1', 'b2'] })).toBe(false);
        expect(hasPvAllScope({ sucursal: ['asesor'] })).toBe(false);
        expect(hasPvAllScope({})).toBe(false);
    });
});

describe('findPvBypassReasons', () => {
    it('lets an ordinary semantic query through', () => {
        expect(findPvBypassReasons(semantic())).toEqual([]);
        expect(
            findPvBypassReasons({
                ...semantic(),
                exploreType: ExploreType.PRE_AGGREGATE,
            }),
        ).toEqual([]);
    });

    it('flags raw SQL, merges and explores that are not from dbt', () => {
        expect(
            findPvBypassReasons({
                ...semantic(),
                isRawSql: true,
                exploreType: ExploreType.VIRTUAL,
                metricQuery: null,
            }),
        ).toEqual([PvBypassReason.RAW_SQL]);
        expect(
            findPvBypassReasons({
                ...semantic(),
                isMerge: true,
                metricQuery: null,
            }),
        ).toEqual([PvBypassReason.MERGE]);
        expect(
            findPvBypassReasons({
                ...semantic(),
                exploreType: ExploreType.VIRTUAL,
            }),
        ).toEqual([PvBypassReason.NON_DBT_EXPLORE]);
    });

    it('flags custom SQL inside a semantic query', () => {
        const reasons = findPvBypassReasons({
            ...semantic({
                customDimensions: [
                    {
                        id: 'x',
                        name: 'x',
                        table: 't',
                        type: CustomDimensionType.SQL,
                        sql: 'select 1',
                        dimensionType: DimensionType.STRING,
                    },
                ],
                tableCalculations: [
                    {
                        name: 'tc',
                        displayName: 'tc',
                        sql: '1',
                        type: TableCalculationType.NUMBER,
                    },
                ],
            }),
            handWrittenMetricCount: 1,
        });
        expect(reasons).toEqual([
            PvBypassReason.CUSTOM_SQL_DIMENSION,
            PvBypassReason.SQL_TABLE_CALCULATION,
            PvBypassReason.CUSTOM_SQL_METRIC,
        ]);
        expect(pvQueryBlockedMessage(reasons)).toContain('Acceso por sucursal');
    });
});

describe('pvRecipientProblem', () => {
    const corp = { userUuid: 'corp', scope: toPvScope(['todas']) };
    const culiacan = { userUuid: 'cul', scope: toPvScope(['b1']) };
    const email = (userUuid: string | null, values: string[]) => ({
        kind: 'email' as const,
        address: 'x@example.com',
        userUuid,
        scope: toPvScope(values),
    });

    it('lets corporativo send only to todas users', () => {
        expect(pvRecipientProblem(corp, email('other', ['todas']))).toBeNull();
        expect(pvRecipientProblem(corp, email('cul', ['b1']))).toBe(
            PvRecipientProblem.LESS_ACCESS,
        );
        expect(pvRecipientProblem(corp, email('corp', ['todas']))).toBeNull();
    });

    it('lets a branch send to users who cover its branches', () => {
        expect(
            pvRecipientProblem(culiacan, email('region', ['b1', 'b2'])),
        ).toBeNull();
        expect(pvRecipientProblem(culiacan, email('other', ['b2']))).toBe(
            PvRecipientProblem.LESS_ACCESS,
        );
    });

    it('refuses outside emails, channels and asesor-scoped creators', () => {
        expect(pvRecipientProblem(corp, email(null, []))).toBe(
            PvRecipientProblem.NOT_A_USER,
        );
        expect(
            pvRecipientProblem(corp, { kind: 'channel', label: 'Slack #x' }),
        ).toBe(PvRecipientProblem.CHANNEL);
        expect(
            pvRecipientProblem(
                { userUuid: 'a1', scope: toPvScope(['asesor']) },
                email('a2', ['asesor']),
            ),
        ).toBe(PvRecipientProblem.LESS_ACCESS);
    });
});

describe('pvInstructions', () => {
    it('is empty when no project is guarded', () => {
        const previous = process.env.ZAZPAY_PV_GUARD_PROJECTS;
        delete process.env.ZAZPAY_PV_GUARD_PROJECTS;
        expect(getPvMcpInstructions()).toBeNull();
        expect(getPvAgentInstructions(PV)).toBeNull();
        process.env.ZAZPAY_PV_GUARD_PROJECTS = PV;
        expect(getPvMcpInstructions()).toContain(PV);
        expect(getPvAgentInstructions(PV)).toContain('prestavale-acceso');
        expect(getPvAgentInstructions('other')).toBeNull();
        if (previous === undefined) delete process.env.ZAZPAY_PV_GUARD_PROJECTS;
        else process.env.ZAZPAY_PV_GUARD_PROJECTS = previous;
    });
});
