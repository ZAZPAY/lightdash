// ZAZPAY fork module: provisioning PrestaVale users into their access group.
// Access is modelled as organization groups whose names follow the patterns below;
// each group carries the project role and the `sucursal` user attribute value.

export enum PvAccessType {
    SUCURSAL = 'sucursal',
    REGION = 'region',
    ASESOR = 'asesor',
    CORPORATIVO = 'corporativo',
}

export const PV_SUCURSAL_GROUP_PREFIX = 'PV Sucursal - ';
export const PV_REGION_GROUP_PREFIXES = ['PV Región - ', 'PV Region - '];
export const PV_ASESORES_GROUP_NAME = 'PV Asesores';
export const PV_CORPORATIVO_GROUP_NAME = 'PV Corporativo';
export const PV_ALLOWED_EMAIL_DOMAINS = ['prestavale.mx'];

export type PvAccessOption = {
    groupUuid: string;
    type: PvAccessType;
    label: string;
};

export type PvProvisioningOptions = {
    sucursales: PvAccessOption[];
    regiones: PvAccessOption[];
    asesores: PvAccessOption | null;
    corporativo: PvAccessOption | null;
    allowedEmailDomains: string[];
};

export type PvProvisionUserRequest = {
    email: string;
    accessGroupUuid: string;
};

export type PvProvisionUserResult = {
    userUuid: string;
    email: string;
    access: PvAccessOption;
    invited: boolean;
    addedToGroup: boolean;
    inviteUrl: string | null;
};

export type ApiPvProvisioningOptionsResponse = {
    status: 'ok';
    results: PvProvisioningOptions;
};

export type ApiPvProvisionUserResponse = {
    status: 'ok';
    results: PvProvisionUserResult;
};

export const parsePvAccessGroupName = (
    name: string,
): { type: PvAccessType; label: string } | null => {
    if (name === PV_ASESORES_GROUP_NAME) {
        return { type: PvAccessType.ASESOR, label: 'Asesor' };
    }
    if (name === PV_CORPORATIVO_GROUP_NAME) {
        return { type: PvAccessType.CORPORATIVO, label: 'Corporativo' };
    }
    if (name.startsWith(PV_SUCURSAL_GROUP_PREFIX)) {
        const label = name.slice(PV_SUCURSAL_GROUP_PREFIX.length).trim();
        return label ? { type: PvAccessType.SUCURSAL, label } : null;
    }
    const regionPrefix = PV_REGION_GROUP_PREFIXES.find((prefix) =>
        name.startsWith(prefix),
    );
    if (regionPrefix) {
        const label = name.slice(regionPrefix.length).trim();
        return label ? { type: PvAccessType.REGION, label } : null;
    }
    return null;
};

export const getPvEmailDomainError = (email: string): string | null => {
    const match = /^[^\s@]+@([^\s@]+\.[^\s@]+)$/.exec(email);
    if (!match) return 'Correo inválido';
    const domain = match[1].toLowerCase();
    return PV_ALLOWED_EMAIL_DOMAINS.includes(domain)
        ? null
        : `Solo se permiten correos de ${PV_ALLOWED_EMAIL_DOMAINS.join(', ')}`;
};
