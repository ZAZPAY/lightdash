import { afterEach, describe, expect, it } from 'vitest';
import { deliveryNeedsProjectCheck } from './deliveryRules';

describe('deliveryNeedsProjectCheck', () => {
    const previous = process.env.ZAZPAY_PV_GUARD_PROJECTS;
    afterEach(() => {
        if (previous === undefined) delete process.env.ZAZPAY_PV_GUARD_PROJECTS;
        else process.env.ZAZPAY_PV_GUARD_PROJECTS = previous;
    });

    it('loads the project only for Slack targets or guarded projects', () => {
        delete process.env.ZAZPAY_PV_GUARD_PROJECTS;
        expect(deliveryNeedsProjectCheck([{ recipient: 'a@b.mx' }])).toBe(
            false,
        );
        expect(deliveryNeedsProjectCheck([{ channel: 'C123' }])).toBe(true);
        process.env.ZAZPAY_PV_GUARD_PROJECTS = 'p1';
        expect(deliveryNeedsProjectCheck([{ recipient: 'a@b.mx' }])).toBe(true);
    });
});
