import {
    assertRegisteredAccount,
    type ApiErrorPayload,
    type ApiPvProvisioningOptionsResponse,
    type ApiPvProvisionUserResponse,
    type PvProvisionUserRequest,
} from '@lightdash/common';
import {
    Body,
    Get,
    Hidden,
    Middlewares,
    OperationId,
    Post,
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
import { PvProvisioningService } from './PvProvisioningService';

@Route('/api/v1/zazpay/pv-provisioning')
@Response<ApiErrorPayload>('default', 'Error')
@Tags('ZAZPAY PrestaVale provisioning')
@Hidden()
export class PvProvisioningController extends BaseController {
    private getPvProvisioningService(): PvProvisioningService {
        return new PvProvisioningService({
            organizationService: this.services.getOrganizationService(),
            userService: this.services.getUserService(),
            groupsService: this.services.getGroupService(),
        });
    }

    /**
     * Lists the PrestaVale access groups a provisioner can assign
     * @summary List PV access options
     */
    @Middlewares([isAuthenticated])
    @Get('/options')
    @OperationId('getPvProvisioningOptions')
    async getOptions(
        @Request() req: express.Request,
    ): Promise<ApiPvProvisioningOptionsResponse> {
        assertRegisteredAccount(req.account);
        return {
            status: 'ok',
            results: await this.getPvProvisioningService().getOptions(
                toSessionUser(req.account),
            ),
        };
    }

    /**
     * Invites a PrestaVale user as an organization member, if needed, and adds them to an access group
     * @summary Provision PV user
     */
    @Middlewares([isAuthenticated, unauthorisedInDemo])
    @SuccessResponse('201', 'Created')
    @Post('/users')
    @OperationId('provisionPvUser')
    async provisionUser(
        @Request() req: express.Request,
        @Body() body: PvProvisionUserRequest,
    ): Promise<ApiPvProvisionUserResponse> {
        assertRegisteredAccount(req.account);
        const results = await this.getPvProvisioningService().provisionUser(
            toSessionUser(req.account),
            body,
        );
        this.setStatus(201);
        return { status: 'ok', results };
    }
}
