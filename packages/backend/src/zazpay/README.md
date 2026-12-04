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

## pvGuard — PrestaVale branch access enforced on every surface

Turned on per deployment by `ZAZPAY_PV_GUARD_PROJECTS` (comma-separated project
uuids; empty = every guard off and upstream behaviour unchanged). In those projects:

- **Queries:** a user without `sucursal = todas` can't run anything that skips the dbt
  `sql_filter`: raw SQL (SQL charts, SQL Runner, composer SQL nodes), merges, explores
  not from dbt (virtual views, external and API sources), custom SQL dimensions, SQL
  table calculations, custom metrics with hand-written SQL, external SQL. Enforced in
  `AsyncQueryService.executePreparedAsyncQuery`, which every warehouse query passes, so
  it holds however the content was created, moved or shared (UI, MCP, agents,
  content as code, deliveries).
- **Scheduled deliveries:** they run as the creator, so recipients must be platform
  users with at least the creator's access; no Slack, webhook, Google Chat or Google
  Sheets targets. Checked in `SchedulerModel` on create, edit and reassign (every path
  ends there) and again before each send in `SchedulerTask` (recipients who lost access
  are skipped).
- **Instructions:** MCP clients get the rules in the server instructions; in-app agents
  (web and Slack) in their special instructions; the full guide is the built-in skill
  `prestavale-acceso`.

Refusals are `ForbiddenError`s starting with "Acceso por sucursal", written so a person
or Claude knows how to rebuild the content. Rules: analytics-pv `docs/lightdash-access.md`.

- `packages/backend/src/zazpay/pvGuard/` — rules, query guard, delivery guard, instructions and tests
- `packages/backend/src/ee/services/ai/skills/builtInSkills/prestavale-acceso/SKILL.md` — the skill (new file in an upstream folder)

Upstream files this module touches (re-check on every sync):

- `packages/backend/src/services/AsyncQueryService/AsyncQueryService.ts` — `assertPvQueryAllowed` at the top of `executePreparedAsyncQuery`; `assertPvExternalSqlAllowed` in `executeAsyncExternalSqlQuery`
- `packages/backend/src/models/SchedulerModel/index.ts` — `pvDeliveryGuard` getter; checks in `createScheduler`, `updateScheduler`, `updateOwner`
- `packages/backend/src/scheduler/SchedulerTask.ts` — target filtering in `handleScheduledDelivery`
- `packages/backend/src/ee/services/McpService/McpService.ts` — appends `getPvMcpInstructions()` to the server instructions in `buildMcpServer`
- `packages/backend/src/ee/services/ai/agents/agentV2.ts` — adds `getPvAgentInstructions(projectUuid)` to the agent instructions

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
