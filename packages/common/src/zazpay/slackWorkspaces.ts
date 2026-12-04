// ZAZPAY fork: one Slack workspace per project. The organization's normal Slack installation
// is the primary workspace; secondary workspaces serve the projects mapped to them.

export type ZazpaySlackWorkspace = {
    /** Slack team id; null for the primary workspace (its id is not exposed by upstream). */
    slackTeamId: string | null;
    teamName: string;
    isPrimary: boolean;
    /** Projects whose Slack use goes through this workspace; empty for the primary one. */
    projectUuids: string[];
    createdAt: Date | null;
};

export type ZazpaySlackWorkspaces = {
    workspaces: ZazpaySlackWorkspace[];
};

export type UpdateZazpaySlackWorkspaceProjectsRequest = {
    projectUuids: string[];
};

export type ApiZazpaySlackWorkspacesResponse = {
    status: 'ok';
    results: ZazpaySlackWorkspaces;
};
