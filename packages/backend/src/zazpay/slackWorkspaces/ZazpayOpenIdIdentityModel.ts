import {
    OpenIdIdentityIssuerType,
    type OpenIdIdentity,
} from '@lightdash/common';
import { OpenIdIdentityModel } from '../../models/OpenIdIdentitiesModel';
import { getSlackTeamFromContext } from './slackTeamContext';

// A linked Slack identity only counts in the workspace it was linked from, so a Slack user
// id from one workspace never resolves to a Lightdash user linked from another. Applies while
// handling a Slack event (slackTeamContext); identities linked before team ids were stored
// (team_id null) keep matching. Wired in ee/index.ts.
export class ZazpayOpenIdIdentityModel extends OpenIdIdentityModel {
    async findIdentityByOpenId(
        issuerType: OpenIdIdentityIssuerType,
        subject: string,
    ): Promise<OpenIdIdentity | null> {
        const identity = await super.findIdentityByOpenId(issuerType, subject);
        const teamId = getSlackTeamFromContext();
        if (
            identity &&
            issuerType === OpenIdIdentityIssuerType.SLACK &&
            teamId &&
            identity.teamId &&
            identity.teamId !== teamId
        ) {
            return null;
        }
        return identity;
    }
}
