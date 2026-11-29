import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Browser } from '@capacitor/browser';
import { CapacitorHttp } from '@capacitor/core';
import {
  Archive,
  ArrowLeft,
  Bell,
  BellRing,
  ChevronRight,
  Forward,
  ImageOff,
  Mail,
  MailX,
  Maximize2,
  Paperclip,
  Reply,
  ReplyAll,
  Send,
  Share2,
  ShieldCheck,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { AttachmentViewer, type ViewerFile } from '@/components/AttachmentViewer';
import { Avatar, Spinner } from '@/components/ui';
import { AnecttaMail, errorMessage, isDemoMode } from '@/native/anecttaMail';
import { cleanEmailText, stripQuotedText } from '@/shared/astro/textClean';
import { adaptHtmlForDark, isSimpleEmailHtml } from '@/shared/smartDarkEmail';
import { msgKey } from '@/utils/mailboxModel';
import { HIDE_QUOTES_CSS, hasHtmlQuote, mergeThread, sameMessage, threadSearchIds } from '@/utils/threads';
import type { AttachmentInfo, FolderRole, MailAccount, MessageBody, MessageHeader } from '@/types/mail';
import { buildQuickReply, replyGoesElsewhere, replyTarget, type ComposeMode } from '@/utils/compose';
import { LARGE_DOWNLOAD_BYTES, fileType, isViewable } from '@/utils/files';
import { displayName, formatAddressList, formatFullDate, formatListDate, formatSize, makeSnippet } from '@/utils/format';
import { htmlToText, sanitizeEmailHtml } from '@/utils/html';
import { signatureBlock, type MobileSignature } from '@/utils/signature';
import { DARK_EMAIL_BG } from '@/utils/theme';
import { parseListUnsubscribe } from '@/utils/unsubscribe';

interface Props {
  account: MailAccount;
  folderPath: string;
  folderRole?: FolderRole;
  header: MessageHeader;
  canArchive: boolean;
  signature: MobileSignature;
  /** Imagens liberadas sem perguntar (remetente confiável ou Wi-Fi, conforme as preferências). */
  autoImages: boolean;
  senderTrusted: boolean;
  onTrustSender: (trust: boolean) => void;
  /** Quando a pessoa já pediu o cancelamento da inscrição deste remetente. */
  unsubscribedAt?: number;
  onUnsubscribed: () => void;
  /** Tema escuro com o modo escuro inteligente ligado: e-mails simples aparecem na cor do tema. */
  darkEmails: boolean;
  /** Conectado por Wi-Fi (anexos grandes fora do Wi-Fi pedem confirmação). */
  onWifi: boolean;
  /** Remetente na lista de importantes dos avisos. */
  senderImportant: boolean;
  onToggleImportant: () => void;
  /** Com mais de uma conta: qual recebeu este e-mail (e a cor dela). */
  accountTag?: { email: string; color?: string };
  /** Conversa: as mensagens dela que já estão na lista e as pastas onde procurar as outras. */
  conversation?: { listMessages: MessageHeader[]; folders: string[] };
  /** E-mails das suas contas (as suas mensagens aparecem como "Você"). */
  myEmails: string[];
  /** Abre outra mensagem da conversa por inteiro. */
  onOpenMessage: (h: MessageHeader) => void;
  /** Uma mensagem da conversa foi aberta (fica lida). */
  onThreadMessageRead: (h: MessageHeader) => void;
  notify: (msg: string) => void;
  onBack: () => void;
  onLoaded: (uid: number, patch: Partial<MessageHeader>) => void;
  onToggleFlag: (h: MessageHeader) => void;
  onMarkUnread: (h: MessageHeader) => void;
  onArchive: (h: MessageHeader) => void;
  onDelete: (h: MessageHeader) => void;
  /** Abre o editor completo; `lead` é o texto já digitado na resposta rápida. */
  onCompose: (mode: Exclude<ComposeMode, 'new'>, body: MessageBody | null, lead?: string) => void;
  onMailto: (address: string) => void;
}

/** Estilo base aplicado dentro do quadro do e-mail (fundo claro, como a maioria dos e-mails espera). */
const FRAME_STYLE = `
  <style>
    html, body { margin: 0; padding: 0; background: #ffffff; color: #111827; }
    body { padding: 14px; font: 15px/1.5 -apple-system, Roboto, 'Segoe UI', sans-serif; overflow-wrap: anywhere; }
    img { max-width: 100% !important; height: auto !important; }
    img:not([src]) { display: none; }
    table { max-width: 100% !important; }
    pre { white-space: pre-wrap; }
    a { color: #2563eb; }
  </style>`;

/** Modo escuro inteligente: o mesmo quadro, na cor do tema escuro (como no Anectta MAIL Desktop). */
const FRAME_STYLE_DARK = `
  <style>
    html, body { margin: 0; padding: 0; background: ${DARK_EMAIL_BG}; color: #e5e7eb; }
    body { padding: 14px; font: 15px/1.5 -apple-system, Roboto, 'Segoe UI', sans-serif; overflow-wrap: anywhere; }
    img { max-width: 100% !important; height: auto !important; }
    img:not([src]) { display: none; }
    table { max-width: 100% !important; }
    pre { white-space: pre-wrap; }
    a { color: #7dd3fc; }
  </style>`;

const QUICK_REPLY_MAX_HEIGHT = 128;

export const ReaderScreen: React.FC<Props> = (p) => {
  const { header } = p;
  const [body, setBody] = useState<MessageBody | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [allowImages, setAllowImages] = useState(p.autoImages);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [frameHeight, setFrameHeight] = useState(120);

  // Resposta rápida
  const [reply, setReply] = useState('');
  const [replyFocused, setReplyFocused] = useState(false);
  const [replyWithSignature, setReplyWithSignature] = useState(true);
  const [replySending, setReplySending] = useState(false);
  const replyRef = useRef<HTMLTextAreaElement>(null);

  const [unsubBusy, setUnsubBusy] = useState(false);
  /** E-mail mostrado como foi enviado (fundo branco), mesmo com o modo escuro inteligente. */
  const [showOriginal, setShowOriginal] = useState(false);
  const [viewer, setViewer] = useState<ViewerFile | null>(null);
  const [opening, setOpening] = useState<string | null>(null);

  // Conversa: as outras mensagens (da lista e do servidor: Entrada, Enviados, Arquivo...)
  const [thread, setThread] = useState<MessageHeader[] | null>(null);
  const [threadTexts, setThreadTexts] = useState<Record<string, { loading?: boolean; text?: string; error?: string }>>({});
  const [showQuoted, setShowQuoted] = useState(false);
  const searchIds = threadSearchIds(header);

  useEffect(() => {
    setThread(null);
    setThreadTexts({});
    setShowQuoted(false);
    const conv = p.conversation;
    if (!conv) return;
    const fromList = conv.listMessages.filter((m) => !sameMessage(m, header));
    let alive = true;
    AnecttaMail.fetchThread({ account: p.account, folders: conv.folders, ids: threadSearchIds(header), limit: 30 })
      .then(({ messages }) => {
        if (!alive) return;
        const found = messages.map((m) => ({ ...m, accountId: p.account.id, folder: m.folder || p.folderPath }));
        setThread(mergeThread(found, fromList).filter((m) => !sameMessage(m, header)));
      })
      .catch(() => {
        // Sem conexão: mostra ao menos as da lista
        if (alive) setThread(mergeThread([], fromList));
      });
    return () => {
      alive = false;
    };
  }, [header.uid, header.messageId, p.folderPath, p.account.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const earlier = (thread || []).filter((m) => m.date <= header.date);
  const later = (thread || []).filter((m) => m.date > header.date);

  /** Toque num balão: mostra o texto novo daquela mensagem (sem o histórico citado). */
  const toggleThreadMessage = async (m: MessageHeader) => {
    const key = msgKey(m);
    if (threadTexts[key]) {
      setThreadTexts((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      return;
    }
    setThreadTexts((prev) => ({ ...prev, [key]: { loading: true } }));
    try {
      const b = await AnecttaMail.fetchBody({ account: p.account, folder: m.folder || p.folderPath, uid: m.uid, markSeen: !m.seen });
      const text = cleanEmailText({ body: b.text, bodyHtml: b.html }) || '(sem texto novo nesta mensagem)';
      setThreadTexts((prev) => ({ ...prev, [key]: { text } }));
      if (!m.seen) {
        setThread((prev) => (prev ? prev.map((x) => (msgKey(x) === key ? { ...x, seen: true } : x)) : prev));
        p.onThreadMessageRead(m);
      }
    } catch (err) {
      setThreadTexts((prev) => ({ ...prev, [key]: { error: errorMessage(err, 'Não foi possível abrir esta mensagem.') } }));
    }
  };

  const mine = new Set(p.myEmails.map((e) => e.trim().toLowerCase()));
  const renderBubble = (m: MessageHeader) => {
    const own = mine.has((m.from.email || '').trim().toLowerCase());
    const key = msgKey(m);
    const state = threadTexts[key];
    return (
      <div key={key} className={`flex ${own ? 'justify-end' : 'justify-start'}`}>
        <div
          role="button"
          tabIndex={0}
          aria-expanded={Boolean(state)}
          onClick={() => void toggleThreadMessage(m)}
          onKeyDown={(e) => e.key === 'Enter' && void toggleThreadMessage(m)}
          className={`max-w-[88%] min-w-[45%] text-left rounded-2xl px-3.5 py-2.5 border active:opacity-80 ${
            own ? 'bg-accent-soft border-transparent rounded-br-md' : 'bg-bg-card border-border-subtle rounded-bl-md'
          }`}
        >
          <span className="flex items-center gap-2 text-[11px] text-text-muted">
            {!m.seen && <span className="w-1.5 h-1.5 rounded-full bg-accent shrink-0" aria-label="Não lida" />}
            <span className="font-semibold text-text-secondary truncate">{own ? 'Você' : displayName(m.from)}</span>
            <span className="flex-1" />
            <span className="shrink-0">{formatListDate(m.date)}</span>
          </span>
          {state?.loading ? (
            <span className="flex items-center gap-2 mt-1.5 text-xs text-text-muted">
              <Spinner className="w-3.5 h-3.5" /> Abrindo...
            </span>
          ) : state?.text ? (
            <>
              <span className="block mt-1 text-sm leading-relaxed whitespace-pre-wrap break-words text-text-primary">{state.text}</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  p.onOpenMessage(m);
                }}
                className="mt-1.5 text-[11px] font-semibold text-brand-300"
              >
                Abrir a mensagem completa
              </button>
            </>
          ) : state?.error ? (
            <span className="block mt-1 text-xs text-rose-300">{state.error}</span>
          ) : (
            <span className="block mt-0.5 text-sm text-text-secondary line-clamp-2">{m.snippet || 'Toque para ver a mensagem'}</span>
          )}
        </div>
      </div>
    );
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setBody(null);
    setReply('');
    setReplyWithSignature(true);
    setShowOriginal(false);
    setViewer(null);
    AnecttaMail.fetchBody({ account: p.account, folder: p.folderPath, uid: header.uid, markSeen: true })
      .then((b) => {
        if (cancelled) return;
        setBody(b);
        const text = b.text?.trim() ? b.text : b.html ? htmlToText(b.html) : '';
        p.onLoaded(header.uid, { seen: true, snippet: makeSnippet(text) || header.snippet });
      })
      .catch((err) => !cancelled && setError(errorMessage(err, 'Não foi possível abrir a mensagem.')))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [header.uid, p.folderPath, p.account.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Remetente confiável ou Wi-Fi (conforme a preferência): as imagens aparecem sem perguntar
  useEffect(() => {
    setAllowImages(p.autoImages);
  }, [header.uid, p.autoImages]);

  const safe = useMemo(
    () => (body?.html ? sanitizeEmailHtml(body.html, allowImages) : null),
    [body?.html, allowImages]
  );
  /** O e-mail tem imagens externas (para mostrar "Imagens sempre liberadas" só quando faz sentido). */
  const hasRemoteImages = useMemo(
    () => /<img\b[^>]*\bsrc\s*=\s*["']?\s*(?:https?:)?\/\//i.test(body?.html || ''),
    [body?.html]
  );

  // Na conversa, o histórico citado da mensagem aberta fica escondido (as anteriores já aparecem acima)
  const quoteInHtml = useMemo(() => Boolean(body?.html && hasHtmlQuote(body.html)), [body?.html]);
  const textWithoutQuote = useMemo(() => (body?.text ? stripQuotedText(body.text).trimEnd() : ''), [body?.text]);
  const quoteInText = !body?.html && Boolean(body?.text) && textWithoutQuote.trim() !== (body?.text || '').trim();
  const canHideQuote = earlier.length > 0 && (quoteInHtml || quoteInText);
  const hideQuote = canHideQuote && !showQuoted;

  // Modo escuro inteligente: só e-mails simples (os elaborados continuam no fundo branco)
  const darkEligible = useMemo(() => Boolean(p.darkEmails && safe && isSimpleEmailHtml(safe.html)), [p.darkEmails, safe]);
  const useDark = darkEligible && !showOriginal;
  const frameDoc = useMemo(() => {
    if (!safe) return '';
    const html = useDark ? adaptHtmlForDark(safe.html) : safe.html;
    return html.replace(/<head>/i, `<head>${useDark ? FRAME_STYLE_DARK : FRAME_STYLE}${hideQuote ? HIDE_QUOTES_CSS : ''}`);
  }, [safe, useDark, hideQuote]);

  const download = async (att: AttachmentInfo): Promise<ViewerFile | null> => {
    if (att.size > LARGE_DOWNLOAD_BYTES && !p.onWifi && !window.confirm(`Este anexo tem ${formatSize(att.size)}. Baixar pelos dados móveis?`)) {
      return null;
    }
    const f = await AnecttaMail.downloadAttachment({
      account: p.account,
      folder: p.folderPath,
      uid: header.uid,
      partId: att.partId,
      name: att.name,
    });
    return { path: f.path, name: att.name, size: f.size || att.size, contentType: fileType(att) };
  };

  /** Toque no anexo: PDF e imagens abrem aqui dentro; os outros tipos, em outro app. */
  const openAttachment = async (att: AttachmentInfo) => {
    if (opening) return;
    setOpening(att.partId);
    try {
      const file = await download(att);
      if (!file) return;
      if (isViewable(file)) setViewer(file);
      else await AnecttaMail.openWith({ path: file.path, contentType: file.contentType });
    } catch (err) {
      p.notify(errorMessage(err, 'Não foi possível abrir o anexo.'));
    } finally {
      setOpening(null);
    }
  };

  const shareAttachment = async (att: AttachmentInfo) => {
    if (opening) return;
    setOpening(att.partId);
    try {
      const file = await download(att);
      if (file) await AnecttaMail.shareFile({ path: file.path, contentType: file.contentType, name: file.name });
    } catch (err) {
      p.notify(errorMessage(err, 'Não foi possível compartilhar o anexo.'));
    } finally {
      setOpening(null);
    }
  };

  const unsubscribe = useMemo(
    () => (p.folderRole === 'junk' ? null : parseListUnsubscribe(body?.listUnsubscribe, body?.listUnsubscribePost)),
    [body?.listUnsubscribe, body?.listUnsubscribePost, p.folderRole]
  );

  const openLink = (href: string) => {
    if (/^mailto:/i.test(href)) {
      p.onMailto(decodeURIComponent(href.replace(/^mailto:/i, '').split('?')[0]));
      return;
    }
    if (/^https?:/i.test(href)) void Browser.open({ url: href });
  };

  // Ajusta a altura do quadro ao conteúdo e intercepta cliques em links.
  const onFrameLoad = () => {
    const doc = frameRef.current?.contentDocument;
    if (!doc) return;
    const resize = () => setFrameHeight(Math.max(80, doc.documentElement.scrollHeight));
    resize();
    doc.querySelectorAll('img').forEach((img) => img.addEventListener('load', resize));
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(resize).observe(doc.body);
    doc.addEventListener('click', (e) => {
      const a = (e.target as Element | null)?.closest?.('a');
      const href = a?.getAttribute('href');
      if (!href) return;
      e.preventDefault();
      openLink(href);
    });
  };

  const doUnsubscribe = async () => {
    if (!unsubscribe || unsubBusy) return;
    const how =
      unsubscribe.kind === 'one-click'
        ? `pedir o cancelamento direto ao remetente (${unsubscribe.host})`
        : unsubscribe.kind === 'mailto'
          ? `enviar, pela sua conta, um e-mail de cancelamento para ${unsubscribe.to}`
          : `abrir a página de cancelamento do remetente (${unsubscribe.host}) no navegador`;
    if (!window.confirm(`Cancelar a inscrição em "${displayName(header.from)}"?\n\nO app vai ${how}.`)) return;
    setUnsubBusy(true);
    try {
      if (unsubscribe.kind === 'browser') {
        await Browser.open({ url: unsubscribe.url });
        p.notify('Conclua o cancelamento na página que abriu.');
        return;
      }
      if (unsubscribe.kind === 'one-click') {
        if (!isDemoMode) {
          const res = await CapacitorHttp.post({
            url: unsubscribe.url,
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            data: { 'List-Unsubscribe': 'One-Click' },
            disableRedirects: true,
            connectTimeout: 15_000,
            readTimeout: 15_000,
          });
          if (res.status < 200 || res.status >= 300) {
            throw new Error(`O remetente não confirmou o cancelamento (código ${res.status}). Tente de novo mais tarde.`);
          }
        }
      } else {
        await AnecttaMail.sendMessage({
          account: p.account,
          message: { to: [unsubscribe.to], subject: unsubscribe.subject, text: unsubscribe.body },
        });
      }
      p.onUnsubscribed();
      p.notify('Pedido de cancelamento enviado. Pode levar alguns dias para os e-mails pararem.');
    } catch (err) {
      p.notify(errorMessage(err, 'Não foi possível cancelar a inscrição.'));
    } finally {
      setUnsubBusy(false);
    }
  };

  const target = replyTarget(header);
  const sigBlock = signatureBlock(p.signature);
  const sigPreview = p.signature.text.trim().split('\n')[0];
  const replying = replyFocused || reply.length > 0;

  const growReply = () => {
    const el = replyRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, QUICK_REPLY_MAX_HEIGHT)}px`;
  };

  const sendReply = async () => {
    if (!reply.trim() || replySending) return;
    setReplySending(true);
    try {
      const message = buildQuickReply(header, body, reply, replyWithSignature ? p.signature : null);
      const res = await AnecttaMail.sendMessage({ account: p.account, message });
      setReply('');
      setReplyWithSignature(true);
      replyRef.current?.blur();
      requestAnimationFrame(growReply);
      p.notify(res.savedToSent ? 'Resposta enviada.' : 'Resposta enviada (o servidor guarda a cópia em Enviados).');
    } catch (err) {
      p.notify(errorMessage(err, 'Não foi possível enviar a resposta.'));
    } finally {
      setReplySending(false);
    }
  };

  const expandReply = () => {
    const lead = reply.trim();
    setReply('');
    p.onCompose('reply', body, lead);
  };

  const attachments = (body?.attachments || []).filter((a) => !a.inline);
  const recipients = [...header.to, ...header.cc];

  const iconBtn = 'p-2.5 rounded-xl text-text-secondary active:bg-bg-hover';

  return (
    <div className="h-full flex flex-col bg-bg-app text-text-primary safe-top safe-bottom">
      <header className="flex items-center gap-1 px-2 py-2 bg-bg-sidebar border-b border-border-subtle">
        <button type="button" onClick={p.onBack} className={iconBtn} aria-label="Voltar">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="flex-1" />
        {p.canArchive && (
          <button type="button" onClick={() => p.onArchive(header)} className={iconBtn} aria-label="Arquivar">
            <Archive className="w-5 h-5 text-teal-400" />
          </button>
        )}
        <button type="button" onClick={() => p.onDelete(header)} className={iconBtn} aria-label="Excluir">
          <Trash2 className="w-5 h-5 text-rose-400" />
        </button>
        <button type="button" onClick={() => p.onMarkUnread(header)} className={iconBtn} aria-label="Marcar como não lida">
          <Mail className="w-5 h-5" />
        </button>
        <button type="button" onClick={() => p.onToggleFlag(header)} className={iconBtn} aria-label="Estrela">
          <Star className={`w-5 h-5 ${header.flagged ? 'text-amber-400 fill-amber-400' : ''}`} />
        </button>
        <button
          type="button"
          onClick={p.onToggleImportant}
          className={iconBtn}
          aria-label={p.senderImportant ? 'Remetente importante (tocar para tirar)' : 'Marcar remetente como importante'}
          aria-pressed={p.senderImportant}
        >
          {p.senderImportant ? <BellRing className="w-5 h-5 text-sky-400" /> : <Bell className="w-5 h-5" />}
        </button>
      </header>

      <article className="flex-1 overflow-y-auto">
        <div className="px-4 pt-4 pb-3 space-y-3">
          <h1 className="text-lg font-bold leading-snug">{header.subject || '(sem assunto)'}</h1>
          <div className="flex items-start gap-3">
            <Avatar address={header.from} size={40} />
            <div className="flex-1 min-w-0">
              <p className="text-[15px] font-semibold truncate">{displayName(header.from)}</p>
              <p className="text-xs text-text-muted truncate">{header.from.email}</p>
              {recipients.length > 0 && (
                <p className="text-xs text-text-muted truncate mt-0.5">Para: {formatAddressList(recipients)}</p>
              )}
              {p.accountTag && (
                <p className="inline-flex items-center gap-1.5 mt-1 px-2 py-0.5 rounded-full bg-bg-card border border-border-subtle text-[11px] text-text-secondary max-w-full">
                  {p.accountTag.color && (
                    <span aria-hidden className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: p.accountTag.color }} />
                  )}
                  <span className="truncate">Conta: {p.accountTag.email}</span>
                </p>
              )}
            </div>
            <span className="text-[11px] text-text-muted shrink-0 text-right">{formatFullDate(header.date)}</span>
          </div>
        </div>

        {unsubscribe && (
          <div className="mx-4 mb-3 flex items-center gap-2 px-3 py-2 rounded-xl border border-sky-500/30 bg-sky-500/10 text-xs text-sky-100">
            <MailX className="w-4 h-4 text-sky-300 shrink-0" />
            <span className="flex-1">
              {p.unsubscribedAt
                ? `Você pediu o cancelamento em ${new Date(p.unsubscribedAt).toLocaleDateString('pt-BR')}.`
                : 'Você recebe estes e-mails por estar inscrito numa lista.'}
            </span>
            {!p.unsubscribedAt && (
              <button
                type="button"
                onClick={() => void doUnsubscribe()}
                disabled={unsubBusy}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-sky-500/20 border border-sky-500/40 text-sky-50 font-semibold shrink-0 disabled:opacity-60"
              >
                {unsubBusy && <Spinner className="w-3.5 h-3.5" />}
                Cancelar inscrição
              </button>
            )}
          </div>
        )}

        {safe && (safe.blockedImages > 0 || safe.blockedTrackers > 0 || (allowImages && p.senderTrusted && hasRemoteImages)) && (
          <div className="mx-4 mb-3 space-y-2">
            {safe.blockedTrackers > 0 && (
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-200">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  <strong>Escudo Anectta:</strong> Proteção Ativa (Rastreamento de leitura bloqueado)
                </span>
              </div>
            )}
            {safe.blockedImages > 0 && (
              <div className="px-3 py-2 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs text-amber-200 space-y-2">
                <div className="flex items-center gap-2">
                  <ImageOff className="w-4 h-4 text-amber-400 shrink-0" />
                  <span className="flex-1">
                    <strong>Escudo Anectta:</strong> Proteção Ativa (Exibição de imagens bloqueada)
                  </span>
                </div>
                <div className="flex flex-wrap gap-2 pl-6">
                  <button
                    type="button"
                    onClick={() => setAllowImages(true)}
                    className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-100 font-semibold"
                  >
                    Exibir imagens
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      p.onTrustSender(true);
                      setAllowImages(true);
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-amber-500/40 text-amber-100"
                  >
                    Sempre deste remetente
                  </button>
                </div>
              </div>
            )}
            {allowImages && p.senderTrusted && hasRemoteImages && safe.blockedImages === 0 && (
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl border border-border-subtle bg-bg-card text-xs text-text-secondary">
                <ImageOff className="w-4 h-4 text-text-muted shrink-0" />
                <span className="flex-1 truncate">Imagens sempre liberadas para {header.from.email}</span>
                <button
                  type="button"
                  onClick={() => {
                    p.onTrustSender(false);
                    setAllowImages(false);
                  }}
                  className="px-2 py-1 font-semibold text-brand-300 shrink-0"
                >
                  Bloquear
                </button>
              </div>
            )}
          </div>
        )}

        {p.conversation && thread === null && searchIds.length > 1 && (
          <p className="mx-4 mb-2 flex items-center gap-2 text-[11px] text-text-muted">
            <Spinner className="w-3 h-3" /> Buscando a conversa...
          </p>
        )}
        {earlier.length > 0 && (
          <section className="mx-3 mb-3 space-y-2" aria-label="Mensagens anteriores da conversa">
            <p className="px-1 text-[11px] font-bold uppercase tracking-wider text-text-muted">
              Conversa · {earlier.length} {earlier.length === 1 ? 'mensagem anterior' : 'mensagens anteriores'}
            </p>
            {earlier.map(renderBubble)}
            <p className="px-1 pt-1 text-[11px] font-bold uppercase tracking-wider text-text-muted">Esta mensagem</p>
          </section>
        )}

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-text-muted">
            <Spinner className="w-5 h-5 text-accent" />
            <span>Abrindo mensagem...</span>
          </div>
        ) : error ? (
          <div className="mx-4 px-3.5 py-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-200">{error}</div>
        ) : safe ? (
          <>
            {darkEligible && (
              <div className="mx-3 mb-1 flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowOriginal((v) => !v)}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-text-muted active:bg-bg-hover"
                >
                  {useDark ? 'Ver original' : 'Ver na cor do tema'}
                </button>
              </div>
            )}
            <div
              className={`mx-3 mb-4 rounded-2xl overflow-hidden ${useDark ? 'border border-border-subtle' : 'bg-white'}`}
              style={useDark ? { backgroundColor: DARK_EMAIL_BG } : undefined}
            >
              <iframe
                key={useDark ? 'escuro' : 'original'}
                ref={frameRef}
                title="Conteúdo do e-mail"
                sandbox="allow-same-origin"
                srcDoc={frameDoc}
                onLoad={onFrameLoad}
                style={{ width: '100%', height: frameHeight, border: 0, display: 'block' }}
              />
            </div>
          </>
        ) : (
          <pre className="mx-4 mb-4 whitespace-pre-wrap break-words font-sans text-[15px] leading-relaxed text-text-primary">
            {hideQuote ? textWithoutQuote : body?.text || ''}
          </pre>
        )}

        {canHideQuote && !loading && (
          <div className="mx-4 -mt-2 mb-4">
            <button
              type="button"
              onClick={() => setShowQuoted((v) => !v)}
              className="px-2.5 py-1 rounded-lg border border-border-subtle text-[11px] font-semibold text-text-secondary active:bg-bg-hover"
            >
              {showQuoted ? 'Ocultar o histórico citado' : '··· Mostrar o histórico citado'}
            </button>
          </div>
        )}

        {attachments.length > 0 && (
          <div className="mx-4 mb-6 space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-text-muted">
              {attachments.length === 1 ? '1 anexo' : `${attachments.length} anexos`}
            </p>
            {attachments.map((a) => (
              <div key={a.partId} className="flex items-center rounded-xl bg-bg-card border border-border-subtle">
                <button
                  type="button"
                  onClick={() => void openAttachment(a)}
                  disabled={Boolean(opening)}
                  className="flex-1 min-w-0 flex items-center gap-3 pl-3 pr-2 py-2.5 text-left active:bg-bg-hover rounded-l-xl disabled:opacity-70"
                  aria-label={`Abrir ${a.name}`}
                >
                  {opening === a.partId ? (
                    <Spinner className="w-4 h-4 text-accent shrink-0" />
                  ) : (
                    <Paperclip className="w-4 h-4 text-text-muted shrink-0" />
                  )}
                  <span className="flex-1 truncate text-sm">{a.name}</span>
                  <span className="text-xs text-text-muted shrink-0">{formatSize(a.size)}</span>
                  <ChevronRight className="w-4 h-4 text-text-muted shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => void shareAttachment(a)}
                  disabled={Boolean(opening)}
                  className="p-3 border-l border-border-subtle text-text-secondary active:bg-bg-hover rounded-r-xl disabled:opacity-70"
                  aria-label={`Compartilhar ${a.name}`}
                >
                  <Share2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}

        {later.length > 0 && (
          <section className="mx-3 mb-6 space-y-2" aria-label="Mensagens seguintes da conversa">
            <p className="px-1 text-[11px] font-bold uppercase tracking-wider text-text-muted">
              Depois desta · {later.length} {later.length === 1 ? 'mensagem' : 'mensagens'}
            </p>
            {later.map(renderBubble)}
          </section>
        )}
      </article>

      {viewer && (
        <AttachmentViewer
          file={viewer}
          onClose={() => setViewer(null)}
          onOpenWith={() =>
            void AnecttaMail.openWith({ path: viewer.path, contentType: viewer.contentType }).catch((err) =>
              p.notify(errorMessage(err, 'Não foi possível abrir em outro app.'))
            )
          }
          onShare={() =>
            void AnecttaMail.shareFile({ path: viewer.path, contentType: viewer.contentType, name: viewer.name }).catch((err) =>
              p.notify(errorMessage(err, 'Não foi possível compartilhar.'))
            )
          }
        />
      )}

      <div className="px-3 pt-2 pb-1.5 bg-bg-sidebar border-t border-border-subtle">
        <div className="flex items-end gap-1 rounded-2xl bg-bg-input border border-border-subtle pl-3.5 pr-1 py-1">
          <textarea
            ref={replyRef}
            rows={1}
            value={reply}
            disabled={loading || replySending}
            onChange={(e) => {
              setReply(e.target.value);
              growReply();
            }}
            onFocus={() => setReplyFocused(true)}
            onBlur={() => setReplyFocused(false)}
            placeholder={`Responder a ${displayName(target)}...`}
            aria-label="Resposta rápida"
            className="flex-1 min-w-0 resize-none bg-transparent py-2 text-[15px] leading-snug text-text-primary placeholder:text-text-muted focus:outline-none"
            style={{ maxHeight: QUICK_REPLY_MAX_HEIGHT }}
          />
          {replying && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={expandReply}
              className="p-2 rounded-xl text-text-secondary active:bg-bg-hover"
              aria-label="Abrir na tela cheia"
            >
              <Maximize2 className="w-5 h-5" />
            </button>
          )}
          {replying && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void sendReply()}
              disabled={!reply.trim() || replySending}
              className="p-2 rounded-xl text-accent disabled:text-text-muted active:bg-bg-hover"
              aria-label="Enviar resposta"
            >
              {replySending ? <Spinner className="w-5 h-5" /> : <Send className="w-5 h-5" />}
            </button>
          )}
        </div>
        {replying && (
          <div className="flex items-center gap-2 px-2 pt-1.5 text-[11px] text-text-muted">
            <span className="truncate">
              Para: {target.email}
              {replyGoesElsewhere(header) && <span className="text-amber-300"> (endereço de resposta do remetente)</span>}
            </span>
            {sigBlock && replyWithSignature && (
              <span className="ml-auto inline-flex items-center gap-1 min-w-0">
                <span className="truncate">-- {sigPreview}</span>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setReplyWithSignature(false)}
                  className="p-1 -m-1 text-text-muted"
                  aria-label="Tirar a assinatura deste e-mail"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            )}
          </div>
        )}
      </div>

      {!replying && (
        <footer className="grid grid-cols-3 gap-2 px-3 pb-2 pt-1 bg-bg-sidebar">
          {(
            [
              ['reply', 'Responder', Reply],
              ['replyAll', 'Resp. todos', ReplyAll],
              ['forward', 'Encaminhar', Forward],
            ] as const
          ).map(([mode, label, Icon]) => (
            <button
              key={mode}
              type="button"
              disabled={loading}
              onClick={() => p.onCompose(mode, body)}
              className="flex flex-col items-center gap-1 py-1.5 rounded-xl text-[11px] text-text-secondary active:bg-bg-hover disabled:opacity-50"
            >
              <Icon className="w-5 h-5" />
              <span>{label}</span>
            </button>
          ))}
        </footer>
      )}
    </div>
  );
};
