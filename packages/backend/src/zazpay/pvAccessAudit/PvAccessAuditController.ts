import {
    assertRegisteredAccount,
    type ApiErrorPayload,
} from '@lightdash/common';
import {
    Get,
    Hidden,
    Middlewares,
    OperationId,
    Path,
    Request,
    Response,
    Route,
    Tags,
} from '@tsoa/runtime';
import express from 'express';
import { toSessionUser } from '../../auth/account';
import {
    allowApiKeyAuthentication,
    isAuthenticated,
} from '../../controllers/authentication';
import { BaseController } from '../../controllers/baseController';
import {
    PvAccessAuditService,
    type PvAccessAuditResponse,
} from './PvAccessAuditService';

type ApiPvAccessAuditResponse = {
    status: 'ok';
    results: PvAccessAuditResponse;
};

@Route('/api/v1/zazpay/pv-access-audit')
@Response<ApiErrorPayload>('default', 'Error')
@Tags('ZAZPAY PrestaVale access audit')
@Hidden()
export class PvAccessAuditController extends BaseController {
    /**
     * Reports what each PrestaVale user can see and which content can show rows outside their branches
     * @summary Run PV access audit
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @Get('/projects/{projectUuid}')
    @OperationId('runPvAccessAudit')
    async runAudit(
        @Path() projectUuid: string,
        @Request() req: express.Request,
    ): Promise<ApiPvAccessAuditResponse> {
        assertRegisteredAccount(req.account);
        const service = new PvAccessAuditService({
            organizationService: this.services.getOrganizationService(),
            userAttributesService: this.services.getUserAttributesService(),
            projectService: this.services.getProjectService(),
            spaceService: this.services.getSpaceService(),
            dashboardService: this.services.getDashboardService(),
            savedChartService: this.services.getSavedChartService(),
            savedSqlService: this.services.getSavedSqlService(),
            schedulerService: this.services.getSchedulerService(),
        });
        return {
            status: 'ok',
            results: await service.run(
                req.account,
                toSessionUser(req.account),
                projectUuid,
            ),
        };
    }
}
