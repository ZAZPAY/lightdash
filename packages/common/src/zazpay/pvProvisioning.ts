// ZAZPAY fork module: provisioning PrestaVale users into their access group.
// Access is modelled as organization groups whose names follow the patterns below;
// each group carries the project role and the user attribute values of its areas
// (`sucursal`, `promotoria`, `rrhh`, `corporativo`).

export enum PvAccessType {
    SUCURSAL = 'sucursal',
    REGION = 'region',
    ASESOR = 'asesor',
    NACIONAL = 'nacional',
    PROMOTORIA = 'promotoria',
    DIRECCION_OPERACIONES = 'direccion_operaciones',
    RRHH = 'rrhh',
    CORPORATIVO = 'corporativo',
}

export const PV_SUCURSAL_GROUP_PREFIX = 'PV Sucursal - ';
export const PV_REGION_GROUP_PREFIXES = ['PV Región - ', 'PV Region - '];
export const PV_ALLOWED_EMAIL_DOMAINS = ['prestavale.mx'];

// Access types served by one group for everyone who has them.
export const PV_SINGLE_GROUPS = {
    [PvAccessType.ASESOR]: { name: 'PV Asesores', label: 'Asesor' },
    [PvAccessType.NACIONAL]: { name: 'PV Nacional', label: 'Nacional' },
    [PvAccessType.PROMOTORIA]: {
        name: 'PV Promotoría',
        label: 'Promotoría',
    },
    [PvAccessType.DIRECCION_OPERACIONES]: {
        name: 'PV Dirección de operaciones',
        label: 'Dirección de operaciones',
    },
    [PvAccessType.RRHH]: { name: 'PV RRHH', label: 'Recursos humanos' },
    [PvAccessType.CORPORATIVO]: {
        name: 'PV Corporativo',
        label: 'Corporativo',
    },
} as const;

export type PvSingleGroupAccessType = keyof typeof PV_SINGLE_GROUPS;

export const isPvSingleGroupAccessType = (
    type: PvAccessType,
): type is PvSingleGroupAccessType => type in PV_SINGLE_GROUPS;

export type PvAccessOption = {
    groupUuid: string;
    type: PvAccessType;
    label: string;
};

export type PvProvisioningOptions = {
    // Every PrestaVale access group, sorted by label: one per branch and
    // region, and one per single-group access type that exists.
    accessOptions: PvAccessOption[];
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
    const singleGroupType = Object.values(PvAccessType)
        .filter(isPvSingleGroupAccessType)
        .find((type) => PV_SINGLE_GROUPS[type].name === name);
    if (singleGroupType) {
        return {
            type: singleGroupType,
            label: PV_SINGLE_GROUPS[singleGroupType].label,
        };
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
