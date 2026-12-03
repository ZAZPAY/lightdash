import {
    getPvEmailDomainError,
    PvAccessType,
    type PvProvisionUserResult,
} from '@lightdash/common';
import {
    Alert,
    Button,
    CopyButton,
    Group,
    Loader,
    SegmentedControl,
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

const ACCESS_TYPE_LABELS: Record<PvAccessType, string> = {
    [PvAccessType.SUCURSAL]: 'Sucursal',
    [PvAccessType.REGION]: 'Región',
    [PvAccessType.ASESOR]: 'Asesor',
    [PvAccessType.CORPORATIVO]: 'Corporativo',
};

// Asesor and Corporativo are one group each, so they need no second dropdown.
const SINGLE_GROUP_DESCRIPTIONS: Record<
    PvAccessType.ASESOR | PvAccessType.CORPORATIVO,
    string
> = {
    [PvAccessType.ASESOR]:
        'Ve solo los créditos de las distribuidoras que tiene asignadas hoy. Debe entrar con el mismo correo que tiene en el sistema.',
    [PvAccessType.CORPORATIVO]:
        'Ve la información de todas las sucursales y puede crear contenido.',
};

const isSingleGroupType = (
    type: PvAccessType,
): type is PvAccessType.ASESOR | PvAccessType.CORPORATIVO =>
    type === PvAccessType.ASESOR || type === PvAccessType.CORPORATIVO;

export const PvAddUserModal: FC<Props> = ({ opened, onClose }) => {
    const { health } = useApp();
    const { data: options, isInitialLoading } =
        usePvProvisioningOptions(opened);
    const provision = useProvisionPvUser();

    const [email, setEmail] = useState('');
    const [accessType, setAccessType] = useState<PvAccessType>(
        PvAccessType.SUCURSAL,
    );
    const [groupUuid, setGroupUuid] = useState<string | null>(null);
    const [result, setResult] = useState<PvProvisionUserResult | null>(null);

    const choices = useMemo(() => {
        if (!options) return [];
        const list =
            accessType === PvAccessType.SUCURSAL
                ? options.sucursales
                : options.regiones;
        return list.map((o) => ({ value: o.groupUuid, label: o.label }));
    }, [options, accessType]);

    const singleGroup =
        accessType === PvAccessType.ASESOR
            ? (options?.asesores ?? null)
            : accessType === PvAccessType.CORPORATIVO
              ? (options?.corporativo ?? null)
              : null;
    const targetGroupUuid = isSingleGroupType(accessType)
        ? (singleGroup?.groupUuid ?? null)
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
                                {ACCESS_TYPE_LABELS[result.access.type]}
                                {isSingleGroupType(result.access.type)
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
                    <Stack gap={4}>
                        <Text fz="sm" fw={500}>
                            Tipo de acceso
                        </Text>
                        <SegmentedControl
                            fullWidth
                            value={accessType}
                            onChange={(value) => {
                                setAccessType(value as PvAccessType);
                                setGroupUuid(null);
                            }}
                            data={Object.values(PvAccessType).map((type) => ({
                                value: type,
                                label: ACCESS_TYPE_LABELS[type],
                            }))}
                        />
                    </Stack>
                    {isSingleGroupType(accessType) ? (
                        <Text fz="sm" c="dimmed">
                            {singleGroup
                                ? SINGLE_GROUP_DESCRIPTIONS[accessType]
                                : `El grupo de ${ACCESS_TYPE_LABELS[accessType].toLowerCase()} no existe todavía.`}
                        </Text>
                    ) : (
                        <Select
                            label={ACCESS_TYPE_LABELS[accessType]}
                            placeholder={
                                choices.length
                                    ? 'Selecciona una opción'
                                    : 'No hay opciones todavía'
                            }
                            data={choices}
                            value={groupUuid}
                            onChange={setGroupUuid}
                            searchable
                            disabled={!choices.length}
                        />
                    )}
                </Stack>
            )}
        </MantineModal>
    );
};
