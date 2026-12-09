// ZAZPAY fork module: who may receive a PrestaVale scheduled delivery. A
// delivery runs with its creator's access, so every recipient must already see
// at least what the creator sees, in every area. Pure rules; PvDeliveryGuard
// loads the data.
import { pvScopeCovers, type PvScope } from '../pvAccess';
import { PV_HOW_TO_BUILD } from './pvGuard';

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
    if (recipient.userUuid === creator.userUuid) return null;
    return pvScopeCovers(recipient.scope, creator.scope)
        ? null
        : PvRecipientProblem.LESS_ACCESS;
};

const PROBLEM_TEXT: Record<PvRecipientProblem, string> = {
    [PvRecipientProblem.NOT_A_USER]: 'no es usuario de la plataforma',
    [PvRecipientProblem.LESS_ACCESS]:
        'tiene menos acceso que quien crea el envío',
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
    return `Acceso por área: un envío programado corre con el acceso de quien lo crea, así que solo puede ir por correo a usuarios con al menos ese mismo acceso. No permitido: ${lines.join(
        '; ',
    )}. Para que otras personas vean el reporte, comparte el dashboard o la gráfica: cada quien lo ve con su propio acceso. ${PV_HOW_TO_BUILD}`;
};
