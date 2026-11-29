import { useCallback, useEffect, useRef, useState } from 'react';
import { folderLabel } from '@/components/ui';
import { AnecttaMail, errorMessage } from '@/native/anecttaMail';
import { accountStore } from '@/services/accountStore';
import {
  addPending,
  executePending,
  newPendingId,
  removePending,
  type PendingAction,
  type PendingKind,
} from '@/services/pendingActions';
import type { FolderRole, HeaderPage, MailAccount, MailFolderInfo, MessageHeader, ServerSearch } from '@/types/mail';

const PAGE_SIZE = 40;
const SEARCH_LIMIT = 100;
/** Tempo para desfazer arquivar, excluir ou mover. A ação só vai ao servidor depois dele. */
export const UNDO_MS = 5000;

type Updater = (prev: MessageHeader[]) => MessageHeader[];

/** Junta mensagens à lista, sem repetir, da mais nova para a mais antiga. */
function mergeHeaders(list: MessageHeader[], extra: MessageHeader[]): MessageHeader[] {
  const known = new Set(list.map((h) => h.uid));
  return [...list, ...extra.filter((h) => !known.has(h.uid))].sort((a, b) => b.uid - a.uid);
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many.replace('{n}', String(n)));

interface PendingState {
  action: PendingAction;
  account: MailAccount;
  restore: () => void;
  failMsg: string;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Estado da caixa de e-mail da conta ativa: pastas, mensagens da pasta aberta e ações.
 * Mostra primeiro o que está em cache (abre instantâneo) e atualiza do servidor em seguida.
 */
export function useMailbox(
  account: MailAccount | null,
  notify: (msg: string) => void,
  offerUndo: (msg: string, undo: () => void) => void,
  /** A Caixa de Entrada de uma conta acabou de ser atualizada do servidor (para os avisos). */
  onInboxLoaded?: (account: MailAccount, page: HeaderPage) => void
) {
  const onInboxLoadedRef = useRef(onInboxLoaded);
  onInboxLoadedRef.current = onInboxLoaded;
  const [folders, setFolders] = useState<MailFolderInfo[]>([]);
  const [folderPath, setFolderPath] = useState('INBOX');
  const [headers, setHeaders] = useState<MessageHeader[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Resultado da busca no servidor (null = mostrando a lista normal). */
  const [serverResults, setServerResults] = useState<MessageHeader[] | null>(null);
  const [serverTotal, setServerTotal] = useState(0);
  const [serverSearching, setServerSearching] = useState(false);

  const accountRef = useRef(account);
  accountRef.current = account;
  const folderRef = useRef(folderPath);
  folderRef.current = folderPath;
  const headersRef = useRef(headers);
  headersRef.current = headers;
  const serverRef = useRef(serverResults);
  serverRef.current = serverResults;
  const loadingMoreRef = useRef(false);
  const pendingRef = useRef<PendingState | null>(null);

  const persist = useCallback((list: MessageHeader[]) => {
    const acc = accountRef.current;
    if (acc) void accountStore.saveHeaders(acc.id, folderRef.current, list);
  }, []);

  const applyHeaders = useCallback(
    (updater: Updater) => {
      setHeaders((prev) => {
        const next = updater(prev);
        persist(next);
        return next;
      });
    },
    [persist]
  );

  /** Aplica a mudança na lista normal e no resultado da busca no servidor. */
  const applyBoth = useCallback(
    (updater: Updater) => {
      applyHeaders(updater);
      setServerResults((prev) => (prev ? updater(prev) : prev));
    },
    [applyHeaders]
  );

  const clearServerResults = useCallback(() => {
    setServerResults(null);
    setServerTotal(0);
  }, []);

  // ------------------------------------------------------------ Desfazer (ação adiada)

  /** Envia ao servidor a ação que está esperando o "Desfazer" (se houver). */
  const commitPending = useCallback(() => {
    const p = pendingRef.current;
    if (!p) return;
    pendingRef.current = null;
    clearTimeout(p.timer);
    void executePending(p.action, p.account)
      .catch((err) => {
        p.restore();
        notify(errorMessage(err, p.failMsg));
      })
      .finally(() => void removePending(p.action.id));
  }, [notify]);

  /**
   * Tira as mensagens da lista na hora e oferece "Desfazer". O servidor só recebe a ação
   * depois de UNDO_MS, ou antes, se outra ação começar ou o app for para o segundo plano.
   */
  const removeDeferred = useCallback(
    (list: MessageHeader[], kind: PendingKind, target: string | undefined, doneMsg: string, failMsg: string) => {
      const acc = accountRef.current;
      if (!acc || list.length === 0) return;
      commitPending();
      const path = folderRef.current;
      const uids = list.map((h) => h.uid);
      const gone = new Set(uids);
      const inMain = headersRef.current.filter((h) => gone.has(h.uid));
      const inServer = (serverRef.current || []).filter((h) => gone.has(h.uid));
      applyBoth((prev) => prev.filter((h) => !gone.has(h.uid)));

      const restore = () => {
        // Se a pessoa já trocou de pasta ou conta, a próxima atualização mostra tudo de novo.
        if (accountRef.current?.id !== acc.id || folderRef.current !== path) return;
        if (inMain.length > 0) applyHeaders((prev) => mergeHeaders(prev, inMain));
        if (inServer.length > 0) setServerResults((prev) => (prev ? mergeHeaders(prev, inServer) : prev));
      };
      const action: PendingAction = {
        id: newPendingId(),
        accountId: acc.id,
        folder: path,
        uids,
        kind,
        target,
        createdAt: Date.now(),
      };
      void addPending(action);
      pendingRef.current = { action, account: acc, restore, failMsg, timer: setTimeout(commitPending, UNDO_MS) };
      offerUndo(doneMsg, () => {
        const p = pendingRef.current;
        if (!p || p.action.id !== action.id) return;
        pendingRef.current = null;
        clearTimeout(p.timer);
        void removePending(action.id);
        restore();
      });
    },
    [applyBoth, applyHeaders, commitPending, offerUndo]
  );

  // ------------------------------------------------------------ carregar

  const fetchFirstPage = useCallback(
    async (acc: MailAccount, path: string) => {
      const page = await AnecttaMail.fetchHeaders({ account: acc, folder: path, limit: PAGE_SIZE });
      if (accountRef.current?.id !== acc.id || folderRef.current !== path) return;
      // Mantém trechos já conhecidos (vieram de mensagens abertas antes).
      const known = new Map(headersRef.current.map((h) => [h.uid, h.snippet]));
      const merged = page.messages.map((m) => ({ ...m, snippet: m.snippet || known.get(m.uid) }));
      setHeaders(merged);
      setHasMore(page.hasMore);
      persist(merged);
      if (path.toUpperCase() === 'INBOX') onInboxLoadedRef.current?.(acc, page);
    },
    [persist]
  );

  const refresh = useCallback(async () => {
    const acc = accountRef.current;
    if (!acc) return;
    setRefreshing(true);
    setError(null);
    try {
      const { folders: list } = await AnecttaMail.listFolders({ account: acc });
      if (accountRef.current?.id !== acc.id) return;
      setFolders(list);
      void accountStore.saveFolders(acc.id, list);
      const path = list.some((f) => f.path === folderRef.current) ? folderRef.current : 'INBOX';
      if (path !== folderRef.current) setFolderPath(path);
      folderRef.current = path;
      await fetchFirstPage(acc, path);
    } catch (err) {
      setError(errorMessage(err, 'Não foi possível atualizar. Verifique a internet.'));
    } finally {
      setRefreshing(false);
    }
  }, [fetchFirstPage]);

  // Troca de conta: conclui a ação pendente, mostra o cache e depois atualiza do servidor.
  useEffect(() => {
    if (!account) return;
    let cancelled = false;
    commitPending();
    clearServerResults();
    setFolderPath('INBOX');
    folderRef.current = 'INBOX';
    setHasMore(false);
    void (async () => {
      const [cachedFolders, cachedHeaders] = await Promise.all([
        accountStore.loadFolders(account.id),
        accountStore.loadHeaders(account.id, 'INBOX'),
      ]);
      if (cancelled) return;
      setFolders(cachedFolders);
      setHeaders(cachedHeaders);
      void refresh();
    })();
    return () => {
      cancelled = true;
    };
  }, [account?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectFolder = useCallback(
    async (path: string) => {
      const acc = accountRef.current;
      if (!acc) return;
      commitPending();
      clearServerResults();
      setFolderPath(path);
      folderRef.current = path;
      setHasMore(false);
      setError(null);
      setHeaders(await accountStore.loadHeaders(acc.id, path));
      setRefreshing(true);
      try {
        await fetchFirstPage(acc, path);
      } catch (err) {
        setError(errorMessage(err, 'Não foi possível abrir a pasta.'));
      } finally {
        setRefreshing(false);
      }
    },
    [clearServerResults, commitPending, fetchFirstPage]
  );

  const loadMore = useCallback(async () => {
    const acc = accountRef.current;
    if (!acc || loadingMoreRef.current || serverRef.current || headersRef.current.length === 0) return;
    const path = folderRef.current;
    const oldest = Math.min(...headersRef.current.map((h) => h.uid));
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const page = await AnecttaMail.fetchHeaders({ account: acc, folder: path, limit: PAGE_SIZE, beforeUid: oldest });
      if (accountRef.current?.id !== acc.id || folderRef.current !== path) return;
      applyHeaders((prev) => mergeHeaders(prev, page.messages));
      setHasMore(page.hasMore);
    } catch (err) {
      notify(errorMessage(err, 'Não foi possível carregar mais mensagens.'));
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [applyHeaders, notify]);

  /** Busca no servidor (para achar o que ainda não foi baixado para o aparelho). */
  const searchServer = useCallback(
    async (search: ServerSearch) => {
      const acc = accountRef.current;
      if (!acc) return;
      const path = folderRef.current;
      setServerSearching(true);
      try {
        const page = await AnecttaMail.searchHeaders({ account: acc, folder: path, ...search, limit: SEARCH_LIMIT });
        if (accountRef.current?.id !== acc.id || folderRef.current !== path) return;
        const known = new Map(headersRef.current.map((h) => [h.uid, h.snippet]));
        setServerResults(page.messages.map((m) => ({ ...m, snippet: m.snippet || known.get(m.uid) })));
        setServerTotal(page.total);
      } catch (err) {
        notify(errorMessage(err, 'Não foi possível buscar no servidor.'));
      } finally {
        setServerSearching(false);
      }
    },
    [notify]
  );

  // ------------------------------------------------------------ ações

  const folderByRole = useCallback((role: FolderRole) => folders.find((f) => f.role === role)?.path, [folders]);

  const patchHeader = useCallback(
    (uid: number, patch: Partial<MessageHeader>) =>
      applyBoth((prev) => prev.map((h) => (h.uid === uid ? { ...h, ...patch } : h))),
    [applyBoth]
  );

  /** Marca lida/não lida e/ou estrela: muda a tela na hora e volta atrás se o servidor recusar. */
  const setFlagsMany = useCallback(
    async (list: MessageHeader[], change: { seen?: boolean; flagged?: boolean }, failMsg: string) => {
      const acc = accountRef.current;
      if (!acc) return;
      const targets = list.filter(
        (h) =>
          (change.seen !== undefined && h.seen !== change.seen) ||
          (change.flagged !== undefined && h.flagged !== change.flagged)
      );
      if (targets.length === 0) return;
      const path = folderRef.current;
      const before = new Map(targets.map((h) => [h.uid, { seen: h.seen, flagged: h.flagged }]));
      applyBoth((prev) => prev.map((h) => (before.has(h.uid) ? { ...h, ...change } : h)));
      try {
        await AnecttaMail.setFlags({ account: acc, folder: path, uids: targets.map((h) => h.uid), ...change });
      } catch (err) {
        if (accountRef.current?.id === acc.id && folderRef.current === path) {
          applyBoth((prev) => prev.map((h) => (before.has(h.uid) ? { ...h, ...before.get(h.uid) } : h)));
        }
        notify(errorMessage(err, failMsg));
      }
    },
    [applyBoth, notify]
  );

  const setSeenMany = useCallback(
    (list: MessageHeader[], seen: boolean) => setFlagsMany(list, { seen }, 'Não foi possível marcar as mensagens.'),
    [setFlagsMany]
  );

  const setFlaggedMany = useCallback(
    (list: MessageHeader[], flagged: boolean) =>
      setFlagsMany(list, { flagged }, 'Não foi possível marcar a estrela.'),
    [setFlagsMany]
  );

  const archiveMany = useCallback(
    (list: MessageHeader[]) => {
      const target = folderByRole('archive');
      if (!target) {
        notify('Esta conta não tem uma pasta de arquivo no servidor.');
        return;
      }
      if (target === folderRef.current) return;
      removeDeferred(
        list,
        'move',
        target,
        plural(list.length, 'Mensagem arquivada.', '{n} mensagens arquivadas.'),
        'Não foi possível arquivar.'
      );
    },
    [folderByRole, notify, removeDeferred]
  );

  const removeMany = useCallback(
    (list: MessageHeader[]) => {
      const trash = folderByRole('trash');
      const permanent = !trash || trash === folderRef.current;
      removeDeferred(
        list,
        'delete',
        trash,
        permanent
          ? plural(list.length, 'Mensagem excluída definitivamente.', '{n} mensagens excluídas definitivamente.')
          : plural(list.length, 'Mensagem movida para a Lixeira.', '{n} mensagens movidas para a Lixeira.'),
        'Não foi possível excluir.'
      );
    },
    [folderByRole, removeDeferred]
  );

  const moveMany = useCallback(
    (list: MessageHeader[], toPath: string) => {
      if (!toPath || toPath === folderRef.current) return;
      const label = folderLabel(
        folders.find((f) => f.path === toPath) || { role: 'other' as const, name: toPath, path: toPath }
      );
      removeDeferred(
        list,
        'move',
        toPath,
        plural(list.length, `Mensagem movida para ${label}.`, `{n} mensagens movidas para ${label}.`),
        'Não foi possível mover.'
      );
    },
    [folders, removeDeferred]
  );

  const currentFolder = folders.find((f) => f.path === folderPath);

  return {
    folders,
    folderPath,
    currentFolder,
    headers,
    hasMore,
    refreshing,
    loadingMore,
    error,
    serverResults,
    serverTotal,
    serverSearching,
    refresh,
    selectFolder,
    loadMore,
    searchServer,
    clearServerResults,
    patchHeader,
    setSeen: (h: MessageHeader, seen: boolean) => setSeenMany([h], seen),
    toggleFlag: (h: MessageHeader) => setFlaggedMany([h], !h.flagged),
    archive: (h: MessageHeader) => archiveMany([h]),
    remove: (h: MessageHeader) => removeMany([h]),
    setSeenMany,
    setFlaggedMany,
    archiveMany,
    removeMany,
    moveMany,
    commitPending,
    folderByRole,
  };
}
