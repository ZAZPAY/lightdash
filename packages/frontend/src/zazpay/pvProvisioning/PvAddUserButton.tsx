import { Button } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconUserPlus } from '@tabler/icons-react';
import { type FC } from 'react';
import MantineIcon from '../../components/common/MantineIcon';
import { PvAddUserModal } from './PvAddUserModal';
import { useCanProvisionPvUsers } from './usePvProvisioning';

// ZAZPAY fork module: nav entry for PrestaVale provisioners.
export const PvAddUserButton: FC = () => {
    const canProvision = useCanProvisionPvUsers();
    const [opened, { open, close }] = useDisclosure(false);

    if (!canProvision) return null;

    return (
        <>
            <Button
                variant="default"
                size="xs"
                fz="sm"
                leftSection={<MantineIcon icon={IconUserPlus} color="dimmed" />}
                onClick={open}
            >
                Añadir usuario
            </Button>
            <PvAddUserModal opened={opened} onClose={close} />
        </>
    );
};
