import {
    assertRegisteredAccount,
    type ApiErrorPayload,
    type ApiSuccessEmpty,
    type ApiZazpaySlackWorkspacesResponse,
    type UpdateZazpaySlackWorkspaceProjectsRequest,
} from '@lightdash/common';
import { ExpressReceiver } from '@slack/bolt';
import {
    Body,
    Delete,
    Get,
    Hidden,
    Middlewares,
    OperationId,
    Path,
    Put,
    Request,
    Response,
    Route,
    SuccessResponse,
    Tags,
} from '@tsoa/runtime';
import express from 'express';
import { toSessionUser } from '../../auth/account';
import {
    isAuthenticated,
    unauthorisedInDemo,
} from '../../controllers/authentication';
import { BaseController } from '../../controllers/baseController';
import { getSlackWorkspaceModel } from './slackWorkspaceRegistry';
import { SlackWorkspacesService } from './SlackWorkspacesService';

@Route('/api/v1/zazpay/slack-workspaces')
@Response<ApiErrorPayload>('default', 'Error')
@Tags('ZAZPAY Slack workspaces')
@Hidden()
export class SlackWorkspacesController extends BaseController {
    private getSlackWorkspacesService(): SlackWorkspacesService {
        return new SlackWorkspacesService({
            slackIntegrationService: this.services.getSlackIntegrationService(),
            workspaces: getSlackWorkspaceModel(),
        });
    }

    /**
     * Lists the organization's Slack workspaces and the projects mapped to each
     * @summary List Slack workspaces
     */
    @Middlewares([isAuthenticated])
    @Get('/')
    @OperationId('listZazpaySlackWorkspaces')
    async list(
        @Request() req: express.Request,
    ): Promise<ApiZazpaySlackWorkspacesResponse> {
        assertRegisteredAccount(req.account);
        return {
            status: 'ok',
            results: await this.getSlackWorkspacesService().list(
                toSessionUser(req.account),
            ),
        };
    }

    /**
     * Opens Slack's install page; the workspace chosen there is added as a secondary workspace
     * @summary Install a secondary Slack workspace
     */
    @Middlewares([isAuthenticated, unauthorisedInDemo])
    @Get('/install')
    @OperationId('installZazpaySlackWorkspace')
    async install(@Request() req: express.Request): Promise<void> {
        assertRegisteredAccount(req.account);
        const { slackOptions, metadata } =
            await this.getSlackWorkspacesService().getSecondaryInstallOptions(
                toSessionUser(req.account),
            );
        const slackReceiver = new ExpressReceiver(slackOptions);
        await slackReceiver.installer?.handleInstallPath(
            req,
            req.res!,
            {},
            {
                redirectUri: slackOptions.redirectUri,
                scopes: slackOptions.scopes,
                userScopes: slackOptions.installerOptions.userScopes,
                metadata: JSON.stringify(metadata),
            },
        );
    }

    /**
     * Sets the projects whose Slack use goes through a secondary workspace
     * @summary Map projects to a Slack workspace
     */
    @Middlewares([isAuthenticated, unauthorisedInDemo])
    @Put('/{slackTeamId}/projects')
    @OperationId('setZazpaySlackWorkspaceProjects')
    async setProjects(
        @Request() req: express.Request,
        @Path() slackTeamId: string,
        @Body() body: UpdateZazpaySlackWorkspaceProjectsRequest,
    ): Promise<ApiZazpaySlackWorkspacesResponse> {
        assertRegisteredAccount(req.account);
        return {
            status: 'ok',
            results: await this.getSlackWorkspacesService().setProjects(
                toSessionUser(req.account),
                slackTeamId,
                body.projectUuids,
            ),
        };
    }

    /**
     * Disconnects a secondary Slack workspace (the Slack app stays installed there)
     * @summary Remove a secondary Slack workspace
     */
    @Middlewares([isAuthenticated, unauthorisedInDemo])
    @SuccessResponse('200', 'Success')
    @Delete('/{slackTeamId}')
    @OperationId('removeZazpaySlackWorkspace')
    async remove(
        @Request() req: express.Request,
        @Path() slackTeamId: string,
    ): Promise<ApiSuccessEmpty> {
        assertRegisteredAccount(req.account);
        await this.getSlackWorkspacesService().remove(
            toSessionUser(req.account),
            slackTeamId,
        );
        return { status: 'ok', results: undefined };
    }
}
