# ZAZPAY fork modules

Code that exists only in the ZAZPAY fork. Each module lives in its own
`zazpay/` folder per package so upstream syncs rarely conflict.

## pvProvisioning — "Añadir usuario" for PrestaVale

Provisioners invite a PrestaVale user and add them to one access group
(`PV Sucursal - <plaza>`, `PV Región - <región>`, `PV Asesores` or `PV Corporativo`). Each
group carries the PrestaVale project role and the `sucursal` user attribute.
The module calls the existing invite and group services with the caller's own
account, so Lightdash's permission checks and audit log apply unchanged. The
button shows to users who can create invite links and manage groups (the
`PV Provisionador` org role, or admins).

- `packages/common/src/zazpay/pvProvisioning.ts` — shared types and group naming rules
- `packages/backend/src/zazpay/pvProvisioning/` — controller (`/api/v1/zazpay/pv-provisioning`) and service
- `packages/frontend/src/zazpay/pvProvisioning/` — nav button, modal and hooks

## pvAccessAudit — who in PrestaVale can see what

`GET /api/v1/zazpay/pv-access-audit/projects/{projectUuid}` (org admins only, API keys
allowed) reports each user's effective `sucursal` scope and the content that can show
someone rows outside their branches: charts on explores without a row-access rule, SQL
charts that ignore the attribute, custom SQL, and scheduled deliveries whose creator sees
more than their recipients. Loading goes through existing services as the caller;
`evaluatePvAccess.ts` holds the rules as a pure function. Called on a schedule by
Presta-Vale/analytics-pv (`lightdash-access-audit`). No upstream file is touched.

- `packages/backend/src/zazpay/pvAccessAudit/` — controller, loader service, evaluator and tests

### Upstream files touched (re-check on every sync)

- `packages/common/src/index.ts` — exports the module types
- `packages/common/src/types/api.ts` — adds the module result types to `ApiResults`
- `packages/frontend/src/components/NavBar/MainNavBarContent.tsx` — renders `<PvAddUserButton />`
