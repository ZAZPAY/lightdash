// ZAZPAY fork module: the PrestaVale access rules every AI surface receives.
// MCP clients get them in the server instructions (McpService.buildMcpServer);
// in-app agents (web and Slack) in their special instructions (agentV2). The
// full guide is the built-in skill `prestavale-acceso`.
import {
    getPvGuardedProjectUuids,
    isPvGuardedProject,
    PV_BRANCH_FILTERED_EXPLORES,
} from './pvGuard';

const rules = (
    projectRef: string,
) => `PrestaVale row access (${projectRef}): every person sees only the rows of their own branches, set by the user attribute \`sucursal\` (a branch id per branch, a region's branch ids, \`asesor\` = the distributors they coordinate today matched by their email, \`todas\` = corporativo, everything). The server enforces it; build content so it works for everyone:
- Content for branches, regions or asesores: only the branch-filtered explores (${PV_BRANCH_FILTERED_EXPLORES.join(
    ', ',
)}) with ordinary dimensions, metrics and formula table calculations. Never SQL charts, SQL Runner, composer SQL nodes, merges, virtual views, custom SQL dimensions, SQL table calculations or custom metrics with hand-written SQL: they skip the branch filter, so the server refuses to run them for anyone without \`todas\`. Staging explores (stg_*) are \`todas\` only.
- Dashboard filters are not access control. Never add a branch filter "for security"; the model filters each viewer's rows.
- Content that needs SQL is for corporativo only: save it in a space restricted to the group PV Corporativo.
- Scheduled deliveries run with the creator's access: only email recipients who are users with at least the creator's access (a corporativo creator: only other \`todas\` users). No Slack, webhooks or Google Sheets. To reach branches, regions or asesores, share the dashboard instead; each person sees it with their own access.
- Never copy PrestaVale data out of the platform (files, artifacts, messages) for people without \`todas\`.
- When the server refuses something with "Acceso por sucursal", explain it to the user in their language and rebuild the content the way the message says; do not retry the same request.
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
          )}\n- Results you show are already limited to the asking user's branches. Say so when it matters ("en tus sucursales"), and never present them as company-wide unless the user has access to every branch.`
        : null;
