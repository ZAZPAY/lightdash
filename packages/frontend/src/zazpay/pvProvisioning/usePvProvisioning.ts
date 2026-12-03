import {
    type ApiError,
    type PvProvisioningOptions,
    type PvProvisionUserRequest,
    type PvProvisionUserResult,
} from '@lightdash/common';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import useToaster from '../../hooks/toaster/useToaster';
import useApp from '../../providers/App/useApp';
import { useLightdashApi } from '../../providers/LightdashApi/useLightdashApi';

const BASE_URL = '/zazpay/pv-provisioning';

export const useCanProvisionPvUsers = (): boolean => {
    const { user } = useApp();
    const ability = user.data?.ability;
    return (
        (ability?.can('create', 'InviteLink') ?? false) &&
        (ability?.can('manage', 'Group') ?? false)
    );
};

export const usePvProvisioningOptions = (enabled: boolean) => {
    const lightdashApi = useLightdashApi();
    return useQuery<PvProvisioningOptions, ApiError>({
        queryKey: ['zazpay_pv_provisioning_options'],
        queryFn: () =>
            lightdashApi<PvProvisioningOptions>({
                url: `${BASE_URL}/options`,
                method: 'GET',
                body: undefined,
            }),
        enabled,
    });
};

export const useProvisionPvUser = () => {
    const lightdashApi = useLightdashApi();
    const queryClient = useQueryClient();
    const { showToastApiError } = useToaster();
    return useMutation<PvProvisionUserResult, ApiError, PvProvisionUserRequest>(
        {
            mutationFn: (request) =>
                lightdashApi<PvProvisionUserResult>({
                    url: `${BASE_URL}/users`,
                    method: 'POST',
                    body: JSON.stringify(request),
                }),
            onSuccess: async () => {
                await queryClient.invalidateQueries(['organization_users']);
                await queryClient.invalidateQueries(['organization_groups']);
            },
            onError: ({ error }) => {
                showToastApiError({
                    title: 'No se pudo dar de alta al usuario',
                    apiError: error,
                });
            },
        },
    );
};
