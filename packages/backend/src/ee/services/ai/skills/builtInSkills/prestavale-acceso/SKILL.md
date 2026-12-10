---
name: prestavale-acceso
description: PrestaVale row access by area. Read before creating or editing any chart, dashboard, document, data app or scheduled delivery in the PrestaVale project, or when a request is refused with "Acceso por área".
availability: [agent, mcp]
---

<!-- ZAZPAY fork skill (packages/backend/src/zazpay/pvGuard). Source of the rules: analytics-pv docs/lightdash-access.md. -->

# PrestaVale: access by area (acceso por área)

Every PrestaVale user sees only their own area's rows. One user attribute per area decides it:

| Attribute     | Values                                                             | Data                                                                  |
| ------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------- |
| `sucursal`    | a branch id per branch, a region's branch ids, `asesor` or `todas` | plazas: vales, colocación, cobranza, cartera, distributors            |
| `promotoria`  | a branch id per branch, a region's branch ids or `todas`           | promotoría: prospection and altas until the distributor is activated  |
| `rrhh`        | `todas`                                                            | recursos humanos                                                      |
| `corporativo` | `si`                                                               | everything, including staging (`stg_*`), `*_todas` and committee data |

`sucursal: asesor` means the distributors the asesor coordinates today, matched by their login email.

| Who (group)                   | `sucursal`              | `promotoria` | `rrhh`  | `corporativo` |
| ----------------------------- | ----------------------- | ------------ | ------- | ------------- |
| `PV Corporativo`, admins      | `todas`                 | `todas`      | `todas` | `si`          |
| `PV Dirección de operaciones` | `todas`                 | `todas`      | `todas` | `si`          |
| `PV Nacional`                 | `todas`                 | `todas`      |         |               |
| `PV Promotoría`               |                         | `todas`      |         |               |
| `PV Región - <región>`        | the region's branch ids | the same ids |         |               |
| `PV Sucursal - <plaza>`       | that branch's id        | the same id  |         |               |
| `PV Asesores`                 | `asesor`                |              |         |               |
| `PV RRHH`                     |                         |              | `todas` |               |

The dbt models apply it as a row filter, so the same chart shows each viewer their own rows. A user without the attribute an explore filters on gets Forbidden on it. The server refuses anything that would skip that filter for a user without `corporativo`, and checks every scheduled delivery.

## Explores to build on

Plazas (filtered on `sucursal`):

| Explore                                | Rows                                                                                                                   |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `int_spine__vales`                     | one per vale, with its distributor's branch and coordinator                                                            |
| `int_spine__prestamos_personales`      | one per personal loan                                                                                                  |
| `int_colocacion__creditos`             | one per placed loan (colocación); metrics for today, month to date and comparisons                                     |
| `int_distribuidoras__distribuidoras`   | one per distributor: prospects, stage, altas (ingreso de cuentas), conversion                                          |
| `int_cobranza__cuotas`                 | one per installment: preventiva, cierre and mora 1 by `corte` (ACTUAL / ANTERIOR)                                      |
| `int_cobranza__estados_de_cuenta`      | one per distributor statement                                                                                          |
| `int_cobranza__total_cartera`          | one per distributor statement in the portfolio: what she pays per corte, the corte's dates, payment and arrears        |
| `int_cartera__distribuidoras`          | one per distributor with a balance: arrears state, capital, portfolio quality                                          |
| `int_cartera__distribuidoras_quincena` | the same per quincena                                                                                                  |
| `int_cartera__disponible`              | one per active distributor: vales de dinero credit line, what she owes, what she has left to place, blocks             |
| `int_metas__metas`                     | goals per quincena for plazas (who, indicator, levels, bonuses)                                                        |
| `int_metas__avance`                    | those goals with the actual result, level reached and bonus                                                            |
| `int_metas__ritmo_colocacion`          | colocación of the quincena per branch and asesor against what the goal needs placed by now, and the day's goal for Mid |

Promotoría (filtered on `promotoria`):

| Explore                                         | Rows                                                      |
| ----------------------------------------------- | --------------------------------------------------------- |
| `int_distribuidoras__distribuidoras_promotoria` | one per prospect or distributor: stage, altas, conversion |
| `int_metas__metas_promotoria`                   | promotoría goals per quincena                             |
| `int_metas__avance_promotoria`                  | those goals with the actual result and bonus              |

Goals rows cover several branches: a viewer sees a goal when all its branches are theirs (a plaza its plaza and its asesores, a region also its zone, `todas` everything; an asesor their own goals). Each person sees only the goals that apply to their area.

Staging explores (`stg_*`) and `int_metas__metas_todas` / `int_metas__avance_todas` are `corporativo` only.

## Building content

1. Build on the explores of the area that will see it, with ordinary dimensions, metrics, filters and **formula** table calculations. In a dashboard mixing plazas and promotoría explores, people without one of those areas get an error on its tiles.
2. Do not use: SQL charts, the SQL Runner, composer charts with SQL nodes, merges, virtual views, custom SQL dimensions, SQL table calculations, custom metrics with hand-written SQL, or external sources. They skip the row filter; the server refuses to run them for anyone without `corporativo` ("Acceso por área: esta consulta …").
3. Do not add a branch filter for security. The model already filters each viewer's rows; a dashboard filter is only for navigation.
4. One dashboard serves every level: corporativo and nacional see all branches, a region its branches, a branch its own. Build it once.
5. Content that needs SQL is for corporativo only: save it in a space restricted to `PV Corporativo`. Recursos humanos content goes in the space shared with `PV RRHH`.

## Scheduled deliveries

A delivery runs with its creator's access, not the recipient's. So in PrestaVale:

- Only email recipients who are users of the platform, with at least the creator's access in every area. A corporativo creator can only send to other corporativo users.
- No Slack channels, webhooks, Google Chat or Google Sheets.
- To reach anyone else, share the dashboard or chart: each person opens it with their own access.

The server refuses a delivery that breaks this when it is created, edited or reassigned, and skips any recipient who lost access before each send.

## Outside the platform

Do not copy PrestaVale data into files, artifacts or messages for people without `corporativo`. The access rules only protect what stays inside.

## When the server refuses

Messages start with "Acceso por área". Explain to the user, in their language, what was refused and why, then rebuild it as the message says (other explore, no SQL, a corporativo-only space, or sharing instead of a delivery). Do not retry the same request.
