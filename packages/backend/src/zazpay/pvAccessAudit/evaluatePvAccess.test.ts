import { describe, expect, it } from 'vitest';
import {
    evaluatePvAccess,
    PvFindingKind,
    PvUserScope,
    type PvAuditInput,
} from './evaluatePvAccess';

const FILTER =
    "${TABLE}.branch_id IN (${lightdash.attributes.sucursal}) OR 'todas' IN (${lightdash.attributes.sucursal})";

const baseInput = (): PvAuditInput => ({
    projectUuid: 'project',
    users: [
        {
            userUuid: 'corp',
            email: 'corp@prestavale.mx',
            name: 'Corp',
            organizationRole: 'member',
            isPending: false,
            groups: [{ uuid: 'g-corp', name: 'PV Corporativo' }],
        },
        {
            userUuid: 'culiacan',
            email: 'cln@prestavale.mx',
            name: 'Culiacan',
            organizationRole: 'member',
            isPending: false,
            groups: [{ uuid: 'g-cln', name: 'PV Sucursal - Culiacan' }],
        },
        {
            userUuid: 'asesor',
            email: 'asesor@prestavale.mx',
            name: 'Asesor',
            organizationRole: 'member',
            isPending: false,
            groups: [{ uuid: 'g-asesores', name: 'PV Asesores' }],
        },
        {
            userUuid: 'nobody',
            email: 'none@prestavale.mx',
            name: 'None',
            organizationRole: 'member',
            isPending: true,
            groups: [],
        },
    ],
    attribute: {
        userValues: {},
        groupValues: {
            'g-corp': ['todas'],
            'g-cln': ['b-cln'],
            'g-asesores': ['asesor'],
        },
        defaults: null,
    },
    branchLabels: { 'b-cln': 'Culiacan' },
    spaces: [
        {
            uuid: 'shared',
            name: 'Compartido',
            viewerUserUuids: ['corp', 'culiacan', 'asesor', 'nobody'],
            chartUuids: [],
        },
        {
            uuid: 'corp-only',
            name: 'Corporativo',
            viewerUserUuids: ['corp'],
            chartUuids: ['c-staging-private', 'sql-private'],
        },
    ],
    dashboards: [
        {
            uuid: 'd1',
            name: 'Operación',
            spaceUuid: 'shared',
            chartUuids: ['c-filtered', 'c-staging', 'sql-open', 'sql-ok'],
        },
    ],
    charts: [
        {
            kind: 'semantic',
            uuid: 'c-filtered',
            name: 'Colocación por plaza',
            exploreName: 'int_colocacion__creditos',
            customSql: [],
        },
        {
            kind: 'semantic',
            uuid: 'c-staging',
            name: 'Distribuidoras',
            exploreName: 'stg_gateway_public__distributor',
            customSql: ['(select count(*) from x)'],
        },
        {
            kind: 'semantic',
            uuid: 'c-staging-private',
            name: 'Privado',
            exploreName: 'stg_gateway_public__distributor',
            customSql: [],
        },
        {
            kind: 'sql',
            uuid: 'sql-open',
            name: 'SQL libre',
            sql: 'select * from int.int_spine__vales',
        },
        {
            kind: 'sql',
            uuid: 'sql-ok',
            name: 'SQL filtrado',
            sql: `select * from int.int_spine__vales where ${FILTER}`,
        },
        {
            kind: 'sql',
            uuid: 'sql-private',
            name: 'SQL corporativo',
            sql: 'select 1',
        },
    ],
    explores: {
        int_colocacion__creditos: { branchFiltered: true, allOnly: false },
        stg_gateway_public__distributor: {
            branchFiltered: false,
            allOnly: true,
        },
    },
    schedulers: [
        {
            uuid: 's1',
            name: 'Diario',
            enabled: true,
            createdByUserUuid: 'corp',
            resourceName: 'Operación',
            emailRecipients: ['cln@prestavale.mx', 'corp@prestavale.mx'],
            otherTargets: [],
        },
        {
            uuid: 's2',
            name: 'Solo corporativo',
            enabled: true,
            createdByUserUuid: 'corp',
            resourceName: 'Operación',
            emailRecipients: ['corp@prestavale.mx'],
            otherTargets: [],
        },
    ],
});

const kinds = (input: PvAuditInput) =>
    evaluatePvAccess(input, new Date('2026-12-03')).findings.map(
        (f) => `${f.kind}:${f.resourceUuid}`,
    );

describe('evaluatePvAccess', () => {
    it('classifies users by their effective sucursal values', () => {
        const report = evaluatePvAccess(baseInput());
        const byEmail = Object.fromEntries(
            report.users.map((u) => [u.email, u]),
        );
        expect(byEmail['corp@prestavale.mx'].scope).toBe(PvUserScope.ALL);
        expect(byEmail['cln@prestavale.mx']).toMatchObject({
            scope: PvUserScope.BRANCHES,
            branches: ['Culiacan'],
        });
        expect(byEmail['asesor@prestavale.mx']).toMatchObject({
            scope: PvUserScope.ASESOR,
            branches: [],
        });
        expect(byEmail['none@prestavale.mx'].scope).toBe(PvUserScope.NONE);
    });

    it('flags only content a branch-scoped user can open', () => {
        const found = kinds(baseInput());
        expect(found).toContain(
            `${PvFindingKind.UNFILTERED_SQL_CHART}:sql-open`,
        );
        expect(found).toContain(
            `${PvFindingKind.CHART_FORBIDDEN_FOR_VIEWERS}:c-staging`,
        );
        expect(found).toContain(`${PvFindingKind.CUSTOM_SQL}:c-staging`);
        expect(found).not.toContain(
            `${PvFindingKind.UNFILTERED_SQL_CHART}:sql-ok`,
        );
        expect(found.some((f) => f.endsWith(':sql-private'))).toBe(false);
        expect(found.some((f) => f.endsWith(':c-filtered'))).toBe(false);
    });

    it('flags an explore without any rule as critical', () => {
        const input = baseInput();
        input.explores.int_colocacion__creditos = {
            branchFiltered: false,
            allOnly: false,
        };
        const finding = evaluatePvAccess(input).findings.find(
            (f) => f.resourceUuid === 'c-filtered',
        );
        expect(finding).toMatchObject({
            kind: PvFindingKind.UNPROTECTED_EXPLORE,
            severity: 'critical',
            affectedEmails: [
                'asesor@prestavale.mx',
                'cln@prestavale.mx',
                'none@prestavale.mx',
            ],
        });
    });

    it('flags deliveries from a broader creator to narrower recipients', () => {
        const report = evaluatePvAccess(baseInput());
        const deliveries = report.findings.filter(
            (f) => f.kind === PvFindingKind.DELIVERY_BROADER_THAN_RECIPIENTS,
        );
        expect(deliveries).toHaveLength(1);
        expect(deliveries[0]).toMatchObject({
            resourceUuid: 's1',
            affectedEmails: ['cln@prestavale.mx'],
        });
    });

    it('flags users with access but no sucursal value', () => {
        expect(kinds(baseInput())).toContain(
            `${PvFindingKind.USER_WITHOUT_SCOPE}:nobody`,
        );
    });
});
