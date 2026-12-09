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
            userUuid: 'nacional',
            email: 'nacional@prestavale.mx',
            name: 'Nacional',
            organizationRole: 'member',
            isPending: false,
            groups: [{ uuid: 'g-nacional', name: 'PV Nacional' }],
        },
        {
            userUuid: 'promotoria',
            email: 'promotoria@prestavale.mx',
            name: 'Promotoria',
            organizationRole: 'member',
            isPending: false,
            groups: [{ uuid: 'g-promotoria', name: 'PV Promotoría' }],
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
    attributes: {
        corporativo: {
            userValues: {},
            groupValues: { 'g-corp': ['si'] },
            defaults: null,
        },
        sucursal: {
            userValues: {},
            groupValues: {
                'g-corp': ['todas'],
                'g-cln': ['b-cln'],
                'g-asesores': ['asesor'],
                'g-nacional': ['todas'],
            },
            defaults: null,
        },
        promotoria: {
            userValues: {},
            groupValues: {
                'g-corp': ['todas'],
                'g-cln': ['b-cln'],
                'g-nacional': ['todas'],
                'g-promotoria': ['todas'],
            },
            defaults: null,
        },
    },
    branchLabels: { 'b-cln': 'Culiacan' },
    spaces: [
        {
            uuid: 'shared',
            name: 'Compartido',
            viewerUserUuids: [
                'corp',
                'culiacan',
                'asesor',
                'nacional',
                'promotoria',
                'nobody',
            ],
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
            chartUuids: [
                'c-filtered',
                'c-promotoria',
                'c-staging',
                'sql-open',
                'sql-ok',
            ],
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
            uuid: 'c-promotoria',
            name: 'Metas de promotoría',
            exploreName: 'int_metas__metas_promotoria',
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
        int_colocacion__creditos: {
            filterAttributes: ['sucursal'],
        },
        int_metas__metas_promotoria: {
            filterAttributes: ['promotoria'],
        },
        stg_gateway_public__distributor: {
            filterAttributes: [],
            requiredAttributes: { corporativo: ['si'] },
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
    it('classifies users by their effective values in each area', () => {
        const report = evaluatePvAccess(baseInput());
        const byEmail = Object.fromEntries(
            report.users.map((u) => [u.email, u]),
        );
        expect(byEmail['corp@prestavale.mx'].corporativo).toBe(true);
        expect(byEmail['nacional@prestavale.mx']).toMatchObject({
            corporativo: false,
            areas: {
                sucursal: { scope: PvUserScope.ALL },
                promotoria: { scope: PvUserScope.ALL },
                rrhh: { scope: PvUserScope.NONE },
            },
        });
        expect(byEmail['cln@prestavale.mx'].areas.sucursal).toEqual({
            scope: PvUserScope.BRANCHES,
            branches: ['Culiacan'],
        });
        expect(byEmail['asesor@prestavale.mx'].areas.sucursal).toEqual({
            scope: PvUserScope.ASESOR,
            branches: [],
        });
        expect(byEmail['none@prestavale.mx'].areas.sucursal.scope).toBe(
            PvUserScope.NONE,
        );
        expect(report.summary).toMatchObject({
            users: 6,
            corporativoUsers: 1,
            usersWithoutScope: 1,
        });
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
        expect(found).not.toContain(
            `${PvFindingKind.UNPROTECTED_EXPLORE}:c-filtered`,
        );
    });

    it('does not treat todas in every area as corporativo', () => {
        const sqlOpen = evaluatePvAccess(baseInput()).findings.find(
            (f) => f.kind === PvFindingKind.UNFILTERED_SQL_CHART,
        );
        expect(sqlOpen?.affectedEmails).toContain('nacional@prestavale.mx');
        expect(sqlOpen?.affectedEmails).not.toContain('corp@prestavale.mx');
    });

    it('flags viewers without a value in the attribute an explore needs', () => {
        const findings = evaluatePvAccess(baseInput()).findings.filter(
            (f) => f.kind === PvFindingKind.CHART_FORBIDDEN_FOR_VIEWERS,
        );
        const byChart = Object.fromEntries(
            findings.map((f) => [f.resourceUuid, f.affectedEmails]),
        );
        expect(byChart['c-filtered']).toEqual([
            'none@prestavale.mx',
            'promotoria@prestavale.mx',
        ]);
        expect(byChart['c-promotoria']).toEqual([
            'asesor@prestavale.mx',
            'none@prestavale.mx',
        ]);
        expect(byChart['c-staging']).toContain('nacional@prestavale.mx');
    });

    it('flags an explore without any rule as critical', () => {
        const input = baseInput();
        input.explores.int_colocacion__creditos = { filterAttributes: [] };
        const finding = evaluatePvAccess(input).findings.find(
            (f) => f.resourceUuid === 'c-filtered',
        );
        expect(finding).toMatchObject({
            kind: PvFindingKind.UNPROTECTED_EXPLORE,
            severity: 'critical',
            affectedEmails: [
                'asesor@prestavale.mx',
                'cln@prestavale.mx',
                'nacional@prestavale.mx',
                'none@prestavale.mx',
                'promotoria@prestavale.mx',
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

    it('flags viewers with corporativo but no value in the filtered area', () => {
        const input = baseInput();
        input.attributes.sucursal.groupValues['g-corp'] = [];
        const finding = evaluatePvAccess(input).findings.find(
            (f) =>
                f.kind === PvFindingKind.CHART_FORBIDDEN_FOR_VIEWERS &&
                f.resourceUuid === 'c-filtered',
        );
        expect(finding?.affectedEmails).toContain('corp@prestavale.mx');
    });

    it('warns that a filtered SQL chart errors for users without corporativo', () => {
        expect(kinds(baseInput())).toContain(
            `${PvFindingKind.CHART_FORBIDDEN_FOR_VIEWERS}:sql-ok`,
        );
    });

    it('applies any_attributes as Lightdash does', () => {
        const input = baseInput();
        input.explores.int_colocacion__creditos = {
            filterAttributes: [],
            anyAttributes: { corporativo: 'si', promotoria: 'todas' },
        };
        const findings = evaluatePvAccess(input).findings.filter(
            (f) => f.resourceUuid === 'c-filtered',
        );
        expect(findings.map((f) => f.kind)).toEqual([
            PvFindingKind.CHART_FORBIDDEN_FOR_VIEWERS,
        ]);
        expect(findings[0].affectedEmails).not.toContain(
            'promotoria@prestavale.mx',
        );
    });

    it('flags deliveries to a recipient missing one of the creator areas', () => {
        const input = baseInput();
        input.schedulers = [
            {
                uuid: 's3',
                name: 'Nacional',
                enabled: true,
                createdByUserUuid: 'nacional',
                resourceName: 'Operación',
                emailRecipients: ['promotoria@prestavale.mx'],
                otherTargets: [],
            },
        ];
        expect(evaluatePvAccess(input).findings).toContainEqual(
            expect.objectContaining({
                kind: PvFindingKind.DELIVERY_BROADER_THAN_RECIPIENTS,
                affectedEmails: ['promotoria@prestavale.mx'],
            }),
        );
    });

    it('flags users with access but no value in any area', () => {
        expect(kinds(baseInput())).toContain(
            `${PvFindingKind.USER_WITHOUT_SCOPE}:nobody`,
        );
    });
});
