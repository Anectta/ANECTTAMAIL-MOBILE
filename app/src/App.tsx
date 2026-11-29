import React, { useCallback, useEffect, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import logoImg from '@/assets/logo.png';
import { BrandWordmark } from '@/components/BrandLogo';
import { BrandTagline, Snackbar, Spinner, type SnackState } from '@/components/ui';
import { runBackHandler } from '@/hooks/useBackHandler';
import { UNDO_MS, useMailbox, type MailView } from '@/hooks/useMailbox';
import { useOnWifi } from '@/hooks/useOnWifi';
import { useTheme } from '@/hooks/useTheme';
import { AnecttaMail, errorMessage, type NotificationOpened, type NotificationStatus } from '@/native/anecttaMail';
import { accountStore } from '@/services/accountStore';
import { flushLeftovers } from '@/services/pendingActions';
import { prefsStore } from '@/services/prefsStore';
import type { HeaderPage, MailAccount, MessageBody, MessageHeader } from '@/types/mail';
import { buildDraft, emptyDraft, type ComposeDraft, type ComposeMode } from '@/utils/compose';
import { accountColor, msgKey } from '@/utils/mailboxModel';
import {
  DEFAULT_NOTIFY,
  buildNotifyConfig,
  isImportantSender,
  toggleImportant,
  type NotifyAccountExtras,
  type NotifySettings,
} from '@/utils/notify';
import { DEFAULT_PREFS, type AppPrefs } from '@/utils/prefs';
import { DEFAULT_SIGNATURE, type MobileSignature } from '@/utils/signature';
import { readStoredTheme } from '@/utils/theme';
import { ComposeScreen } from '@/screens/ComposeScreen';
import { MailboxScreen } from '@/screens/MailboxScreen';
import { ReaderScreen } from '@/screens/ReaderScreen';
import { SettingsScreen } from '@/screens/SettingsScreen';
import { SetupScreen } from '@/screens/SetupScreen';

type Screen =
  | { name: 'loading' }
  | { name: 'setup'; editing?: MailAccount }
  | { name: 'mailbox' }
  | { name: 'settings' };

/**
 * alloM@il Mobile — cliente de e-mail com conexão direta IMAP/SMTP (sem servidor
 * intermediário): o aparelho conversa direto com o provedor do usuário.
 */
export const App: React.FC = () => {
  const [accounts, setAccounts] = useState<MailAccount[]>([]);
  /** Conta ativa: a das pastas no menu, das Configurações e do "De" de um e-mail novo. */
  const [activeId, setActiveId] = useState<string>('');
  /** O que a lista mostra: uma pasta da conta ativa ou a Caixa unificada. */
  const [view, setView] = useState<MailView | null>(null);
  const [screen, setScreen] = useState<Screen>({ name: 'loading' });
  const [reading, setReading] = useState<MessageHeader | null>(null);
  /** As mensagens da conversa da mensagem aberta que estão na lista (identificadas por conta+pasta+UID). */
  const [readingConv, setReadingConv] = useState<string[]>([]);
  const [draft, setDraft] = useState<ComposeDraft | null>(null);
  const [snack, setSnack] = useState<SnackState | null>(null);
  // O tema vem do aparelho já na abertura (as demais preferências chegam logo depois)
  const [prefs, setPrefs] = useState<AppPrefs>(() => ({ ...DEFAULT_PREFS, theme: readStoredTheme(DEFAULT_PREFS.theme) }));
  /** Assinatura do celular de cada conta. */
  const [signatures, setSignatures] = useState<Record<string, MobileSignature>>({});
  const [trusted, setTrusted] = useState<string[]>([]);
  const [unsubscribed, setUnsubscribed] = useState<Record<string, number>>({});
  const [notifySettings, setNotifySettings] = useState<NotifySettings>(DEFAULT_NOTIFY);
  const [notifyLoaded, setNotifyLoaded] = useState(false);
  const [notifyStatus, setNotifyStatus] = useState<NotificationStatus | null>(null);
  /** Toque num aviso que chegou antes de as contas carregarem. */
  const [pendingOpen, setPendingOpen] = useState<NotificationOpened | null>(null);
  const onWifi = useOnWifi();
  const resolvedTheme = useTheme(prefs.theme);

  const notify = useCallback(
    (message: string) => setSnack({ id: Date.now() + Math.random(), message, duration: 3500 }),
    []
  );
  const offerUndo = useCallback(
    (message: string, undo: () => void) =>
      setSnack({ id: Date.now() + Math.random(), message, actionLabel: 'Desfazer', onAction: undo, duration: UNDO_MS - 300 }),
    []
  );
  const closeSnack = useCallback(() => setSnack(null), []);

  const account = accounts.find((a) => a.id === activeId) || null;
  const signatureFor = useCallback((id: string | undefined) => (id && signatures[id]) || DEFAULT_SIGNATURE, [signatures]);
  const accountColorOf = useCallback(
    (id: string | undefined) => {
      const i = accounts.findIndex((a) => a.id === id);
      return i >= 0 ? accountColor(i) : undefined;
    },
    [accounts]
  );

  // A pessoa está vendo a Caixa de Entrada: esses e-mails não viram aviso, e os avisos somem.
  const onInboxLoaded = useCallback((acc: MailAccount, page: HeaderPage) => {
    const maxUid = page.messages.reduce((m, h) => Math.max(m, h.uid), 0);
    if (maxUid > 0 && page.uidValidity > 0) {
      void AnecttaMail.markInboxSeen({ accountId: acc.id, uidValidity: page.uidValidity, maxUid }).catch(() => undefined);
    }
    void AnecttaMail.clearNotifications({ accountId: acc.id }).catch(() => undefined);
  }, []);

  const mailbox = useMailbox({
    accounts,
    view: screen.name === 'loading' ? null : view,
    notify,
    offerUndo,
    onInboxLoaded,
    onFolderGone: (accountId) => setView({ kind: 'folder', accountId, path: 'INBOX' }),
  });

  // Carrega as contas (migrando as da versão anterior, que guardava a senha sem criptografia).
  useEffect(() => {
    void (async () => {
      let list = await accountStore.loadAccounts();
      if (list.length === 0) {
        list = await accountStore.migrateLegacy();
        if (list.length > 0) await accountStore.saveAccounts(list);
      }
      const [savedActive, unified] = await Promise.all([accountStore.loadActiveId(), prefsStore.loadUnifiedView()]);
      setAccounts(list);
      if (list.length > 0) {
        const active = list.find((a) => a.id === savedActive)?.id || list[0].id;
        setActiveId(active);
        setView(unified && list.length > 1 ? { kind: 'unified' } : { kind: 'folder', accountId: active, path: 'INBOX' });
        setScreen({ name: 'mailbox' });
        // Ações que ficaram esperando o "Desfazer" quando o app foi fechado
        void flushLeftovers(list);
      } else {
        setScreen({ name: 'setup' });
      }
    })();
    void prefsStore.loadPrefs().then(setPrefs);
    void prefsStore.loadTrustedSenders().then(setTrusted);
    void prefsStore.loadUnsubscribed().then(setUnsubscribed);
    void prefsStore.loadNotify().then((n) => {
      setNotifySettings(n);
      setNotifyLoaded(true);
    });
    void AnecttaMail.notificationStatus().then(setNotifyStatus).catch(() => undefined);
    // Anexos baixados ou escolhidos em outra vez que o app esteve aberto: apagados agora
    void AnecttaMail.clearAttachmentCache({ scope: 'all' }).catch(() => undefined);
    // Toque num aviso (o app abre direto na mensagem)
    const handle = AnecttaMail.addListener('notificationOpened', (d) => setPendingOpen(d));
    return () => {
      void handle.then((h) => h.remove());
    };
  }, []);

  // Assinaturas do celular de todas as contas
  const accountsKey = accounts.map((a) => a.id).join(',');
  useEffect(() => {
    let alive = true;
    void Promise.all(accounts.map(async (a) => [a.id, await prefsStore.loadSignature(a.id)] as const)).then((pairs) => {
      if (alive) setSignatures(Object.fromEntries(pairs));
    });
    return () => {
      alive = false;
    };
  }, [accountsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Contas (sem senha), assinaturas e regras vão para o serviço de avisos em segundo plano.
  // Só depois de as preferências carregarem (senão desligaria os avisos a cada abertura).
  const ready = screen.name !== 'loading';
  useEffect(() => {
    if (!ready || !notifyLoaded) return;
    let alive = true;
    void (async () => {
      const extras: NotifyAccountExtras = {};
      for (const a of accounts) {
        const [sig, folders] = await Promise.all([prefsStore.loadSignature(a.id), accountStore.loadFolders(a.id)]);
        extras[a.id] = {
          hasArchive: folders.length === 0 || folders.some((f) => f.role === 'archive'),
          signature: sig.enabled ? sig.text.trim() : '',
        };
      }
      if (!alive) return;
      await AnecttaMail.configureNotifications({ config: buildNotifyConfig(accounts, notifySettings, extras) }).catch(() => undefined);
    })();
    return () => {
      alive = false;
    };
  }, [accounts, notifySettings, notifyLoaded, ready, signatures]);

  const changeNotify = useCallback((next: NotifySettings) => {
    setNotifySettings(next);
    void prefsStore.saveNotify(next);
  }, []);

  /** Liga os avisos (pede a permissão do Android 13+ antes). */
  const enableNotifications = useCallback(
    async (accountIds: string[]) => {
      let status: NotificationStatus;
      try {
        status = await AnecttaMail.requestNotificationPermission();
      } catch (err) {
        notify(errorMessage(err, 'Não foi possível ligar os avisos.'));
        return;
      }
      setNotifyStatus(status);
      if (status.permission !== 'granted') {
        notify('Sem permissão para avisos. Você pode liberar nos ajustes do Android.');
        changeNotify({ ...notifySettings, prompted: true });
        return;
      }
      const enabled = Array.from(new Set([...notifySettings.enabledAccounts, ...accountIds]));
      changeNotify({ ...notifySettings, enabledAccounts: enabled, prompted: true });
      notify('Avisos ligados. O celular vai conferir os e-mails novos sozinho.');
    },
    [changeNotify, notify, notifySettings]
  );

  const setAccountNotify = useCallback(
    (accountId: string, on: boolean) => {
      if (on) void enableNotifications([accountId]);
      else changeNotify({ ...notifySettings, enabledAccounts: notifySettings.enabledAccounts.filter((id) => id !== accountId) });
    },
    [changeNotify, enableNotifications, notifySettings]
  );

  const refreshNotifyStatus = useCallback(() => {
    void AnecttaMail.notificationStatus().then(setNotifyStatus).catch(() => undefined);
  }, []);

  // Volta ao app (ex.: depois de mexer nos ajustes do Android): atualiza a situação dos avisos
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const handle = CapApp.addListener('resume', refreshNotifyStatus);
    return () => {
      void handle.then((h) => h.remove());
    };
  }, [refreshNotifyStatus]);

  // App indo para o segundo plano: a ação que espera o "Desfazer" vai já para o servidor.
  const commitRef = useRef(mailbox.commitPending);
  commitRef.current = mailbox.commitPending;
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') commitRef.current();
    };
    document.addEventListener('visibilitychange', onVisibility);
    let handle: Promise<PluginListenerHandle> | null = null;
    if (Capacitor.isNativePlatform()) handle = CapApp.addListener('pause', () => commitRef.current());
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      void handle?.then((h) => h.remove());
    };
  }, []);

  /** Abre a Caixa de Entrada de uma conta. */
  const selectAccount = useCallback((id: string) => {
    setActiveId(id);
    setView({ kind: 'folder', accountId: id, path: 'INBOX' });
    setReading(null);
    void accountStore.saveActiveId(id);
    void prefsStore.saveUnifiedView(false);
  }, []);

  const selectFolder = useCallback(
    (path: string) => {
      if (!activeId) return;
      setView({ kind: 'folder', accountId: activeId, path });
      setReading(null);
      void prefsStore.saveUnifiedView(false);
    },
    [activeId]
  );

  const selectUnified = useCallback(() => {
    setView({ kind: 'unified' });
    setReading(null);
    void prefsStore.saveUnifiedView(true);
  }, []);

  // Com uma conta só, a Caixa unificada é a própria Entrada dela
  useEffect(() => {
    if (view?.kind === 'unified' && accounts.length < 2 && accounts[0]) {
      setView({ kind: 'folder', accountId: accounts[0].id, path: 'INBOX' });
    }
  }, [view, accounts]);

  // Toque num aviso: abre a conta e a mensagem (assim que as contas estiverem carregadas)
  useEffect(() => {
    if (!pendingOpen || !ready || accounts.length === 0) return;
    const d = pendingOpen;
    setPendingOpen(null);
    const acc = accounts.find((a) => a.id === d.accountId);
    if (!acc) return;
    setDraft(null);
    setScreen({ name: 'mailbox' });
    // Na Caixa unificada a mensagem também aparece; senão, abre a Entrada da conta dela
    if (view?.kind !== 'unified') selectAccount(acc.id);
    if (!d.uid) {
      setReading(null);
      return;
    }
    const folder = d.folder || 'INBOX';
    void AnecttaMail.fetchHeader({ account: acc, folder, uid: d.uid })
      .then(({ header }) => {
        if (header) {
          setReading({ ...header, accountId: acc.id, folder });
          setReadingConv([]);
        }
        else notify('Esta mensagem não está mais na Caixa de Entrada.');
      })
      .catch((err) => notify(errorMessage(err, 'Não foi possível abrir a mensagem.')));
  }, [pendingOpen, ready, accounts, view, notify, selectAccount]);

  const handleSaved = useCallback(
    async (saved: MailAccount, tested = true) => {
      const exists = accounts.some((a) => a.id === saved.id);
      const next = exists ? accounts.map((a) => (a.id === saved.id ? saved : a)) : [...accounts, saved];
      setAccounts(next);
      await accountStore.saveAccounts(next);
      selectAccount(saved.id);
      setScreen({ name: 'mailbox' });
      notify(
        !tested
          ? 'Conta salva sem teste. Se algo não funcionar, ajuste em Configurações.'
          : exists
            ? 'Conta atualizada.'
            : 'Conta conectada!'
      );
      if (exists) void mailbox.refresh();
    },
    [accounts, mailbox, notify, selectAccount]
  );

  const removeAccount = useCallback(async () => {
    if (!account) return;
    await accountStore.removeAccountData(account.id);
    const next = accounts.filter((a) => a.id !== account.id);
    setAccounts(next);
    await accountStore.saveAccounts(next);
    notify('Conta removida deste aparelho.');
    if (next.length > 0) {
      selectAccount(next[0].id);
      setScreen({ name: 'mailbox' });
    } else {
      setActiveId('');
      setView(null);
      setScreen({ name: 'setup' });
    }
  }, [account, accounts, notify, selectAccount]);

  const changePrefs = useCallback((next: AppPrefs) => {
    setPrefs(next);
    void prefsStore.savePrefs(next);
  }, []);

  const changeSignature = useCallback(
    (sig: MobileSignature) => {
      if (!activeId) return;
      setSignatures((prev) => ({ ...prev, [activeId]: sig }));
      void prefsStore.saveSignature(activeId, sig);
    },
    [activeId]
  );

  const applySignatureToAll = useCallback(
    async (sig: MobileSignature) => {
      setSignatures(Object.fromEntries(accounts.map((a) => [a.id, sig])));
      await Promise.all(accounts.map((a) => prefsStore.saveSignature(a.id, sig)));
      notify('Assinatura aplicada em todas as contas deste celular.');
    },
    [accounts, notify]
  );

  const trustSender = useCallback((email: string, trust: boolean) => {
    const key = email.trim().toLowerCase();
    if (!key) return;
    setTrusted((prev) => {
      const next = trust ? [...prev.filter((x) => x !== key), key] : prev.filter((x) => x !== key);
      void prefsStore.saveTrustedSenders(next);
      return next;
    });
  }, []);

  const clearTrusted = useCallback(() => {
    setTrusted([]);
    void prefsStore.saveTrustedSenders([]);
    notify('As imagens voltam a ser bloqueadas para todos os remetentes.');
  }, [notify]);

  const markUnsubscribed = useCallback((email: string) => {
    const key = email.trim().toLowerCase();
    setUnsubscribed((prev) => {
      const next = { ...prev, [key]: Date.now() };
      void prefsStore.saveUnsubscribed(next);
      return next;
    });
  }, []);

  // Mensagem aberta (a versão mais nova dela, da lista) e a conta dela
  const readingKey = reading ? msgKey(reading) : '';
  const currentReading = reading
    ? mailbox.serverResults?.find((h) => msgKey(h) === readingKey) || mailbox.headers.find((h) => msgKey(h) === readingKey) || reading
    : null;
  const readingAccount = (currentReading && accounts.find((a) => a.id === currentReading.accountId)) || account;
  const readingFolder = currentReading?.folder || mailbox.folderPath;
  const myEmails = accounts.map((a) => a.email);

  /** Abre uma mensagem; abrir a conversa deixa as demais dela como lidas (como nos apps de e-mail). */
  const openMessage = useCallback(
    (h: MessageHeader, conversation: MessageHeader[] = []) => {
      setReading(h);
      setReadingConv(conversation.map(msgKey));
      const others = conversation.filter((m) => !m.seen && msgKey(m) !== msgKey(h));
      if (others.length > 0) void mailbox.setSeenMany(others, true);
    },
    [mailbox]
  );

  // Onde procurar a conversa: a pasta aberta, a Entrada, Enviados e Arquivo da conta
  const threadFolders = (() => {
    if (!readingAccount) return [];
    const folders = mailbox.foldersFor(readingAccount.id);
    const byRole = (role: string) => folders.find((f) => f.role === role)?.path;
    return Array.from(
      new Set([readingFolder, byRole('inbox') || 'INBOX', byRole('sent'), byRole('archive')].filter((x): x is string => Boolean(x)))
    );
  })();
  const readingConvMessages = mailbox.headers.filter((h) => readingConv.includes(msgKey(h)));

  const openCompose = useCallback(
    (mode: Exclude<ComposeMode, 'new'>, body: MessageBody | null, lead?: string) => {
      if (!currentReading || !readingAccount) return;
      // A resposta sai da conta que recebeu o e-mail, com a assinatura dela
      setDraft(
        buildDraft(mode, currentReading, body, readingAccount, {
          sig: signatureFor(readingAccount.id),
          lead: lead || '',
          folder: readingFolder,
        })
      );
    },
    [currentReading, readingAccount, readingFolder, signatureFor]
  );

  // Botão Voltar do Android: fecha o que estiver aberto, na ordem certa.
  const stateRef = useRef({ draft, reading, screen, hasAccounts: accounts.length > 0 });
  stateRef.current = { draft, reading, screen, hasAccounts: accounts.length > 0 };
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const handle = CapApp.addListener('backButton', () => {
      const s = stateRef.current;
      // Primeiro o que está por cima de tudo (editor, anexo aberto, folhas de opções)
      if (runBackHandler(true)) return;
      if (s.draft) setDraft(null);
      else if (s.reading) setReading(null);
      else if (runBackHandler()) return;
      else if (s.screen.name === 'settings' || (s.screen.name === 'setup' && s.hasAccounts)) setScreen({ name: 'mailbox' });
      else void CapApp.minimizeApp();
    });
    return () => {
      void handle.then((h) => h.remove());
    };
  }, []);

  const unreadByAccount = Object.fromEntries(
    accounts.map((a) => [a.id, mailbox.foldersFor(a.id).find((f) => f.role === 'inbox')?.unread || 0])
  );

  let content: React.ReactNode;
  if (screen.name === 'loading') {
    // Abertura com a marca (como a tela de abertura do desktop)
    content = (
      <div className="h-full flex flex-col items-center justify-center gap-3 bg-bg-app text-text-primary">
        <img src={logoImg} alt="" className="w-20 h-20 object-contain drop-shadow-[0_0_16px_rgba(0,168,255,0.45)]" />
        <BrandWordmark className="text-[30px]" />
        <BrandTagline />
        <Spinner className="w-6 h-6 mt-4 text-accent" />
      </div>
    );
  } else if (screen.name === 'setup' || !account) {
    content = (
      <SetupScreen
        key={screen.name === 'setup' ? screen.editing?.id || 'new' : 'new'}
        existing={screen.name === 'setup' ? screen.editing : undefined}
        canCancel={accounts.length > 0}
        onCancel={() =>
          setScreen(screen.name === 'setup' && screen.editing ? { name: 'settings' } : { name: 'mailbox' })
        }
        onSaved={(a, info) => void handleSaved(a, info.tested)}
      />
    );
  } else if (screen.name === 'settings') {
    content = (
      <SettingsScreen
        account={account}
        accountCount={accounts.length}
        prefs={prefs}
        resolvedTheme={resolvedTheme}
        signature={signatureFor(account.id)}
        trustedCount={trusted.length}
        onChangePrefs={changePrefs}
        onChangeSignature={changeSignature}
        onApplySignatureToAll={(sig) => void applySignatureToAll(sig)}
        onClearTrusted={clearTrusted}
        notify={notifySettings}
        notifyStatus={notifyStatus}
        onChangeNotify={changeNotify}
        onToggleAccountNotify={(on) => setAccountNotify(account.id, on)}
        onOpenBatterySettings={() =>
          void AnecttaMail.openBatterySettings().catch((err) => notify(errorMessage(err, 'Não foi possível abrir os ajustes.')))
        }
        onOpenNotificationSettings={() =>
          void AnecttaMail.openNotificationSettings().catch((err) => notify(errorMessage(err, 'Não foi possível abrir os ajustes.')))
        }
        onCheckNow={() => {
          void AnecttaMail.checkNow()
            .then(() => {
              notify('Verificando os e-mails novos...');
              setTimeout(refreshNotifyStatus, 8000);
            })
            .catch(() => undefined);
        }}
        onBack={() => setScreen({ name: 'mailbox' })}
        onEdit={() => setScreen({ name: 'setup', editing: account })}
        onRemove={() => void removeAccount()}
      />
    );
  } else {
    const senderEmail = currentReading?.from.email.trim().toLowerCase() || '';
    const senderTrusted = Boolean(senderEmail) && trusted.includes(senderEmail);
    content = (
      <>
        {/* A lista continua montada por baixo da leitura: ao voltar, a posição e a busca continuam iguais */}
        <MailboxScreen
          accounts={accounts}
          account={account}
          unified={mailbox.unified}
          drawerFolders={mailbox.foldersFor(account.id)}
          foldersFor={mailbox.foldersFor}
          unreadByAccount={unreadByAccount}
          accountColorOf={accountColorOf}
          currentFolder={mailbox.currentFolder}
          folderPath={mailbox.folderPath}
          headers={mailbox.headers}
          hasMore={mailbox.hasMore}
          refreshing={mailbox.refreshing}
          loadingMore={mailbox.loadingMore}
          error={mailbox.error}
          serverResults={mailbox.serverResults}
          serverTotal={mailbox.serverTotal}
          serverSearching={mailbox.serverSearching}
          prefs={prefs}
          canArchiveFor={mailbox.canArchiveFor}
          onRefresh={() => void mailbox.refresh()}
          onLoadMore={() => void mailbox.loadMore()}
          onServerSearch={(s) => void mailbox.searchServer(s)}
          onClearServerResults={mailbox.clearServerResults}
          onSelectFolder={selectFolder}
          onSelectAccount={selectAccount}
          onSelectUnified={selectUnified}
          onAddAccount={() => setScreen({ name: 'setup' })}
          onOpenSettings={() => setScreen({ name: 'settings' })}
          onOpen={openMessage}
          myEmails={myEmails}
          onCompose={() => setDraft({ ...emptyDraft(signatureFor(account.id)), accountId: account.id })}
          onSetSeen={(list, seen) => void mailbox.setSeenMany(list, seen)}
          onSetFlagged={(list, flagged) => void mailbox.setFlaggedMany(list, flagged)}
          onArchive={mailbox.archiveMany}
          onDelete={mailbox.removeMany}
          onMove={mailbox.moveMany}
          showNotifyPrompt={notifyLoaded && !notifySettings.prompted && notifySettings.enabledAccounts.length === 0}
          onEnableNotify={() => void enableNotifications(accounts.map((a) => a.id))}
          onDismissNotifyPrompt={() => changeNotify({ ...notifySettings, prompted: true })}
        />
        {currentReading && readingAccount && (
          <div className="fixed inset-0 z-40">
            <ReaderScreen
              account={readingAccount}
              folderPath={readingFolder}
              folderRole={mailbox.foldersFor(readingAccount.id).find((f) => f.path === readingFolder)?.role}
              header={currentReading}
              canArchive={mailbox.canArchiveFor(currentReading)}
              signature={signatureFor(readingAccount.id)}
              autoImages={senderTrusted || (prefs.imagesOnWifi && onWifi)}
              senderTrusted={senderTrusted}
              onTrustSender={(trust) => trustSender(currentReading.from.email, trust)}
              unsubscribedAt={unsubscribed[senderEmail]}
              onUnsubscribed={() => markUnsubscribed(currentReading.from.email)}
              darkEmails={resolvedTheme === 'dark' && prefs.smartDarkEmails}
              onWifi={onWifi}
              senderImportant={isImportantSender(currentReading.from.email, notifySettings.important)}
              onToggleImportant={() => {
                const on = !isImportantSender(currentReading.from.email, notifySettings.important);
                changeNotify({ ...notifySettings, important: toggleImportant(notifySettings.important, currentReading.from.email, on) });
                notify(
                  on
                    ? `${currentReading.from.email} agora é um remetente importante: os avisos dele aparecem em destaque.`
                    : `${currentReading.from.email} não é mais um remetente importante.`
                );
              }}
              accountTag={
                accounts.length > 1 ? { email: readingAccount.email, color: accountColorOf(readingAccount.id) } : undefined
              }
              conversation={prefs.conversations ? { listMessages: readingConvMessages, folders: threadFolders } : undefined}
              myEmails={myEmails}
              onOpenMessage={(m) => openMessage(m)}
              onThreadMessageRead={(m) => mailbox.patchHeader(msgKey(m), { seen: true })}
              notify={notify}
              onBack={() => setReading(null)}
              onLoaded={(_uid, patch) => mailbox.patchHeader(readingKey, patch)}
              onToggleFlag={(h) => void mailbox.toggleFlag(h)}
              onMarkUnread={(h) => {
                void mailbox.setSeen(h, false);
                setReading(null);
              }}
              onArchive={(h) => {
                setReading(null);
                mailbox.archive(h);
              }}
              onDelete={(h) => {
                setReading(null);
                mailbox.remove(h);
              }}
              onCompose={openCompose}
              onMailto={(address) =>
                setDraft({ ...emptyDraft(signatureFor(readingAccount.id)), accountId: readingAccount.id, to: address })
              }
            />
          </div>
        )}
      </>
    );
  }

  const draftAccount = draft ? accounts.find((a) => a.id === draft.accountId) || account : null;

  return (
    <>
      {content}
      {draft && draftAccount && (
        <ComposeScreen
          account={draftAccount}
          accounts={accounts}
          signatureFor={signatureFor}
          draft={draft}
          onClose={() => setDraft(null)}
          onSent={(savedToSent) => {
            setDraft(null);
            notify(savedToSent ? 'E-mail enviado.' : 'E-mail enviado (o servidor guarda a cópia em Enviados).');
            if (mailbox.currentFolder?.role === 'sent') void mailbox.refresh();
          }}
        />
      )}
      <Snackbar snack={snack} onClose={closeSnack} bottom={currentReading && screen.name === 'mailbox' ? 150 : 96} />
    </>
  );
};
