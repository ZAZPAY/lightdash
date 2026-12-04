// ZAZPAY fork: the checks every scheduled delivery passes when it is created or
// edited (SchedulerModel). PrestaVale recipients (pvGuard) and, for every
// project, Slack channels only in the project's own workspace (slackWorkspaces).
import type { Knex } from 'knex';
import { PvDeliveryGuard } from './pvGuard/PvDeliveryGuard';
import { hasPvGuardedProjects } from './pvGuard/pvGuard';
import { assertSlackChannelsInProjectWorkspace } from './slackWorkspaces/projectChannels';
import { SlackWorkspaceModel } from './slackWorkspaces/SlackWorkspaceModel';

type Check = Parameters<PvDeliveryGuard['assertCanDeliver']>[0];

const slackChannels = (targets: Check['targets']) =>
    targets.flatMap((target) => ('channel' in target ? [target.channel] : []));

// Whether an edit needs the delivery's project loaded to be checked.
export const deliveryNeedsProjectCheck = (targets: Check['targets']) =>
    hasPvGuardedProjects() || slackChannels(targets).length > 0;

export const assertZazpayDeliveryAllowed = async (
    database: Knex,
    check: Check,
): Promise<void> => {
    await new PvDeliveryGuard(database).assertCanDeliver(check);
    const channels = slackChannels(check.targets);
    if (channels.length > 0) {
        await assertSlackChannelsInProjectWorkspace(
            new SlackWorkspaceModel(database),
            check.projectUuid,
            channels,
        );
    }
};
