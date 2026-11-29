import { Preferences } from '@capacitor/preferences';
import { AnecttaMail } from '@/native/anecttaMail';
import type { MailAccount } from '@/types/mail';

/**
 * Fila do "Desfazer": arquivar, excluir e mover só vão ao servidor alguns segundos depois.
 * A fila fica gravada no aparelho para que, se o app for fechado nesse intervalo, a ação seja
 * concluída na próxima vez que ele abrir (nada se perde).
 */
export type PendingKind = 'move' | 'delete';

export interface PendingAction {
  id: string;
  accountId: string;
  folder: string;
  uids: number[];
  kind: PendingKind;
  /** Pasta de destino (mover) ou Lixeira (excluir; vazia = excluir de vez). */
  target?: string;
  createdAt: number;
}

const KEY = 'anectta_mobile_pending_actions_v1';

/** Gravações em sequência, para uma não apagar a outra. */
let chain: Promise<unknown> = Promise.resolve();
function serialize<T>(task: () => Promise<T>): Promise<T> {
  const next = chain.then(task, task);
  chain = next.catch(() => undefined);
  return next;
}

async function readAll(): Promise<PendingAction[]> {
  try {
    const { value } = await Preferences.get({ key: KEY });
    const list = value ? JSON.parse(value) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

async function writeAll(list: PendingAction[]): Promise<void> {
  await Preferences.set({ key: KEY, value: JSON.stringify(list) });
}

export function newPendingId(): string {
  return `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function addPending(action: PendingAction): Promise<void> {
  return serialize(async () => writeAll([...(await readAll()).filter((a) => a.id !== action.id), action]));
}

export function removePending(id: string): Promise<void> {
  return serialize(async () => writeAll((await readAll()).filter((a) => a.id !== id)));
}

/** Executa a ação no servidor. Repetir é seguro: mensagens que já saíram da pasta são ignoradas. */
export async function executePending(action: PendingAction, account: MailAccount): Promise<void> {
  if (action.kind === 'delete') {
    await AnecttaMail.deleteMessages({
      account,
      folder: action.folder,
      uids: action.uids,
      trashFolder: action.target || undefined,
    });
  } else if (action.target) {
    await AnecttaMail.moveMessages({ account, folder: action.folder, uids: action.uids, toFolder: action.target });
  }
}

/** Conclui ações que ficaram na fila porque o app foi fechado durante o "Desfazer". */
export async function flushLeftovers(accounts: MailAccount[]): Promise<void> {
  const list = await serialize(readAll);
  for (const action of list) {
    const account = accounts.find((a) => a.id === action.accountId);
    try {
      if (account) await executePending(action, account);
    } catch {
      // Sem internet agora: a mensagem continua no servidor como estava.
    }
    await removePending(action.id);
  }
}
