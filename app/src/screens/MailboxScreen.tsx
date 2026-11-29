import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Bell,
  Check,
  CheckCheck,
  FolderInput,
  Layers,
  Mail,
  MailOpen,
  Menu,
  Paperclip,
  PenSquare,
  Plus,
  RefreshCw,
  Search,
  Server,
  Settings,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import logoImg from '@/assets/logo.png';
import { Avatar, FOLDER_VISUAL, FolderSheet, Spinner, folderLabel } from '@/components/ui';
import { SwipeRow, type SwipeVisual } from '@/components/SwipeRow';
import { useBackHandler } from '@/hooks/useBackHandler';
import { isDemoMode } from '@/native/anecttaMail';
import type { MailAccount, MailFolderInfo, MessageHeader, ServerSearch } from '@/types/mail';
import { QUICK_FILTERS, filterHeaders, serverSearchFor, type QuickFilter } from '@/utils/filters';
import { displayName, formatListDate } from '@/utils/format';
import { msgKey } from '@/utils/mailboxModel';
import type { AppPrefs } from '@/utils/prefs';
import { effectiveSwipe, type EffectiveSwipe } from '@/utils/swipe';
import { groupConversations, participantsLabel, singleConversation } from '@/utils/threads';

interface Props {
  accounts: MailAccount[];
  /** Conta ativa (a das pastas no menu e a usada ao escrever um e-mail novo). */
  account: MailAccount;
  /** Caixa unificada: a Entrada de todas as contas juntas. */
  unified: boolean;
  /** Pastas da conta ativa (menu lateral). */
  drawerFolders: MailFolderInfo[];
  foldersFor: (accountId: string | undefined) => MailFolderInfo[];
  /** Não lidas da Caixa de Entrada de cada conta (menu lateral). */
  unreadByAccount: Record<string, number>;
  /** Cor de cada conta (só na Caixa unificada). */
  accountColorOf: (accountId: string | undefined) => string | undefined;
  currentFolder?: MailFolderInfo;
  folderPath: string;
  headers: MessageHeader[];
  hasMore: boolean;
  refreshing: boolean;
  loadingMore: boolean;
  error: string | null;
  serverResults: MessageHeader[] | null;
  serverTotal: number;
  serverSearching: boolean;
  prefs: AppPrefs;
  /** A conta da mensagem tem pasta de arquivo e a mensagem não está nela. */
  canArchiveFor: (h: MessageHeader) => boolean;
  onRefresh: () => void;
  onLoadMore: () => void;
  onServerSearch: (search: ServerSearch) => void;
  onClearServerResults: () => void;
  onSelectFolder: (path: string) => void;
  onSelectAccount: (id: string) => void;
  onSelectUnified: () => void;
  onAddAccount: () => void;
  onOpenSettings: () => void;
  /** Abre a mensagem (com as demais da conversa dela na lista). */
  onOpen: (h: MessageHeader, conversation: MessageHeader[]) => void;
  /** E-mails das suas contas (para mostrar "Você" nas conversas). */
  myEmails: string[];
  onCompose: () => void;
  onSetSeen: (list: MessageHeader[], seen: boolean) => void;
  onSetFlagged: (list: MessageHeader[], flagged: boolean) => void;
  onArchive: (list: MessageHeader[]) => void;
  onDelete: (list: MessageHeader[]) => void;
  onMove: (list: MessageHeader[], toFolder: string) => void;
  /** Convite (uma vez) para ligar os avisos de e-mail novo. */
  showNotifyPrompt: boolean;
  onEnableNotify: () => void;
  onDismissNotifyPrompt: () => void;
}

function swipeVisual(eff: EffectiveSwipe, h: MessageHeader): SwipeVisual {
  switch (eff.action) {
    case 'archive':
      return { label: eff.label, icon: Archive, bg: 'bg-teal-600' };
    case 'delete':
      return { label: eff.label, icon: Trash2, bg: 'bg-rose-600' };
    case 'read':
      return { label: eff.label, icon: h.seen ? Mail : MailOpen, bg: 'bg-sky-600' };
    default:
      return { label: eff.label, icon: Star, bg: 'bg-amber-500' };
  }
}

export const MailboxScreen: React.FC<Props> = (p) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<QuickFilter>('all');
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [moveOpen, setMoveOpen] = useState(false);

  const isSentLike = !p.unified && (p.currentFolder?.role === 'sent' || p.currentFolder?.role === 'drafts');
  const inTrash = !p.unified && p.currentFolder?.role === 'trash';
  const activeQuery = searchOpen ? query : '';
  const filtering = filter !== 'all' || activeQuery.trim() !== '';
  const serverSearch = serverSearchFor(filter, activeQuery);

  const source = p.serverResults ?? p.headers;
  // A busca no servidor já procurou o texto (inclusive no corpo); aqui só os filtros rápidos.
  const visible = useMemo(
    () => filterHeaders(source, filter, p.serverResults ? '' : activeQuery),
    [source, filter, activeQuery, p.serverResults]
  );
  // Conversas: uma linha por troca de mensagens (ou uma por mensagem, se desligado)
  const convs = useMemo(
    () => (p.prefs.conversations ? groupConversations(visible) : visible.map(singleConversation)),
    [visible, p.prefs.conversations]
  );
  const selectedList = useMemo(() => visible.filter((h) => selected.has(msgKey(h))), [visible, selected]);
  const selectionMode = selected.size > 0;
  const selectedCount = convs.filter((c) => c.messages.some((m) => selected.has(msgKey(m)))).length;
  // "Mover" só faz sentido com mensagens de uma conta só (as pastas são de cada conta)
  const selectionAccounts = new Set(selectedList.map((h) => h.accountId));
  const moveAccountId = selectionAccounts.size === 1 ? selectedList[0]?.accountId : undefined;

  const clearSelection = () => setSelected(new Set());

  // Trocar de pasta, de conta ou para a Caixa unificada limpa a seleção
  useEffect(() => {
    setSelected(new Set());
  }, [p.folderPath, p.account.id, p.unified]);

  // Mensagens que saíram da lista saem também da seleção
  useEffect(() => {
    setSelected((prev) => {
      if (prev.size === 0) return prev;
      const still = new Set(visible.map(msgKey).filter((k) => prev.has(k)));
      return still.size === prev.size ? prev : still;
    });
  }, [visible]);

  // Mudou a busca ou o filtro: o resultado anterior do servidor não vale mais
  const clearServerRef = useRef(p.onClearServerResults);
  clearServerRef.current = p.onClearServerResults;
  const hasServerResults = p.serverResults !== null;
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    if (hasServerResults) clearServerRef.current();
  }, [activeQuery, filter]); // eslint-disable-line react-hooks/exhaustive-deps

  // Rolagem infinita: carrega as mais antigas ao chegar perto do fim da lista
  const autoLoad = p.hasMore && !p.serverResults && !filtering;
  const sentinelRef = useRef<HTMLLIElement>(null);
  const loadMoreRef = useRef(p.onLoadMore);
  loadMoreRef.current = p.onLoadMore;
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !autoLoad || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) loadMoreRef.current();
      },
      { root: el.closest('main'), rootMargin: '400px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
    // loadingMore: na Caixa unificada, uma carga pode não trazer nada visível ainda; observa de novo
  }, [autoLoad, visible.length, p.loadingMore]);

  useBackHandler(searchOpen, () => {
    setSearchOpen(false);
    setQuery('');
  });
  useBackHandler(selectionMode, clearSelection);
  useBackHandler(drawerOpen, () => setDrawerOpen(false));
  useBackHandler(moveOpen, () => setMoveOpen(false));

  const toggleMany = (keys: string[]) =>
    setSelected((prev) => {
      const next = new Set(prev);
      const all = keys.every((k) => next.has(k));
      keys.forEach((k) => (all ? next.delete(k) : next.add(k)));
      return next;
    });

  /** Gesto numa linha (uma mensagem ou a conversa inteira). */
  const runSwipe = (eff: EffectiveSwipe | null, list: MessageHeader[], unread: boolean, flagged: boolean) => {
    if (!eff) return;
    if (eff.action === 'archive') p.onArchive(list);
    else if (eff.action === 'delete') p.onDelete(list);
    else if (eff.action === 'read') p.onSetSeen(list, unread);
    else p.onSetFlagged(list, !flagged);
  };

  const batch = (fn: (list: MessageHeader[]) => void) => {
    if (selectedList.length === 0) return;
    fn(selectedList);
    clearSelection();
  };

  const anyUnread = selectedList.some((h) => !h.seen);
  const anyUnflagged = selectedList.some((h) => !h.flagged);
  const anyArchivable = selectedList.some(p.canArchiveFor);
  const title = p.unified ? 'Caixa unificada' : folderLabel(p.currentFolder || { role: 'inbox', name: 'INBOX', path: 'INBOX' });
  const subtitle = p.unified ? `${p.accounts.length} contas` : p.account.email;
  const unifiedUnread = Object.values(p.unreadByAccount).reduce((s, n) => s + n, 0);
  const iconBtn = 'p-2.5 rounded-xl text-text-secondary active:bg-bg-hover disabled:opacity-40';

  const serverButton = serverSearch && !p.serverResults && (
    <button
      type="button"
      onClick={() => p.onServerSearch(serverSearch)}
      disabled={p.serverSearching}
      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-accent-soft border border-border-subtle text-sm font-semibold text-brand-300"
    >
      {p.serverSearching ? <Spinner className="w-4 h-4" /> : <Server className="w-4 h-4" />}
      <span>{p.serverSearching ? 'Buscando no servidor...' : 'Buscar no servidor'}</span>
    </button>
  );

  return (
    <div className="h-full flex flex-col bg-bg-app text-text-primary safe-top safe-bottom">
      <header className="px-2 pt-2 pb-1 bg-bg-sidebar border-b border-border-subtle">
        {selectionMode ? (
          <div className="flex items-center gap-0.5">
            <button type="button" onClick={clearSelection} className={iconBtn} aria-label="Cancelar seleção">
              <X className="w-5 h-5" />
            </button>
            <span className="flex-1 px-1 text-base font-bold">{selectedCount}</span>
            <button
              type="button"
              onClick={() => batch((l) => p.onSetSeen(l, anyUnread))}
              className={iconBtn}
              aria-label={anyUnread ? 'Marcar como lidas' : 'Marcar como não lidas'}
            >
              {anyUnread ? <MailOpen className="w-5 h-5" /> : <Mail className="w-5 h-5" />}
            </button>
            <button
              type="button"
              onClick={() => batch((l) => p.onSetFlagged(l, anyUnflagged))}
              className={iconBtn}
              aria-label={anyUnflagged ? 'Marcar com estrela' : 'Remover estrela'}
            >
              <Star className={`w-5 h-5 ${anyUnflagged ? '' : 'text-amber-400 fill-amber-400'}`} />
            </button>
            {anyArchivable && (
              <button type="button" onClick={() => batch(p.onArchive)} className={iconBtn} aria-label="Arquivar">
                <Archive className="w-5 h-5 text-teal-400" />
              </button>
            )}
            <button type="button" onClick={() => batch(p.onDelete)} className={iconBtn} aria-label="Excluir">
              <Trash2 className="w-5 h-5 text-rose-400" />
            </button>
            <button
              type="button"
              onClick={() => setMoveOpen(true)}
              disabled={!moveAccountId}
              className={iconBtn}
              aria-label={moveAccountId ? 'Mover para outra pasta' : 'Mover: escolha mensagens de uma conta só'}
            >
              <FolderInput className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => setSelected(new Set(visible.map(msgKey)))}
              className={iconBtn}
              aria-label="Selecionar todas"
            >
              <CheckCheck className="w-5 h-5" />
            </button>
          </div>
        ) : searchOpen ? (
          <div className="flex items-center gap-1 px-1">
            <Search className="w-4 h-4 text-text-muted ml-2" />
            <input
              autoFocus
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && serverSearch) p.onServerSearch(serverSearch);
              }}
              placeholder={`Buscar em ${title}`}
              className="flex-1 bg-transparent px-2 py-2.5 text-[15px] focus:outline-none placeholder:text-text-muted"
            />
            <button
              type="button"
              onClick={() => {
                setSearchOpen(false);
                setQuery('');
              }}
              className="p-2.5 text-text-secondary"
              aria-label="Fechar busca"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => setDrawerOpen(true)} className={iconBtn} aria-label="Menu">
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex-1 min-w-0 px-1">
              <h1 className="text-base font-bold truncate leading-tight">{title}</h1>
              <p className="text-[11px] text-text-muted truncate">{subtitle}</p>
            </div>
            <button type="button" onClick={() => setSearchOpen(true)} className={iconBtn} aria-label="Buscar">
              <Search className="w-5 h-5" />
            </button>
            <button type="button" onClick={p.onRefresh} disabled={p.refreshing} className={iconBtn} aria-label="Atualizar">
              <RefreshCw className={`w-5 h-5 ${p.refreshing ? 'animate-spin text-accent' : ''}`} />
            </button>
          </div>
        )}

        {!selectionMode && (
          <div className="flex gap-2 px-1 pt-1.5 pb-1.5 overflow-x-auto no-scrollbar" role="tablist" aria-label="Filtros">
            {QUICK_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={filter === f.id}
                onClick={() => setFilter(f.id)}
                className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border ${
                  filter === f.id
                    ? 'bg-accent text-white border-transparent'
                    : 'bg-bg-surface text-text-secondary border-border-subtle'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}
        {isDemoMode && !selectionMode && (
          <p className="mx-2 mb-1 text-[11px] text-amber-300/90">Modo demonstração — no celular a conexão é real.</p>
        )}
      </header>

      {p.error && (
        <button
          type="button"
          onClick={p.onRefresh}
          className="mx-3 mt-3 px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-left text-xs text-rose-200"
        >
          {p.error} <span className="underline">Tentar de novo</span>
        </button>
      )}

      {p.showNotifyPrompt && !selectionMode && (
        <div className="mx-3 mt-2 px-3.5 py-3 rounded-xl bg-accent-soft border border-border-subtle text-xs space-y-2">
          <p className="flex items-start gap-2">
            <Bell className="w-4 h-4 text-brand-400 shrink-0 mt-0.5" />
            <span>
              <strong className="text-sm">Avisar quando chegar e-mail?</strong>
              <br />O celular confere sozinho, mesmo com o app fechado, direto com o seu provedor.
            </span>
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={p.onDismissNotifyPrompt} className="px-3 py-1.5 rounded-lg text-text-secondary">
              Agora não
            </button>
            <button type="button" onClick={p.onEnableNotify} className="px-3 py-1.5 rounded-lg bg-accent text-white font-semibold">
              Ativar avisos
            </button>
          </div>
        </div>
      )}

      {p.serverResults && (
        <div className="mx-3 mt-2 flex items-center gap-2 px-3 py-2 rounded-xl bg-accent-soft border border-border-subtle text-xs">
          <Server className="w-4 h-4 text-brand-400 shrink-0" />
          <span className="flex-1">
            {p.serverTotal > p.serverResults.length
              ? `No servidor: as ${p.serverResults.length} mais recentes de ${p.serverTotal}`
              : `No servidor: ${p.serverTotal} ${p.serverTotal === 1 ? 'mensagem' : 'mensagens'}`}
          </span>
          <button type="button" onClick={p.onClearServerResults} className="px-2 py-1 font-semibold text-brand-300">
            Limpar
          </button>
        </div>
      )}

      <main className="flex-1 overflow-y-auto">
        {visible.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center p-8 text-center text-text-muted">
            {p.refreshing || p.serverSearching ? (
              <>
                <Spinner className="w-7 h-7 text-accent mb-3" />
                <p className="text-sm">{p.serverSearching ? 'Buscando no servidor...' : 'Buscando mensagens no servidor...'}</p>
              </>
            ) : (
              <>
                <img src={logoImg} alt="" className="w-14 h-14 opacity-60 mb-3" />
                <p className="text-base font-bold text-text-primary">{filtering || p.serverResults ? 'Nada encontrado' : 'Tudo pronto por aqui'}</p>
                <p className="text-xs mt-1 max-w-xs">
                  {p.serverResults
                    ? 'O servidor não encontrou mensagens com essa busca nesta pasta.'
                    : filtering
                      ? 'Nenhuma das mensagens já baixadas corresponde. Você pode procurar em todas no servidor.'
                      : 'Nenhuma mensagem nesta pasta.'}
                </p>
                {serverButton && <div className="mt-4">{serverButton}</div>}
              </>
            )}
          </div>
        ) : (
          <ul>
            {convs.map((conv) => {
              const h = conv.latest;
              const count = conv.messages.length;
              const person = isSentLike ? h.to[0] || h.from : h.from;
              const keys = conv.messages.map(msgKey);
              const isSelected = keys.every((k) => selected.has(k));
              const unread = conv.unread > 0;
              const ctx = {
                canArchive: conv.messages.some(p.canArchiveFor),
                inTrash,
                seen: !unread,
                flagged: conv.flagged,
              };
              const color = p.unified ? p.accountColorOf(h.accountId) : undefined;
              const right = effectiveSwipe(p.prefs.swipeRight, ctx);
              const left = effectiveSwipe(p.prefs.swipeLeft, ctx);
              const name =
                count > 1
                  ? participantsLabel(conv.messages, p.myEmails)
                  : isSentLike
                    ? `Para: ${displayName(person)}`
                    : displayName(person);
              return (
                <li key={conv.key} className="border-b border-border-subtle">
                  <SwipeRow
                    right={right && swipeVisual(right, { ...h, seen: !unread })}
                    left={left && swipeVisual(left, { ...h, seen: !unread })}
                    removesRight={Boolean(right?.removes)}
                    removesLeft={Boolean(left?.removes)}
                    disabled={selectionMode}
                    selected={isSelected}
                    onSwipe={(side) => runSwipe(side === 'right' ? right : left, conv.messages, unread, conv.flagged)}
                    onLongPress={() =>
                      setSelected((prev) => {
                        const next = new Set(prev);
                        keys.forEach((k) => next.add(k));
                        return next;
                      })
                    }
                    onTap={() => (selectionMode ? toggleMany(keys) : p.onOpen(h, conv.messages))}
                  >
                    <div className="relative flex items-start gap-3 px-4 py-3">
                      {color && (
                        <span
                          aria-hidden
                          className="absolute left-0 top-2.5 bottom-2.5 w-1 rounded-r-full"
                          style={{ backgroundColor: color }}
                        />
                      )}
                      {isSelected ? (
                        <div className="w-10 h-10 rounded-full bg-accent text-white flex items-center justify-center shrink-0" aria-hidden>
                          <Check className="w-5 h-5" />
                        </div>
                      ) : (
                        <Avatar address={person} />
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          {unread && <span className="w-2 h-2 rounded-full bg-accent shrink-0" aria-label="Não lida" />}
                          <span className={`min-w-0 truncate text-[15px] ${unread ? 'font-bold' : 'text-text-secondary'}`}>{name}</span>
                          {count > 1 && (
                            <span
                              className="shrink-0 px-1.5 rounded-md border border-border-subtle text-[11px] font-semibold text-text-secondary"
                              aria-label={`${count} mensagens na conversa`}
                            >
                              {count}
                            </span>
                          )}
                          <span className="flex-1" />
                          <span className={`text-[11px] shrink-0 ${unread ? 'text-accent font-semibold' : 'text-text-muted'}`}>
                            {formatListDate(h.date)}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <p className={`flex-1 truncate text-[13px] ${unread ? 'font-semibold' : 'text-text-secondary'}`}>
                            {h.subject || '(sem assunto)'}
                          </p>
                          {conv.hasAttachments && <Paperclip className="w-3.5 h-3.5 text-text-muted shrink-0" aria-label="Com anexo" />}
                          <button
                            type="button"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              // Conversa com estrela: tira de todas; sem estrela: marca a mais nova
                              if (conv.flagged) p.onSetFlagged(conv.messages.filter((m) => m.flagged), false);
                              else p.onSetFlagged([h], true);
                            }}
                            className="p-1 -m-1"
                            aria-label={conv.flagged ? 'Remover estrela' : 'Marcar com estrela'}
                          >
                            <Star className={`w-4 h-4 ${conv.flagged ? 'text-amber-400 fill-amber-400' : 'text-text-muted'}`} />
                          </button>
                        </div>
                        {h.snippet && <p className="truncate text-xs text-text-muted mt-0.5">{h.snippet}</p>}
                      </div>
                    </div>
                  </SwipeRow>
                </li>
              );
            })}
            {autoLoad && (
              <li ref={sentinelRef} className="p-4 flex justify-center text-text-muted" aria-hidden={!p.loadingMore}>
                {p.loadingMore && <Spinner className="w-5 h-5 text-accent" />}
              </li>
            )}
            {!autoLoad && !p.serverResults && (filtering || p.hasMore) && (serverButton || p.hasMore) && (
              <li className="p-4 flex flex-wrap justify-center gap-2">
                {serverButton}
                {p.hasMore && (
                  <button
                    type="button"
                    onClick={p.onLoadMore}
                    disabled={p.loadingMore}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-bg-surface border border-border-subtle text-sm text-text-secondary"
                  >
                    {p.loadingMore && <Spinner className="w-4 h-4" />}
                    <span>{p.loadingMore ? 'Carregando...' : 'Carregar mais mensagens'}</span>
                  </button>
                )}
              </li>
            )}
          </ul>
        )}
      </main>

      {!selectionMode && (
        <button
          type="button"
          onClick={p.onCompose}
          aria-label="Escrever e-mail"
          className="fixed right-5 bottom-6 w-14 h-14 rounded-2xl bg-accent text-white shadow-lg shadow-blue-600/30 flex items-center justify-center active:scale-95 transition"
          style={{ marginBottom: 'env(safe-area-inset-bottom, 0px)' }}
        >
          <PenSquare className="w-6 h-6" />
        </button>
      )}

      {moveOpen && (
        <FolderSheet
          title={selectedList.length === 1 ? 'Mover a mensagem para' : `Mover ${selectedList.length} mensagens para`}
          folders={p.foldersFor(moveAccountId)}
          exclude={selectedList[0]?.folder || p.folderPath}
          onClose={() => setMoveOpen(false)}
          onPick={(path) => {
            setMoveOpen(false);
            batch((l) => p.onMove(l, path));
          }}
        />
      )}

      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex">
          <nav className="w-[84%] max-w-xs h-full bg-bg-sidebar border-r border-border-subtle flex flex-col safe-top safe-bottom">
            <div className="flex items-center gap-2.5 px-4 py-4 border-b border-border-subtle">
              <img src={logoImg} alt="" className="w-8 h-8 object-contain" />
              <div>
                <p className="text-sm font-bold leading-none">Anectta MAIL</p>
                <p className="text-[11px] text-text-muted mt-1">Ágil · Seguro · Conectado</p>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto py-2">
              {p.accounts.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    p.onSelectUnified();
                    setDrawerOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-4 py-3 text-left ${p.unified ? 'bg-accent-soft' : ''}`}
                >
                  <Layers className="w-5 h-5 ml-1 text-brand-400" />
                  <span className={`flex-1 truncate text-sm ${p.unified ? 'font-bold' : 'text-text-secondary'}`}>Caixa unificada</span>
                  {unifiedUnread > 0 && (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-accent-soft text-brand-300">{unifiedUnread}</span>
                  )}
                </button>
              )}
              <p className="px-4 pt-2 pb-1 text-[11px] font-bold uppercase tracking-wider text-text-muted">Contas</p>
              {p.accounts.map((acc) => {
                const active = !p.unified && acc.id === p.account.id;
                const unread = p.unreadByAccount[acc.id] || 0;
                const color = p.accounts.length > 1 ? p.accountColorOf(acc.id) : undefined;
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => {
                      p.onSelectAccount(acc.id);
                      setDrawerOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-4 py-2.5 text-left ${active ? 'bg-accent-soft' : ''}`}
                  >
                    <span className="relative shrink-0">
                      <Avatar address={{ name: acc.displayName, email: acc.email }} size={30} />
                      {color && (
                        <span
                          aria-hidden
                          className="absolute -right-0.5 -bottom-0.5 w-3 h-3 rounded-full border-2 border-[color:var(--bg-sidebar)]"
                          style={{ backgroundColor: color }}
                        />
                      )}
                    </span>
                    <span className={`flex-1 truncate text-sm ${active ? 'font-bold' : 'text-text-secondary'}`}>{acc.email}</span>
                    {unread > 0 && (
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-accent-soft text-brand-300">{unread}</span>
                    )}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  p.onAddAccount();
                }}
                className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-brand-400"
              >
                <Plus className="w-5 h-5 ml-1" />
                <span>Adicionar conta</span>
              </button>

              <p className="px-4 pt-4 pb-1 text-[11px] font-bold uppercase tracking-wider text-text-muted truncate">
                {p.accounts.length > 1 ? `Pastas de ${p.account.email}` : 'Pastas'}
              </p>
              {(p.drawerFolders.length > 0
                ? p.drawerFolders
                : [{ path: 'INBOX', name: 'INBOX', role: 'inbox' as const, total: 0, unread: 0 }]
              ).map((f) => {
                const v = FOLDER_VISUAL[f.role] || FOLDER_VISUAL.other;
                const Icon = v.icon;
                const active = !p.unified && f.path === p.folderPath;
                return (
                  <button
                    key={f.path}
                    type="button"
                    onClick={() => {
                      p.onSelectFolder(f.path);
                      setDrawerOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-4 py-2.5 text-left ${active ? 'bg-accent-soft' : ''}`}
                  >
                    <Icon className={`w-5 h-5 ml-1 ${v.color}`} />
                    <span className={`flex-1 truncate text-sm ${active ? 'font-bold' : 'text-text-secondary'}`}>
                      {folderLabel(f)}
                    </span>
                    {f.unread > 0 && f.role !== 'sent' && f.role !== 'trash' && (
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-accent-soft text-brand-300">
                        {f.unread}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                setDrawerOpen(false);
                p.onOpenSettings();
              }}
              className="flex items-center gap-3 px-5 py-4 border-t border-border-subtle text-sm text-text-secondary"
            >
              <Settings className="w-5 h-5" />
              <span>Configurações</span>
            </button>
          </nav>
          <button type="button" className="flex-1 bg-black/50" aria-label="Fechar menu" onClick={() => setDrawerOpen(false)} />
        </div>
      )}
    </div>
  );
};
