// ZAZPAY fork module: who may receive a PrestaVale scheduled delivery. A
// delivery runs with its creator's access, so every recipient must already see
// at least what the creator sees. Pure rules; PvDeliveryGuard loads the data.
import {
    PV_ALL_VALUE,
    PV_ASESOR_VALUE,
} from '../pvAccessAudit/evaluatePvAccess';
import { PV_HOW_TO_BUILD } from './pvGuard';

export type PvScope = {
    all: boolean;
    asesor: boolean;
    branches: Set<string>;
};

export const toPvScope = (values: string[] | undefined): PvScope => {
    const list = values ?? [];
    return {
        all: list.includes(PV_ALL_VALUE),
        asesor: list.includes(PV_ASESOR_VALUE),
        branches: new Set(
            list.filter((v) => v !== PV_ALL_VALUE && v !== PV_ASESOR_VALUE),
        ),
    };
};

export type PvRecipient =
    | {
          kind: 'email';
          address: string;
          userUuid: string | null;
          scope: PvScope;
      }
    | { kind: 'channel'; label: string };

export enum PvRecipientProblem {
    NOT_A_USER = 'not_a_user',
    LESS_ACCESS = 'less_access',
    CHANNEL = 'channel',
}

// Why a recipient may not receive the creator's data, or null when they may.
export const pvRecipientProblem = (
    creator: { userUuid: string; scope: PvScope },
    recipient: PvRecipient,
): PvRecipientProblem | null => {
    if (recipient.kind === 'channel') return PvRecipientProblem.CHANNEL;
    if (!recipient.userUuid) return PvRecipientProblem.NOT_A_USER;
    if (recipient.scope.all) return null;
    if (recipient.userUuid === creator.userUuid) return null;
    if (creator.scope.all || creator.scope.asesor) {
        return PvRecipientProblem.LESS_ACCESS;
    }
    const covers = [...creator.scope.branches].every((branch) =>
        recipient.scope.branches.has(branch),
    );
    return covers ? null : PvRecipientProblem.LESS_ACCESS;
};

const PROBLEM_TEXT: Record<PvRecipientProblem, string> = {
    [PvRecipientProblem.NOT_A_USER]: 'no es usuario de la plataforma',
    [PvRecipientProblem.LESS_ACCESS]:
        'tiene acceso a menos sucursales que quien crea el envío',
    [PvRecipientProblem.CHANNEL]:
        'es un canal o webhook, y no se puede saber quién lo lee',
};

export const pvDeliveryBlockedMessage = (
    blocked: { label: string; problem: PvRecipientProblem }[],
    googleSheets: boolean,
) => {
    const lines = blocked.map(
        ({ label, problem }) => `${label} (${PROBLEM_TEXT[problem]})`,
    );
    if (googleSheets) {
        lines.push('Google Sheets (la hoja se puede compartir con cualquiera)');
    }
    return `Acceso por sucursal: un envío programado corre con el acceso de quien lo crea, así que solo puede ir por correo a usuarios con al menos ese mismo acceso. No permitido: ${lines.join(
        '; ',
    )}. Para que sucursales, regiones o asesores vean el reporte, comparte el dashboard o la gráfica: cada quien lo ve con su propio acceso. ${PV_HOW_TO_BUILD}`;
};
