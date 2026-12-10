// ZAZPAY fork module: PrestaVale's access model, shared by the guard and the
// audit. Each area has its own user attribute, so an explore that filters rows
// on one area, or requires it, never shows them to another area's people.
// Rules: analytics-pv docs/lightdash-access.md.
import {
    getUserAttributeRegex,
    type UserAttributeValueMap,
} from '@lightdash/common';

export enum PvArea {
    SUCURSAL = 'sucursal',
    PROMOTORIA = 'promotoria',
    RRHH = 'rrhh',
}

export const PV_AREAS = Object.values(PvArea);

// `corporativo: si` sees every area, staging and committee data, and is the
// only scope that may run content skipping the dbt sql_filter.
export const PV_CORPORATIVO_ATTRIBUTE = 'corporativo';
export const PV_CORPORATIVO_VALUE = 'si';

export const PV_ATTRIBUTES: string[] = [...PV_AREAS, PV_CORPORATIVO_ATTRIBUTE];

// Every row of an area. In `sucursal`, `asesor` means the distributors the
// user coordinates today, matched by their email.
export const PV_ALL_VALUE = 'todas';
export const PV_ASESOR_VALUE = 'asesor';

// Explores whose dbt sql_filter scopes rows by an area's attribute. Kept in
// sync with the analytics-pv models.
export const PV_FILTERED_EXPLORES: Record<
    PvArea.SUCURSAL | PvArea.PROMOTORIA,
    string[]
> = {
    [PvArea.SUCURSAL]: [
        'int_spine__vales',
        'int_spine__prestamos_personales',
        'int_colocacion__creditos',
        'int_distribuidoras__distribuidoras',
        'int_cobranza__cuotas',
        'int_cobranza__estados_de_cuenta',
        'int_cobranza__total_cartera',
        'int_cartera__distribuidoras',
        'int_cartera__distribuidoras_quincena',
        'int_cartera__disponible',
        'int_metas__metas',
        'int_metas__avance',
        'int_metas__ritmo_colocacion',
    ],
    [PvArea.PROMOTORIA]: [
        'int_distribuidoras__distribuidoras_promotoria',
        'int_metas__metas_promotoria',
        'int_metas__avance_promotoria',
    ],
};

// The user attributes a sql_filter or SQL query reads.
export const findAttributeReferences = (
    sql: string | undefined | null,
): string[] => [
    ...new Set(
        [...(sql ?? '').matchAll(getUserAttributeRegex())].map(
            ([, name]) => name,
        ),
    ),
];

export const findPvAttributeReferences = (sql: string | undefined | null) =>
    findAttributeReferences(sql).filter((name) => PV_ATTRIBUTES.includes(name));

export const mapPvAreas = <T>(fn: (area: PvArea) => T): Record<PvArea, T> => ({
    [PvArea.SUCURSAL]: fn(PvArea.SUCURSAL),
    [PvArea.PROMOTORIA]: fn(PvArea.PROMOTORIA),
    [PvArea.RRHH]: fn(PvArea.RRHH),
});

export const isPvCorporativo = (
    userAttributes: UserAttributeValueMap | undefined,
) =>
    (userAttributes?.[PV_CORPORATIVO_ATTRIBUTE] ?? []).includes(
        PV_CORPORATIVO_VALUE,
    );

export type PvAreaScope = {
    all: boolean;
    asesor: boolean;
    branches: Set<string>;
};

export type PvScope = {
    corporativo: boolean;
    areas: Record<PvArea, PvAreaScope>;
};

const toPvAreaScope = (values: string[] | undefined): PvAreaScope => {
    const list = values ?? [];
    return {
        all: list.includes(PV_ALL_VALUE),
        asesor: list.includes(PV_ASESOR_VALUE),
        branches: new Set(
            list.filter((v) => v !== PV_ALL_VALUE && v !== PV_ASESOR_VALUE),
        ),
    };
};

export const toPvScope = (userAttributes: UserAttributeValueMap): PvScope => ({
    corporativo: isPvCorporativo(userAttributes),
    areas: mapPvAreas((area) => toPvAreaScope(userAttributes[area])),
});

export const isEmptyPvScope = (scope: PvScope) =>
    !scope.corporativo &&
    PV_AREAS.every((area) => {
        const { all, asesor, branches } = scope.areas[area];
        return !all && !asesor && branches.size === 0;
    });

// An asesor's rows depend on who they are, so only `todas` covers them.
const coversArea = (scope: PvAreaScope, other: PvAreaScope) => {
    if (scope.all) return true;
    if (other.all || other.asesor) return false;
    return [...other.branches].every((branch) => scope.branches.has(branch));
};

// Whether `scope` sees at least every row `other` sees, in every area.
export const pvScopeCovers = (scope: PvScope, other: PvScope) =>
    scope.corporativo ||
    (!other.corporativo &&
        PV_AREAS.every((area) =>
            coversArea(scope.areas[area], other.areas[area]),
        ));
