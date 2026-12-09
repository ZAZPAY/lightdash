import { describe, expect, it } from 'vitest';
import {
    findPvAttributeReferences,
    isEmptyPvScope,
    isPvCorporativo,
    pvScopeCovers,
    toPvScope,
} from './pvAccess';

describe('isPvCorporativo', () => {
    it('treats only corporativo as access to everything', () => {
        expect(isPvCorporativo({ corporativo: ['si'] })).toBe(true);
        expect(
            isPvCorporativo({
                sucursal: ['todas'],
                promotoria: ['todas'],
                rrhh: ['todas'],
            }),
        ).toBe(false);
        expect(isPvCorporativo({})).toBe(false);
    });
});

describe('findPvAttributeReferences', () => {
    it('reads the PrestaVale attributes a filter uses', () => {
        expect(
            findPvAttributeReferences(
                "${TABLE}.branch_id IN (${lightdash.attributes.promotoria}) OR 'todas' IN (${ld.attr.promotoria}) OR ${lightdash.attribute.region} = 'x'",
            ),
        ).toEqual(['promotoria']);
        expect(findPvAttributeReferences(undefined)).toEqual([]);
    });

    it('ignores references Lightdash does not replace', () => {
        expect(findPvAttributeReferences('${ ld.attr.sucursal }')).toEqual([]);
    });
});

describe('isEmptyPvScope', () => {
    it('treats a user without any area value as having no scope', () => {
        expect(isEmptyPvScope(toPvScope({}))).toBe(true);
        expect(isEmptyPvScope(toPvScope({ rrhh: ['todas'] }))).toBe(false);
        expect(isEmptyPvScope(toPvScope({ corporativo: ['si'] }))).toBe(false);
    });
});

describe('pvScopeCovers', () => {
    const allAreas = toPvScope({
        sucursal: ['todas'],
        promotoria: ['todas'],
        rrhh: ['todas'],
    });
    const corporativo = toPvScope({ corporativo: ['si'] });

    it('covers another scope area by area', () => {
        expect(
            pvScopeCovers(
                toPvScope({ sucursal: ['b1', 'b2'] }),
                toPvScope({ sucursal: ['b1'] }),
            ),
        ).toBe(true);
        expect(
            pvScopeCovers(
                toPvScope({ sucursal: ['b1'] }),
                toPvScope({ sucursal: ['b1'], promotoria: ['b1'] }),
            ),
        ).toBe(false);
    });

    it('covers an asesor only with todas', () => {
        const asesor = toPvScope({ sucursal: ['asesor'] });
        expect(pvScopeCovers(toPvScope({ sucursal: ['asesor'] }), asesor)).toBe(
            false,
        );
        expect(pvScopeCovers(toPvScope({ sucursal: ['todas'] }), asesor)).toBe(
            true,
        );
    });

    it('covers corporativo only with corporativo', () => {
        expect(pvScopeCovers(allAreas, corporativo)).toBe(false);
        expect(pvScopeCovers(corporativo, allAreas)).toBe(true);
        expect(pvScopeCovers(corporativo, corporativo)).toBe(true);
    });
});
