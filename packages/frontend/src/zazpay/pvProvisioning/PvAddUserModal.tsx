import {
    getPvEmailDomainError,
    isPvSingleGroupAccessType,
    PV_SINGLE_GROUPS,
    PvAccessType,
    type PvProvisionUserResult,
} from '@lightdash/common';
import {
    Alert,
    Button,
    CopyButton,
    Group,
    Loader,
    Select,
    Stack,
    Text,
    TextInput,
} from '@mantine/core';
import { IconCheck, IconUserPlus } from '@tabler/icons-react';
import { useMemo, useState, type FC } from 'react';
import MantineModal from '../../components/common/MantineModal';
import useApp from '../../providers/App/useApp';
import {
    useProvisionPvUser,
    usePvProvisioningOptions,
} from './usePvProvisioning';

type Props = {
    opened: boolean;
    onClose: () => void;
};

const getAccessTypeLabel = (type: PvAccessType) => {
    if (isPvSingleGroupAccessType(type)) return PV_SINGLE_GROUPS[type].label;
    return type === PvAccessType.REGION ? 'Región' : 'Sucursal';
};

const ACCESS_TYPE_DESCRIPTIONS: Record<PvAccessType, string> = {
    [PvAccessType.SUCURSAL]:
        'Ve las plazas y la promotoría de su sucursal, sin recursos humanos.',
    [PvAccessType.REGION]:
        'Ve las plazas y la promotoría de las sucursales de su región, sin recursos humanos.',
    [PvAccessType.ASESOR]:
        'Ve solo los créditos de las distribuidoras que tiene asignadas hoy. Debe entrar con el mismo correo que tiene en el sistema.',
    [PvAccessType.NACIONAL]:
        'Ve las plazas y la promotoría de todas las sucursales, sin recursos humanos.',
    [PvAccessType.PROMOTORIA]:
        'Ve solo la promotoría de todas las sucursales: prospección y altas hasta que la distribuidora se activa.',
    [PvAccessType.DIRECCION_OPERACIONES]:
        'Ve todas las áreas, incluido recursos humanos, sin usar SQL.',
    [PvAccessType.RRHH]: 'Ve solo la información de recursos humanos.',
    [PvAccessType.CORPORATIVO]:
        'Ve todas las áreas y puede crear contenido, también con SQL.',
};

export const PvAddUserModal: FC<Props> = ({ opened, onClose }) => {
    const { health } = useApp();
    const { data: options, isInitialLoading } =
        usePvProvisioningOptions(opened);
    const provision = useProvisionPvUser();

    const [email, setEmail] = useState('');
    const [selectedType, setSelectedType] = useState<PvAccessType | null>(null);
    const [groupUuid, setGroupUuid] = useState<string | null>(null);
    const [result, setResult] = useState<PvProvisionUserResult | null>(null);

    const accessOptions = useMemo(
        () => options?.accessOptions ?? [],
        [options],
    );
    const accessTypes = useMemo(
        () =>
            Object.values(PvAccessType).filter((type) =>
                accessOptions.some((o) => o.type === type),
            ),
        [accessOptions],
    );
    const accessType =
        selectedType && accessTypes.includes(selectedType)
            ? selectedType
            : (accessTypes[0] ?? null);
    const choices = useMemo(
        () =>
            accessOptions
                .filter((o) => o.type === accessType)
                .map((o) => ({ value: o.groupUuid, label: o.label })),
        [accessOptions, accessType],
    );

    const targetGroupUuid =
        accessType && isPvSingleGroupAccessType(accessType)
            ? (choices[0]?.value ?? null)
            : groupUuid;
    const emailError = email.trim()
        ? getPvEmailDomainError(email.trim())
        : null;
    const canSubmit =
        !!email.trim() && emailError === null && targetGroupUuid !== null;

    const reset = () => {
        setEmail('');
        setGroupUuid(null);
        setResult(null);
        provision.reset();
    };

    const handleClose = () => {
        reset();
        onClose();
    };

    const handleSubmit = () => {
        if (!canSubmit || targetGroupUuid === null) return;
        provision.mutate(
            { email: email.trim(), accessGroupUuid: targetGroupUuid },
            { onSuccess: setResult },
        );
    };

    const siteUrl = health.data?.siteUrl ?? window.location.origin;

    return (
        <MantineModal
            opened={opened}
            onClose={handleClose}
            title="Añadir usuario de PrestaVale"
            icon={IconUserPlus}
            size="md"
            onConfirm={result ? reset : handleSubmit}
            confirmLabel={result ? 'Añadir otro' : 'Dar de alta'}
            confirmDisabled={!result && !canSubmit}
            confirmLoading={provision.isLoading}
            cancelLabel={result ? 'Cerrar' : 'Cancelar'}
        >
            {isInitialLoading ? (
                <Group justify="center">
                    <Loader size="sm" />
                </Group>
            ) : result ? (
                <Stack gap="sm">
                    <Alert color="green" icon={<IconCheck size={16} />}>
                        <Text fz="sm">
                            <b>{result.email}</b> ya tiene acceso de{' '}
                            <b>
                                {getAccessTypeLabel(result.access.type)}
                                {isPvSingleGroupAccessType(result.access.type)
                                    ? ''
                                    : ` · ${result.access.label}`}
                            </b>
                            .
                        </Text>
                    </Alert>
                    <Text fz="sm">
                        Puede entrar con su cuenta de Google en <b>{siteUrl}</b>
                        .
                    </Text>
                    {result.inviteUrl && (
                        <Group gap="xs" wrap="nowrap">
                            <TextInput
                                readOnly
                                value={result.inviteUrl}
                                label="Liga de invitación"
                                flex={1}
                            />
                            <CopyButton value={result.inviteUrl}>
                                {({ copied, copy }) => (
                                    <Button
                                        mt={24}
                                        variant="default"
                                        onClick={copy}
                                    >
                                        {copied ? 'Copiada' : 'Copiar'}
                                    </Button>
                                )}
                            </CopyButton>
                        </Group>
                    )}
                </Stack>
            ) : (
                <Stack gap="md">
                    <TextInput
                        label="Correo"
                        placeholder={`nombre@${options?.allowedEmailDomains[0] ?? 'prestavale.mx'}`}
                        value={email}
                        onChange={(e) => setEmail(e.currentTarget.value)}
                        error={emailError}
                        description="El nombre se toma de su cuenta de Google al entrar."
                        data-autofocus
                    />
                    {accessType ? (
                        <Select
                            label="Tipo de acceso"
                            description={ACCESS_TYPE_DESCRIPTIONS[accessType]}
                            data={accessTypes.map((type) => ({
                                value: type,
                                label: getAccessTypeLabel(type),
                            }))}
                            value={accessType}
                            onChange={(value) => {
                                if (!value) return;
                                setSelectedType(value as PvAccessType);
                                setGroupUuid(null);
                            }}
                            allowDeselect={false}
                        />
                    ) : (
                        <Text fz="sm" c="dimmed">
                            No hay grupos de acceso de PrestaVale todavía.
                        </Text>
                    )}
                    {accessType && !isPvSingleGroupAccessType(accessType) && (
                        <Select
                            label={getAccessTypeLabel(accessType)}
                            placeholder="Selecciona una opción"
                            data={choices}
                            value={groupUuid}
                            onChange={setGroupUuid}
                            searchable
                        />
                    )}
                </Stack>
            )}
        </MantineModal>
    );
};
