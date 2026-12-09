// ZAZPAY fork module: the PrestaVale access rules every AI surface receives.
// MCP clients get them in the server instructions (McpService.buildMcpServer);
// in-app agents (web and Slack) in their special instructions (agentV2). The
// full guide is the built-in skill `prestavale-acceso`.
import { PV_FILTERED_EXPLORES, PvArea } from '../pvAccess';
import { getPvGuardedProjectUuids, isPvGuardedProject } from './pvGuard';

const rules = (
    projectRef: string,
) => `PrestaVale row access (${projectRef}): every person sees only their own area's data, set by one user attribute per area. \`sucursal\` (plazas: vales, colocación, cobranza, cartera, distributors) and \`promotoria\` (prospects and altas until activation) hold a branch id per branch, a region's branch ids or \`todas\`; \`sucursal: asesor\` = the distributors they coordinate today, matched by their email. \`rrhh: todas\` = recursos humanos. \`corporativo: si\` = everything, including staging and committee data. The server enforces it; build content so it works for everyone who will see it:
- Plazas content (branches, regions, asesores, nacional): only the explores ${PV_FILTERED_EXPLORES[
    PvArea.SUCURSAL
].join(', ')}. Promotoría content: only ${PV_FILTERED_EXPLORES[
    PvArea.PROMOTORIA
].join(
    ', ',
)}. Use ordinary dimensions, metrics and formula table calculations. Never SQL charts, SQL Runner, composer SQL nodes, merges, virtual views, custom SQL dimensions, SQL table calculations or custom metrics with hand-written SQL: they skip the row filter, so the server refuses to run them for anyone without \`corporativo\`. Staging explores (stg_*) and the *_todas explores are \`corporativo\` only.
- Dashboard filters are not access control. Never add a branch filter "for security"; the model filters each viewer's rows.
- Content that needs SQL is for corporativo only: save it in a space restricted to corporativo. Recursos humanos content goes in the space shared with PV RRHH.
- Scheduled deliveries run with the creator's access: only email recipients who are users with at least the creator's access in every area (a corporativo creator: only other corporativo users). No Slack, webhooks or Google Sheets. To reach anyone else, share the dashboard instead; each person sees it with their own access.
- Never copy PrestaVale data out of the platform (files, artifacts, messages) for people without \`corporativo\`.
- When the server refuses something with "Acceso por área", explain it to the user in their language and rebuild the content the way the message says; do not retry the same request.
- Before creating or editing PrestaVale content or deliveries, read the skill \`prestavale-acceso\`.`;

export const getPvMcpInstructions = (): string | null => {
    const projects = [...getPvGuardedProjectUuids()];
    if (projects.length === 0) return null;
    return rules(`project PrestaVale, uuid ${projects.join(', ')}`);
};

export const getPvAgentInstructions = (projectUuid: string): string | null =>
    isPvGuardedProject(projectUuid)
        ? `${rules(
              'this project',
          )}\n- Results you show are already limited to the asking user's access. Say so when it matters ("en tus sucursales"), and never present them as company-wide unless the user has \`todas\` in that area.`
        : null;
