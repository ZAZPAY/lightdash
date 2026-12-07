---
name: prestavale-acceso
description: PrestaVale branch row access. Read before creating or editing any chart, dashboard, document, data app or scheduled delivery in the PrestaVale project, or when a request is refused with "Acceso por sucursal".
availability: [agent, mcp]
---

<!-- ZAZPAY fork skill (packages/backend/src/zazpay/pvGuard). Source of the rules: analytics-pv docs/lightdash-access.md. -->

# PrestaVale: access by branch (acceso por sucursal)

Every PrestaVale user sees only the rows of their branches. The user attribute `sucursal` decides it:

| Who                                             | `sucursal`              | Sees                                                                 |
| ----------------------------------------------- | ----------------------- | -------------------------------------------------------------------- |
| A branch (group `PV Sucursal - <plaza>`)        | that branch's id        | their branch                                                         |
| A region (group `PV Región - <región>`)         | the region's branch ids | the region's branches                                                |
| An asesor (group `PV Asesores`)                 | `asesor`                | the distributors they coordinate today, matched by their login email |
| Corporativo (group `PV Corporativo`) and admins | `todas`                 | everything                                                           |

The dbt models apply it as a row filter, so the same chart shows each viewer their own rows. The server refuses anything that would skip that filter for a user without `todas`, and checks every scheduled delivery.

## Explores to build on

| Explore                              | Rows                                                                               |
| ------------------------------------ | ---------------------------------------------------------------------------------- |
| `int_spine__vales`                   | one per vale, with its distributor's branch and coordinator                        |
| `int_spine__prestamos_personales`    | one per personal loan                                                              |
| `int_colocacion__creditos`           | one per placed loan (colocación); metrics for today, month to date and comparisons |
| `int_distribuidoras__distribuidoras` | one per distributor: prospects, stage, altas (ingreso de cuentas), conversion      |
| `int_cobranza__cuotas`               | one per installment: preventiva, cierre and mora 1 by `corte` (ACTUAL / ANTERIOR)  |
| `int_cartera__distribuidoras`        | one per distributor with a balance: arrears state, capital, portfolio quality      |
| `int_metas__metas`                   | corporate's goals per quincena (who, indicator, levels, bonuses)                   |
| `int_metas__avance`                  | the goals with the actual result, level reached and bonus                          |

Goals rows cover several branches: a viewer sees a goal when all its branches are theirs (a plaza its plaza and its asesores, a region also its zone, `todas` everything; an asesor their own goals).

Staging explores (`stg_*`) hold every branch's rows and are `todas` only: a branch user gets Forbidden on them.

## Building content for branches, regions or asesores

1. Use only the explores above, with ordinary dimensions, metrics, filters and **formula** table calculations.
2. Do not use: SQL charts, the SQL Runner, composer charts with SQL nodes, merges, virtual views, custom SQL dimensions, SQL table calculations, custom metrics with hand-written SQL, or external sources. They skip the branch filter; the server refuses to run them for anyone without `todas` ("Acceso por sucursal: esta consulta …").
3. Do not add a branch filter for security. The model already filters each viewer's rows; a dashboard filter is only for navigation.
4. One dashboard serves every audience: corporativo sees all branches, a branch its own. Build it once.
5. Content that needs SQL is for corporativo only. Save it in a space restricted to the group `PV Corporativo`.

## Scheduled deliveries

A delivery runs with its creator's access, not the recipient's. So in PrestaVale:

- Only email recipients who are users of the platform, with at least the creator's access. A corporativo creator (`todas`) can only send to other `todas` users.
- No Slack channels, webhooks, Google Chat or Google Sheets.
- To reach branches, regions or asesores, share the dashboard or chart: each person opens it with their own access.

The server refuses a delivery that breaks this when it is created, edited or reassigned, and skips any recipient who lost access before each send.

## Outside the platform

Do not copy PrestaVale data into files, artifacts or messages for people without `todas`. The access rules only protect what stays inside.

## When the server refuses

Messages start with "Acceso por sucursal". Explain to the user, in their language, what was refused and why, then rebuild it as the message says (other explore, no SQL, a corporativo-only space, or sharing instead of a delivery). Do not retry the same request.
