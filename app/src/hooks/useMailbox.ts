import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import {
  applyCutoff,
  describeSource,
  groupBySource,
  mergeByKey,
  msgKey,
  nextSourceToLoad,
  sortHeaders,
  sourceKey,
  tagHeaders,
  unifiedCutoff,
  type SortMode,
  type SourceState,
} from '@/utils/mailboxModel';

const PAGE_SIZE = 40;
const SEARCH_LIMIT = 100;
/** Tempo para desfazer arquivar, excluir ou mover. A ação só vai ao servidor depois dele. */
export const UNDO_MS = 5000;

/** O que a lista mostra: uma pasta de uma conta, ou a Caixa de Entrada de todas as contas juntas. */
export type MailView = { kind: 'unified' } | { kind: 'folder'; accountId: string; path: string };

interface Source {
  key: string;
  account: MailAccount;
  path: string;
}

type Updater = (prev: MessageHeader[]) => MessageHeader[];

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many.replace('{n}', String(n)));
const minPositive = (a: number, b: number) => (!a ? b : !b ? a : Math.min(a, b));

interface PendingEntry {
  action: PendingAction;
  account: MailAccount;
  keys: Set<string>;
}

interface PendingBatch {
  id: string;
  entries: PendingEntry[];
  restore: (keys: Set<string>) => void;
  failMsg: string;
  timer: ReturnType<typeof setTimeout>;
}

/** Para cada conta + pasta: o que fazer com as mensagens (ou null para deixar como estão). */
type Resolve = (accountId: string, folder: string) => { kind: PendingKind; target?: string; permanent?: boolean } | null;

export interface UseMailboxOptions {
  accounts: MailAccount[];
  /** null enquanto o app carrega. */
  view: MailView | null;
  notify: (msg: string) => void;
  offerUndo: (msg: string, undo: () => void) => void;
  /** A Caixa de Entrada de uma conta acabou de ser atualizada do servidor (para os avisos). */
  onInboxLoaded?: (account: MailAccount, page: HeaderPage) => void;
  /** A pasta aberta não existe mais no servidor (o app volta para a Caixa de Entrada). */
  onFolderGone?: (accountId: string) => void;
}

/**
 * Estado da lista de e-mails: uma pasta de uma conta, ou a Caixa unificada (a Entrada de todas
 * as contas juntas, por data). Mostra primeiro o que está em cache e atualiza do servidor em
 * seguida. Cada ação vai para a conta e a pasta de cada mensagem.
 */
export function useMailbox({ accounts, view, notify, offerUndo, onInboxLoaded, onFolderGone }: UseMailboxOptions) {
  const [foldersByAccount, setFoldersByAccount] = useState<Record<string, MailFolderInfo[]>>({});
  const [allHeaders, setAllHeaders] = useState<MessageHeader[]>([]);
  const [sourceStates, setSourceStates] = useState<Record<string, SourceState>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Resultado da busca no servidor (null = mostrando a lista normal). */
  const [serverResults, setServerResults] = useState<MessageHeader[] | null>(null);
  const [serverTotal, setServerTotal] = useState(0);
  const [serverSearching, setServerSearching] = useState(false);

  const sources = useMemo<Source[]>(() => {
    if (!view) return [];
    if (view.kind === 'unified') {
      return accounts.map((a) => ({ key: sourceKey(a.id, 'INBOX'), account: a, path: 'INBOX' }));
    }
    const a = accounts.find((x) => x.id === view.accountId);
    return a ? [{ key: sourceKey(a.id, view.path), account: a, path: view.path }] : [];
  }, [view, accounts]);
  const viewKey = sources.map((s) => s.key).join(',');
  const unified = view?.kind === 'unified';
  const sortMode: SortMode = sources.length > 1 ? 'date' : 'uid';

  const sourcesRef = useRef(sources);
  sourcesRef.current = sources;
  const viewKeyRef = useRef(viewKey);
  viewKeyRef.current = viewKey;
  const sortModeRef = useRef(sortMode);
  sortModeRef.current = sortMode;
  const headersRef = useRef(allHeaders);
  headersRef.current = allHeaders;
  const serverRef = useRef(serverResults);
  serverRef.current = serverResults;
  const foldersRef = useRef(foldersByAccount);
  foldersRef.current = foldersByAccount;
  const statesRef = useRef(sourceStates);
  statesRef.current = sourceStates;
  const accountsRef = useRef(accounts);
  accountsRef.current = accounts;
  const onInboxLoadedRef = useRef(onInboxLoaded);
  onInboxLoadedRef.current = onInboxLoaded;
  const onFolderGoneRef = useRef(onFolderGone);
  onFolderGoneRef.current = onFolderGone;
  const loadingMoreRef = useRef(false);
  const pendingRef = useRef<PendingBatch | null>(null);
  const persistTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const accountById = (id: string | undefined) => accountsRef.current.find((a) => a.id === id);
  const isInView = (h: MessageHeader) => sourcesRef.current.some((s) => s.account.id === h.accountId && s.path === h.folder);

  /** Guarda no aparelho as mensagens de cada fonte (para abrir instantâneo da próxima vez). */
  const schedulePersist = useCallback((next: MessageHeader[]) => {
    const srcs = sourcesRef.current;
    if (persistTimer.current) clearTimeout(persistTimer.current);
    persistTimer.current = setTimeout(() => {
      for (const s of srcs) {
        void accountStore.saveHeaders(
          s.account.id,
          s.path,
          next.filter((h) => h.accountId === s.account.id && h.folder === s.path)
        );
      }
    }, 300);
  }, []);

  const applyHeaders = useCallback(
    (updater: Updater) => {
      setAllHeaders((prev) => {
        const next = updater(prev);
        schedulePersist(next);
        return next;
      });
    },
    [schedulePersist]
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

  const setAccountFolders = useCallback((accountId: string, folders: MailFolderInfo[]) => {
    setFoldersByAccount((prev) => ({ ...prev, [accountId]: folders }));
    void accountStore.saveFolders(accountId, folders);
  }, []);

  // ------------------------------------------------------------ Desfazer (ação adiada)

  /** Envia ao servidor a ação que está esperando o "Desfazer" (se houver). */
  const commitPending = useCallback(() => {
    const p = pendingRef.current;
    if (!p) return;
    pendingRef.current = null;
    clearTimeout(p.timer);
    for (const e of p.entries) {
      void executePending(e.action, e.account)
        .catch((err) => {
          p.restore(e.keys);
          notify(errorMessage(err, p.failMsg));
        })
        .finally(() => void removePending(e.action.id));
    }
  }, [notify]);
  const commitRef = useRef(commitPending);
  commitRef.current = commitPending;

  /**
   * Tira as mensagens da lista na hora e oferece "Desfazer". O servidor só recebe a ação
   * depois de UNDO_MS (ou antes, se outra ação começar ou o app for para o segundo plano).
   */
  const removeDeferred = useCallback(
    (list: MessageHeader[], resolve: Resolve, makeMsg: (n: number, permanent: number) => string, failMsg: string) => {
      commitPending();
      const entries: PendingEntry[] = [];
      let permanent = 0;
      for (const g of groupBySource(list)) {
        const account = accountById(g.accountId);
        const plan = account ? resolve(g.accountId, g.folder) : null;
        if (!account || !plan) continue;
        if (plan.permanent) permanent += g.items.length;
        entries.push({
          account,
          keys: new Set(g.items.map(msgKey)),
          action: {
            id: newPendingId(),
            accountId: account.id,
            folder: g.folder,
            uids: g.items.map((h) => h.uid),
            kind: plan.kind,
            target: plan.target,
            createdAt: Date.now(),
          },
        });
      }
      const allKeys = new Set(entries.flatMap((e) => [...e.keys]));
      if (allKeys.size === 0) return { scheduled: 0 };
      const inMain = headersRef.current.filter((h) => allKeys.has(msgKey(h)));
      const inServer = (serverRef.current || []).filter((h) => allKeys.has(msgKey(h)));
      applyBoth((prev) => prev.filter((h) => !allKeys.has(msgKey(h))));

      const restore = (keys: Set<string>) => {
        // Só volta para a lista o que ainda faz parte dela (se a pessoa trocou de pasta, a
        // próxima atualização mostra tudo de novo).
        const main = inMain.filter((h) => keys.has(msgKey(h)) && isInView(h));
        const server = inServer.filter((h) => keys.has(msgKey(h)));
        if (main.length > 0) applyHeaders((prev) => mergeByKey(prev, main, sortModeRef.current));
        if (server.length > 0) setServerResults((prev) => (prev ? mergeByKey(prev, server, sortModeRef.current) : prev));
      };

      const id = newPendingId();
      for (const e of entries) void addPending(e.action);
      pendingRef.current = { id, entries, restore, failMsg, timer: setTimeout(() => commitRef.current(), UNDO_MS) };
      offerUndo(makeMsg(allKeys.size, permanent), () => {
        const p = pendingRef.current;
        if (!p || p.id !== id) return;
        pendingRef.current = null;
        clearTimeout(p.timer);
        for (const e of p.entries) void removePending(e.action.id);
        restore(allKeys);
      });
      return { scheduled: allKeys.size };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [applyBoth, applyHeaders, commitPending, offerUndo]
  );

  // ------------------------------------------------------------ carregar

  /** Página de uma fonte: "replace" troca o que havia dela; "append" junta mensagens mais antigas. */
  const applySourcePage = useCallback(
    (s: Source, page: HeaderPage, mode: 'replace' | 'append') => {
      const tagged = tagHeaders(page.messages, s.account.id, s.path);
      applyHeaders((prev) => {
        const known = new Map(prev.map((h) => [msgKey(h), h.snippet]));
        const withSnippets = tagged.map((m) => (m.snippet ? m : { ...m, snippet: known.get(msgKey(m)) }));
        const base = mode === 'replace' ? prev.filter((h) => !(h.accountId === s.account.id && h.folder === s.path)) : prev;
        return mergeByKey(base, withSnippets, sortModeRef.current);
      });
      setSourceStates((prev) => {
        const fresh = describeSource(tagged, page.hasMore);
        const old = prev[s.key];
        const next =
          mode === 'append' && old
            ? {
                hasMore: page.hasMore,
                oldestUid: minPositive(old.oldestUid, fresh.oldestUid),
                oldestDate: minPositive(old.oldestDate, fresh.oldestDate),
              }
            : fresh;
        return { ...prev, [s.key]: next };
      });
    },
    [applyHeaders]
  );

  const refresh = useCallback(async () => {
    const srcs = sourcesRef.current;
    const vk = viewKeyRef.current;
    if (srcs.length === 0) return;
    const single = srcs.length === 1;
    setRefreshing(true);
    setError(null);
    const errors: string[] = [];
    try {
      for (const s of srcs) {
        try {
          // Numa pasta só, as pastas da conta sempre são atualizadas (contagem de não lidas);
          // na Caixa unificada, só quando ainda não se conhece a conta.
          if (single || !(foldersRef.current[s.account.id]?.length > 0)) {
            const { folders } = await AnecttaMail.listFolders({ account: s.account });
            if (viewKeyRef.current !== vk) return;
            setAccountFolders(s.account.id, folders);
            if (single && !folders.some((f) => f.path === s.path)) {
              onFolderGoneRef.current?.(s.account.id);
              return;
            }
          }
          const page = await AnecttaMail.fetchHeaders({ account: s.account, folder: s.path, limit: PAGE_SIZE });
          if (viewKeyRef.current !== vk) return;
          applySourcePage(s, page, 'replace');
          if (s.path.toUpperCase() === 'INBOX') onInboxLoadedRef.current?.(s.account, page);
        } catch (err) {
          errors.push(
            single
              ? errorMessage(err, 'Não foi possível atualizar. Verifique a internet.')
              : `${s.account.email}: ${errorMessage(err, 'não foi possível atualizar.')}`
          );
        }
      }
      if (errors.length > 0 && viewKeyRef.current === vk) setError(errors.join('\n'));
    } finally {
      if (viewKeyRef.current === vk) setRefreshing(false);
    }
  }, [applySourcePage, setAccountFolders]);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  // Troca do que a lista mostra: conclui a ação pendente, mostra o cache e atualiza do servidor.
  useEffect(() => {
    if (!viewKey) {
      setAllHeaders([]);
      return;
    }
    let cancelled = false;
    commitRef.current();
    setServerResults(null);
    setServerTotal(0);
    setError(null);
    setSourceStates({});
    const srcs = sourcesRef.current;
    const mode: SortMode = srcs.length > 1 ? 'date' : 'uid';
    void (async () => {
      const [lists, folderLists] = await Promise.all([
        Promise.all(srcs.map((s) => accountStore.loadHeaders(s.account.id, s.path))),
        Promise.all(srcs.map((s) => accountStore.loadFolders(s.account.id))),
      ]);
      if (cancelled) return;
      setFoldersByAccount((prev) => {
        const next = { ...prev };
        srcs.forEach((s, i) => {
          if (folderLists[i].length > 0 && !next[s.account.id]) next[s.account.id] = folderLists[i];
        });
        return next;
      });
      setAllHeaders(sortHeaders(lists.flatMap((l, i) => tagHeaders(l, srcs[i].account.id, srcs[i].path)), mode));
      void refreshRef.current();
    })();
    return () => {
      cancelled = true;
    };
  }, [viewKey]);

  // Pastas (e não lidas) de todas as contas, para o menu lateral
  const accountsKey = accounts.map((a) => a.id).join(',');
  useEffect(() => {
    let alive = true;
    for (const a of accountsRef.current) {
      void accountStore.loadFolders(a.id).then((folders) => {
        if (alive && folders.length > 0) setFoldersByAccount((prev) => (prev[a.id] ? prev : { ...prev, [a.id]: folders }));
      });
    }
    return () => {
      alive = false;
    };
  }, [accountsKey]);

  const loadMore = useCallback(async () => {
    if (loadingMoreRef.current || serverRef.current) return;
    const states: Record<string, SourceState> = {};
    for (const s of sourcesRef.current) {
      const st = statesRef.current[s.key];
      if (st) states[s.key] = st;
    }
    const key = nextSourceToLoad(states);
    const s = sourcesRef.current.find((x) => x.key === key);
    const st = key ? statesRef.current[key] : undefined;
    if (!s || !st) return;
    const vk = viewKeyRef.current;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const page = await AnecttaMail.fetchHeaders({ account: s.account, folder: s.path, limit: PAGE_SIZE, beforeUid: st.oldestUid });
      if (viewKeyRef.current !== vk) return;
      applySourcePage(s, page, 'append');
    } catch (err) {
      notify(errorMessage(err, 'Não foi possível carregar mais mensagens.'));
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [applySourcePage, notify]);

  /** Busca no servidor (em todas as contas, na Caixa unificada). */
  const searchServer = useCallback(
    async (search: ServerSearch) => {
      const srcs = sourcesRef.current;
      const vk = viewKeyRef.current;
      if (srcs.length === 0) return;
      setServerSearching(true);
      try {
        let found: MessageHeader[] = [];
        let total = 0;
        const errors: string[] = [];
        for (const s of srcs) {
          try {
            const page = await AnecttaMail.searchHeaders({ account: s.account, folder: s.path, ...search, limit: SEARCH_LIMIT });
            total += page.total;
            found = found.concat(tagHeaders(page.messages, s.account.id, s.path));
          } catch (err) {
            errors.push(srcs.length > 1 ? `${s.account.email}: ${errorMessage(err)}` : errorMessage(err, 'Não foi possível buscar no servidor.'));
          }
        }
        if (viewKeyRef.current !== vk) return;
        if (errors.length > 0 && found.length === 0 && errors.length === srcs.length) {
          notify(errors[0]);
          return;
        }
        const known = new Map(headersRef.current.map((h) => [msgKey(h), h.snippet]));
        setServerResults(sortHeaders(found.map((m) => (m.snippet ? m : { ...m, snippet: known.get(msgKey(m)) })), sortModeRef.current));
        setServerTotal(total);
        if (errors.length > 0) notify(`Busca incompleta: ${errors.join('; ')}`);
      } finally {
        setServerSearching(false);
      }
    },
    [notify]
  );

  // ------------------------------------------------------------ pastas e ações

  const foldersFor = useCallback((accountId: string | undefined) => (accountId ? foldersByAccount[accountId] || [] : []), [foldersByAccount]);

  const folderByRole = useCallback(
    (role: FolderRole, accountId?: string) => {
      const id = accountId ?? (view?.kind === 'folder' ? view.accountId : undefined);
      return id ? foldersByAccount[id]?.find((f) => f.role === role)?.path : undefined;
    },
    [foldersByAccount, view]
  );

  /** A mensagem pode ser arquivada (a conta dela tem pasta de arquivo e ela não está lá). */
  const canArchiveFor = useCallback(
    (h: Pick<MessageHeader, 'accountId' | 'folder'>) => {
      const archive = folderByRole('archive', h.accountId);
      return Boolean(archive) && archive !== h.folder;
    },
    [folderByRole]
  );

  const patchHeader = useCallback(
    (key: string, patch: Partial<MessageHeader>) => applyBoth((prev) => prev.map((h) => (msgKey(h) === key ? { ...h, ...patch } : h))),
    [applyBoth]
  );

  /** Marca lida/não lida e/ou estrela: muda a tela na hora e volta atrás se o servidor recusar. */
  const setFlagsMany = useCallback(
    async (list: MessageHeader[], change: { seen?: boolean; flagged?: boolean }, failMsg: string) => {
      const targets = list.filter(
        (h) =>
          (change.seen !== undefined && h.seen !== change.seen) || (change.flagged !== undefined && h.flagged !== change.flagged)
      );
      if (targets.length === 0) return;
      const before = new Map(targets.map((h) => [msgKey(h), { seen: h.seen, flagged: h.flagged }]));
      applyBoth((prev) => prev.map((h) => (before.has(msgKey(h)) ? { ...h, ...change } : h)));
      for (const g of groupBySource(targets)) {
        const account = accountById(g.accountId);
        if (!account) continue;
        try {
          await AnecttaMail.setFlags({ account, folder: g.folder, uids: g.items.map((h) => h.uid), ...change });
        } catch (err) {
          const keys = new Set(g.items.map(msgKey));
          applyBoth((prev) => prev.map((h) => (keys.has(msgKey(h)) ? { ...h, ...before.get(msgKey(h)) } : h)));
          notify(errorMessage(err, failMsg));
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [applyBoth, notify]
  );

  const setSeenMany = useCallback(
    (list: MessageHeader[], seen: boolean) => setFlagsMany(list, { seen }, 'Não foi possível marcar as mensagens.'),
    [setFlagsMany]
  );

  const setFlaggedMany = useCallback(
    (list: MessageHeader[], flagged: boolean) => setFlagsMany(list, { flagged }, 'Não foi possível marcar a estrela.'),
    [setFlagsMany]
  );

  const archiveMany = useCallback(
    (list: MessageHeader[]) => {
      const missing = new Set<string>();
      const { scheduled } = removeDeferred(
        list,
        (accountId, folder) => {
          const target = folderByRole('archive', accountId);
          if (!target) {
            missing.add(accountId);
            return null;
          }
          return target === folder ? null : { kind: 'move', target };
        },
        (n) =>
          plural(n, 'Mensagem arquivada.', '{n} mensagens arquivadas.') +
          (missing.size > 0 ? ' Algumas ficaram: a conta delas não tem pasta de arquivo.' : ''),
        'Não foi possível arquivar.'
      );
      if (scheduled === 0 && missing.size > 0) notify('Esta conta não tem uma pasta de arquivo no servidor.');
    },
    [folderByRole, notify, removeDeferred]
  );

  const removeMany = useCallback(
    (list: MessageHeader[]) => {
      removeDeferred(
        list,
        (accountId, folder) => {
          const trash = folderByRole('trash', accountId);
          return { kind: 'delete', target: trash, permanent: !trash || trash === folder };
        },
        (n, permanent) =>
          permanent === n
            ? plural(n, 'Mensagem excluída definitivamente.', '{n} mensagens excluídas definitivamente.')
            : plural(n, 'Mensagem movida para a Lixeira.', '{n} mensagens movidas para a Lixeira.'),
        'Não foi possível excluir.'
      );
    },
    [folderByRole, removeDeferred]
  );

  /** Mover para uma pasta (as mensagens são de uma conta só: a seleção garante). */
  const moveMany = useCallback(
    (list: MessageHeader[], toPath: string) => {
      if (!toPath || list.length === 0) return;
      const accountId = list[0].accountId;
      const label = folderLabel(
        foldersFor(accountId).find((f) => f.path === toPath) || { role: 'other' as const, name: toPath, path: toPath }
      );
      removeDeferred(
        list.filter((h) => h.accountId === accountId),
        (_id, folder) => (folder === toPath ? null : { kind: 'move', target: toPath }),
        (n) => plural(n, `Mensagem movida para ${label}.`, `{n} mensagens movidas para ${label}.`),
        'Não foi possível mover.'
      );
    },
    [foldersFor, removeDeferred]
  );

  // ------------------------------------------------------------ o que a tela mostra

  const cutoff = sources.length > 1 ? unifiedCutoff(sources.map((s) => sourceStates[s.key]).filter(Boolean)) : null;
  const headers = useMemo(() => applyCutoff(allHeaders, cutoff), [allHeaders, cutoff]);
  const hasMore = sources.some((s) => sourceStates[s.key]?.hasMore);
  const folderPath = view?.kind === 'folder' ? view.path : 'INBOX';
  const currentFolder =
    view?.kind === 'folder' ? foldersFor(view.accountId).find((f) => f.path === view.path) : undefined;

  return {
    unified,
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
    foldersFor,
    folderByRole,
    canArchiveFor,
  };
}
