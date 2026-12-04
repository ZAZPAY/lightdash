import { MissingConfigError } from '@lightdash/common';
import type { SlackWorkspaceModel } from './SlackWorkspaceModel';

// Controllers only reach services; the workspace store is owned by the Slack
// authentication model, which registers it here when the model repository builds it.
let registered: SlackWorkspaceModel | null = null;

export const registerSlackWorkspaceModel = (model: SlackWorkspaceModel) => {
    registered = model;
};

export const getSlackWorkspaceModel = (): SlackWorkspaceModel => {
    if (!registered) {
        throw new MissingConfigError('Slack workspaces are not available');
    }
    return registered;
};
