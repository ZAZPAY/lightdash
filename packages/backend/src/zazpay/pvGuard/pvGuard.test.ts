import {
    CustomDimensionType,
    DimensionType,
    ExploreType,
    TableCalculationType,
    type MetricQuery,
} from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import { toPvScope } from '../pvAccess';
import { pvRecipientProblem, PvRecipientProblem } from './pvDeliveryRules';
import {
    findPvBypassReasons,
    getPvGuardedProjectUuids,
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

describe('getPvGuardedProjectUuids', () => {
    it('reads the guarded projects from the environment', () => {
        expect([
            ...getPvGuardedProjectUuids({
                ZAZPAY_PV_GUARD_PROJECTS: ` ${PV} , ,other`,
            }),
        ]).toEqual([PV, 'other']);
        expect(getPvGuardedProjectUuids({}).size).toBe(0);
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
        expect(pvQueryBlockedMessage(reasons)).toContain('Acceso por área');
    });
});

describe('pvRecipientProblem', () => {
    const CORPORATIVO = {
        corporativo: ['si'],
        sucursal: ['todas'],
        promotoria: ['todas'],
        rrhh: ['todas'],
    };
    const NACIONAL = { sucursal: ['todas'], promotoria: ['todas'] };
    const CULIACAN = { sucursal: ['b1'], promotoria: ['b1'] };
    const corp = { userUuid: 'corp', scope: toPvScope(CORPORATIVO) };
    const culiacan = { userUuid: 'cul', scope: toPvScope(CULIACAN) };
    const email = (
        userUuid: string | null,
        values: Record<string, string[]>,
    ) => ({
        kind: 'email' as const,
        address: 'x@example.com',
        userUuid,
        scope: toPvScope(values),
    });

    it('lets corporativo send only to corporativo users', () => {
        expect(
            pvRecipientProblem(corp, email('other', CORPORATIVO)),
        ).toBeNull();
        expect(pvRecipientProblem(corp, email('nacional', NACIONAL))).toBe(
            PvRecipientProblem.LESS_ACCESS,
        );
        expect(pvRecipientProblem(corp, email('corp', CORPORATIVO))).toBeNull();
    });

    it('lets a branch send to users who cover it in every area', () => {
        expect(
            pvRecipientProblem(
                culiacan,
                email('region', {
                    sucursal: ['b1', 'b2'],
                    promotoria: ['b1', 'b2'],
                }),
            ),
        ).toBeNull();
        expect(
            pvRecipientProblem(culiacan, email('nacional', NACIONAL)),
        ).toBeNull();
        expect(
            pvRecipientProblem(culiacan, email('other', { sucursal: ['b2'] })),
        ).toBe(PvRecipientProblem.LESS_ACCESS);
    });

    it('refuses recipients missing one of the creator areas', () => {
        expect(
            pvRecipientProblem(
                { userUuid: 'nacional', scope: toPvScope(NACIONAL) },
                email('promotoria', { promotoria: ['todas'] }),
            ),
        ).toBe(PvRecipientProblem.LESS_ACCESS);
        expect(
            pvRecipientProblem(
                { userUuid: 'rh', scope: toPvScope({ rrhh: ['todas'] }) },
                email('nacional', NACIONAL),
            ),
        ).toBe(PvRecipientProblem.LESS_ACCESS);
    });

    it('refuses outside emails, channels and asesor-scoped creators', () => {
        expect(pvRecipientProblem(corp, email(null, {}))).toBe(
            PvRecipientProblem.NOT_A_USER,
        );
        expect(
            pvRecipientProblem(corp, { kind: 'channel', label: 'Slack #x' }),
        ).toBe(PvRecipientProblem.CHANNEL);
        expect(
            pvRecipientProblem(
                { userUuid: 'a1', scope: toPvScope({ sucursal: ['asesor'] }) },
                email('a2', { sucursal: ['asesor'] }),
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
