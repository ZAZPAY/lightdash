# ZAZPAY fork modules

Code that exists only in the ZAZPAY fork. Each module lives in its own
`zazpay/` folder per package so upstream syncs rarely conflict.

## pvProvisioning — "Añadir usuario" for PrestaVale

Provisioners invite a PrestaVale user and add them to one access group
(`PV Sucursal - <plaza>`, `PV Región - <región>`, `PV Asesores`, `PV Nacional`,
`PV Promotoría`, `PV Dirección de operaciones`, `PV RRHH` or `PV Corporativo`). Each
group carries the PrestaVale project role and the user attribute values of its areas.
The module calls the existing invite and group services with the caller's own
account, so Lightdash's permission checks and audit log apply unchanged. The
button shows to users who can create invite links and manage groups (the
`PV Provisionador` org role, or admins).

- `packages/common/src/zazpay/pvProvisioning.ts` — shared types and group naming rules
- `packages/backend/src/zazpay/pvProvisioning/` — controller (`/api/v1/zazpay/pv-provisioning`) and service
- `packages/frontend/src/zazpay/pvProvisioning/` — nav button, modal and hooks

## pvAccess — PrestaVale's access model

`packages/backend/src/zazpay/pvAccess.ts` holds what the guard and the audit share. Each
area has its own user attribute, so an explore filtered or required on one area never
shows its rows to another area's people:

| Attribute     | Values                          | Data                                                          |
| ------------- | ------------------------------- | ------------------------------------------------------------- |
| `sucursal`    | branch ids, `asesor` or `todas` | plazas: vales, colocación, cobranza, cartera, distributors    |
| `promotoria`  | branch ids or `todas`           | prospection and altas until the distributor is activated      |
| `rrhh`        | `todas`                         | recursos humanos                                              |
| `corporativo` | `si`                            | everything: staging, committee data and content that uses SQL |

`PV_FILTERED_EXPLORES` lists the explores whose dbt `sql_filter` scopes rows by area;
keep it in sync with the analytics-pv models.

## pvGuard — PrestaVale row access enforced on every surface

Turned on per deployment by `ZAZPAY_PV_GUARD_PROJECTS` (comma-separated project
uuids; empty = every guard off and upstream behaviour unchanged). In those projects:

- **Queries:** a user without `corporativo = si` can't run anything that skips the dbt
  `sql_filter`: raw SQL (SQL charts, SQL Runner, composer SQL nodes), merges, explores
  not from dbt (virtual views, external and API sources), custom SQL dimensions, SQL
  table calculations, custom metrics with hand-written SQL, external SQL. Enforced in
  `AsyncQueryService.executePreparedAsyncQuery`, which every warehouse query passes, so
  it holds however the content was created, moved or shared (UI, MCP, agents,
  content as code, deliveries).
- **Scheduled deliveries:** they run as the creator, so recipients must be platform
  users with at least the creator's access; no Slack, webhook, Google Chat or Google
  Sheets targets. A recipient must cover the creator in every area (`pvScopeCovers`).
  Checked in `SchedulerModel` on create, edit and reassign (every path
  ends there) and again before each send in `SchedulerTask` (recipients who lost access
  are skipped).
- **Instructions:** MCP clients get the rules in the server instructions; in-app agents
  (web and Slack) in their special instructions; the full guide is the built-in skill
  `prestavale-acceso`.

Refusals are `ForbiddenError`s starting with "Acceso por área", written so a person
or Claude knows how to rebuild the content. Rules: analytics-pv `docs/lightdash-access.md`.

- `packages/backend/src/zazpay/pvGuard/` — rules, query guard, delivery guard, instructions and tests
- `packages/backend/src/ee/services/ai/skills/builtInSkills/prestavale-acceso/SKILL.md` — the skill (new file in an upstream folder)

Upstream files this module touches (re-check on every sync):

- `packages/backend/src/services/AsyncQueryService/AsyncQueryService.ts` — `assertPvQueryAllowed` at the top of `executePreparedAsyncQuery`; `assertPvExternalSqlAllowed` in `executeAsyncExternalSqlQuery`
- `packages/backend/src/models/SchedulerModel/index.ts` — `pvDeliveryGuard` getter; `assertZazpayDeliveryAllowed` (`zazpay/deliveryRules.ts`: this guard plus the slackWorkspaces channel check) in `createScheduler` and `updateScheduler`; this guard in `updateOwner`
- `packages/backend/src/scheduler/SchedulerTask.ts` — target filtering in `handleScheduledDelivery`
- `packages/backend/src/ee/services/McpService/McpService.ts` — appends `getPvMcpInstructions()` to the server instructions in `buildMcpServer`
- `packages/backend/src/ee/services/ai/agents/agentV2.ts` — adds `getPvAgentInstructions(projectUuid)` to the agent instructions

## pvAccessAudit — who in PrestaVale can see what

`GET /api/v1/zazpay/pv-access-audit/projects/{projectUuid}` (org admins only, API keys
allowed) reports each user's effective scope per area and the content that can show
someone rows outside their access: charts on explores without a row-access rule, charts
whose viewers lack the attribute the explore needs, SQL charts that read no PrestaVale
attribute, custom SQL, and scheduled deliveries whose creator sees more than their
recipients in some area. Loading goes through existing services as the caller;
`evaluatePvAccess.ts` holds the rules as a pure function. Called on a schedule by
Presta-Vale/analytics-pv (`lightdash-access-audit`). No upstream file is touched.

- `packages/backend/src/zazpay/pvAccessAudit/` — controller, loader service, evaluator and tests

## slackWorkspaces — one Slack workspace per project

Upstream allows one Slack installation per organization. The fork keeps that one as the
**primary** workspace (zazpay's) and adds **secondary** workspaces (PrestaVale's) that serve the
projects mapped to them. Nothing changes for an organization without secondaries.

- **Storage:** primary in `slack_auth_tokens` as upstream; secondaries in `zazpay_slack_workspaces`,
  project mapping in `zazpay_slack_workspace_projects` (one workspace per project), and the
  channels/users seen in each secondary in `zazpay_slack_channel_teams`
  (migration `20261204010000_zazpay_slack_workspaces.ts`, additive).
- **Routing:** `slackTeamContext` (AsyncLocalStorage) holds the workspace the current work belongs
  to. `ZazpaySlackClient.start` adds a Bolt middleware that sets it for every incoming event and
  records the channels and users of secondary workspaces. `ZazpaySlackClient.getWebClient` returns
  a `RoutingWebClient` that sends each call with the token of its channel's workspace (else the
  context's, else the primary). `ZazpaySlackAuthenticationModel` falls back to secondaries for
  lookups by team and returns the secondary installation for lookups by organization inside that
  workspace's context. Organization settings (require OAuth, unfurls, AI agents) stay on the
  primary row and apply to every workspace.
- **Identity:** `ZazpayOpenIdIdentityModel` only matches a linked Slack identity inside the
  workspace it was linked from (`openid_identities.team_id`).
- **Channel picker:** the channel cache sync also lists each secondary's channels and users,
  prefixed `[<workspace name>]`.
- **Deliveries:** routing follows the chosen channel. `projectChannels.ts`
  (`assertSlackChannelsInProjectWorkspace`) checks that a project's deliveries only target its own
  workspace; call it from delivery validation.
- **Admin API** (org admins, hidden from the spec), `/api/v1/zazpay/slack-workspaces`:
    - `GET /` lists the primary and secondary workspaces with their projects;
    - `GET /install` (open in the browser) starts Slack's install page; the workspace chosen there
      is added as a secondary instead of replacing the primary;
    - `PUT /{slackTeamId}/projects` with `{ "projectUuids": [...] }` sets the mapped projects;
    - `DELETE /{slackTeamId}` disconnects a secondary.
- **Known limits:** removing the primary installation (Settings → Slack → uninstall) disables
  Slack for the secondaries too, since organization settings live on it. Images in Slack
  deliveries to a secondary workspace are uploaded through the primary one, so Slack shows the
  "image unavailable" notice instead (the message still arrives).
- **Slack app:** the same app must be installable in other workspaces (Slack app settings →
  Manage Distribution → activate public distribution; it doesn't need to be listed in the
  Slack Marketplace).

### Upstream files touched (re-check on every sync)

- `packages/common/src/index.ts` — exports the module types
- `packages/common/src/types/api.ts` — adds the module result types to `ApiResults`
- `packages/frontend/src/components/NavBar/MainNavBarContent.tsx` — renders `<PvAddUserButton />`
- `packages/backend/src/ee/index.ts` — builds `ZazpaySlackAuthenticationModel`, `ZazpayOpenIdIdentityModel` and `ZazpaySlackClient` instead of the commercial Slack model, the default OpenID model and `CommercialSlackClient` (slackWorkspaces). If upstream changes those classes' method signatures, typecheck fails in `zazpay/slackWorkspaces/`; if upstream adds a new place that reads the Slack installation by organization, check it still goes through `getWebClient` or the model.
- `packages/backend/src/database/migrations/20261204010000_zazpay_slack_workspaces.ts` — the fork's tables (slackWorkspaces)
