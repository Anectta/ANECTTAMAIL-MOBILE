import React, { useRef, useState } from 'react';
import { ChevronDown, FileText, Image as ImageIcon, Paperclip, Send, X } from 'lucide-react';
import { ActionSheet, Spinner } from '@/components/ui';
import { RichEditor, type RichEditorHandle } from '@/components/RichEditor';
import { useBackHandler } from '@/hooks/useBackHandler';
import { AnecttaMail, errorMessage } from '@/native/anecttaMail';
import type { MailAccount, OutgoingAttachment } from '@/types/mail';
import { textToHtml, type ComposeDraft, type DraftAttachment } from '@/utils/compose';
import { MAX_OUTGOING_BYTES, totalSize } from '@/utils/files';
import { formatSize, isValidRecipient, splitRecipients } from '@/utils/format';
import { sanitizeComposeHtml } from '@/utils/html';
import { buildOutgoingBody, composeHtmlToText, type QuoteBlock } from '@/utils/richText';
import { composeBody, type MobileSignature } from '@/utils/signature';

interface Props {
  /** Conta que envia (nas respostas, a que recebeu o e-mail). */
  account: MailAccount;
  /** Todas as contas: num e-mail novo dá para escolher de qual enviar. */
  accounts: MailAccount[];
  signatureFor: (accountId: string) => MobileSignature;
  draft: ComposeDraft;
  onClose: () => void;
  onSent: (savedToSent: boolean) => void;
}

const TITLES: Record<ComposeDraft['mode'], string> = {
  new: 'Novo e-mail',
  reply: 'Responder',
  replyAll: 'Responder a todos',
  forward: 'Encaminhar',
};

export const ComposeScreen: React.FC<Props> = ({ account: initialAccount, accounts, signatureFor, draft, onClose, onSent }) => {
  const [fromId, setFromId] = useState(initialAccount.id);
  const account = accounts.find((a) => a.id === fromId) || initialAccount;
  const canChooseFrom = draft.mode === 'new' && accounts.length > 1;
  const [to, setTo] = useState(draft.to);
  const [cc, setCc] = useState(draft.cc);
  const [bcc, setBcc] = useState(draft.bcc);
  const [showCc, setShowCc] = useState(Boolean(draft.cc || draft.bcc));
  const [subject, setSubject] = useState(draft.subject);
  const [attachments, setAttachments] = useState<DraftAttachment[]>(draft.attachments || []);
  const [quote, setQuote] = useState<QuoteBlock | null>(draft.quote || null);
  const [showQuote, setShowQuote] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [initialHtml, setInitialHtml] = useState(() => textToHtml(draft.body));
  const [editorKey, setEditorKey] = useState(0);
  const editorRef = useRef<RichEditorHandle>(null);
  const edited = useRef(false);

  /** Trocou a conta remetente: se nada foi escrito ainda, a assinatura passa a ser a dela. */
  const chooseFrom = (id: string) => {
    setFromId(id);
    if (!edited.current) {
      setInitialHtml(textToHtml(composeBody('', signatureFor(id))));
      setEditorKey((k) => k + 1);
    }
  };

  const total = totalSize(attachments);
  const overLimit = total > MAX_OUTGOING_BYTES;

  const pick = async (kind: 'photos' | 'files') => {
    setAttachOpen(false);
    setPicking(true);
    try {
      const { files, skipped } = await AnecttaMail.pickFiles({ kind });
      if (files.length > 0) {
        edited.current = true;
        setAttachments((prev) => [
          ...prev,
          ...files.map((f, i) => ({ id: `${Date.now()}-${i}`, name: f.name, size: f.size, contentType: f.contentType, path: f.path })),
        ]);
      }
      if (skipped.length > 0) {
        setError(
          `${skipped.map((f) => f.name).join(', ')}: ${skipped.length === 1 ? 'não entrou' : 'não entraram'} ` +
            '(passa de 25 MB ou não foi possível ler o arquivo).'
        );
      }
    } catch (err) {
      setError(errorMessage(err, 'Não foi possível anexar.'));
    } finally {
      setPicking(false);
    }
  };

  const send = async () => {
    const toList = splitRecipients(to);
    const ccList = splitRecipients(cc);
    const bccList = splitRecipients(bcc);
    if (toList.length === 0) {
      setError('Informe ao menos um destinatário em "Para".');
      return;
    }
    const invalid = [...toList, ...ccList, ...bccList].filter((r) => !isValidRecipient(r));
    if (invalid.length > 0) {
      setError(`Endereço inválido: ${invalid.join(', ')}`);
      return;
    }
    if (overLimit) {
      setError('Os anexos passam de 25 MB, o limite da maioria dos provedores. Remova algum para enviar.');
      return;
    }
    if (!subject.trim() && !window.confirm('Enviar sem assunto?')) return;
    setSending(true);
    setError(null);
    try {
      const editorHtml = sanitizeComposeHtml(editorRef.current?.getHtml() || '');
      const { text, html } = buildOutgoingBody(editorHtml, composeHtmlToText(editorHtml), quote);
      // Anexos do e-mail original (encaminhar) são baixados só agora
      const files: OutgoingAttachment[] = [];
      for (const a of attachments) {
        if (a.path) {
          files.push({ path: a.path, name: a.name, contentType: a.contentType });
        } else if (a.source) {
          const f = await AnecttaMail.downloadAttachment({
            account,
            folder: a.source.folder,
            uid: a.source.uid,
            partId: a.source.partId,
            name: a.name,
          });
          files.push({ path: f.path, name: a.name, contentType: a.contentType });
        }
      }
      const res = await AnecttaMail.sendMessage({
        account,
        message: {
          to: toList,
          cc: ccList,
          bcc: bccList,
          subject: subject.trim(),
          text,
          html,
          inReplyTo: draft.inReplyTo,
          references: draft.references,
          attachments: files,
        },
      });
      void AnecttaMail.clearAttachmentCache({ scope: 'outgoing' }).catch(() => undefined);
      onSent(res.savedToSent);
    } catch (err) {
      setError(errorMessage(err, 'Não foi possível enviar.'));
    } finally {
      setSending(false);
    }
  };

  const discard = () => {
    const changed =
      edited.current ||
      to !== draft.to ||
      subject !== draft.subject ||
      cc !== draft.cc ||
      bcc !== draft.bcc ||
      attachments.length !== (draft.attachments || []).length ||
      quote !== (draft.quote || null);
    if (changed && !window.confirm('Descartar esta mensagem?')) return;
    void AnecttaMail.clearAttachmentCache({ scope: 'outgoing' }).catch(() => undefined);
    onClose();
  };

  // Botão Voltar: fecha a folha de anexar; senão, descarta (perguntando se algo foi escrito)
  useBackHandler(true, discard, { priority: true });
  useBackHandler(attachOpen, () => setAttachOpen(false), { priority: true });

  const row = 'flex items-center gap-2 px-4 border-b border-border-subtle';
  const input = 'flex-1 bg-transparent py-3 text-[15px] text-text-primary placeholder:text-text-muted focus:outline-none';
  const replying = draft.mode === 'reply' || draft.mode === 'replyAll';

  return (
    <div className="fixed inset-0 z-50 bg-bg-app text-text-primary flex flex-col safe-top safe-bottom">
      <header className="flex items-center gap-2 px-2 py-2 bg-bg-sidebar border-b border-border-subtle">
        <button type="button" onClick={discard} className="p-2.5 rounded-xl text-text-secondary" aria-label="Fechar">
          <X className="w-5 h-5" />
        </button>
        <h1 className="flex-1 text-base font-bold">{TITLES[draft.mode]}</h1>
        <button
          type="button"
          onClick={() => void send()}
          disabled={sending || picking}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-accent text-white text-sm font-semibold disabled:opacity-60"
        >
          {sending ? <Spinner className="w-4 h-4" /> : <Send className="w-4 h-4" />}
          <span>{sending ? 'Enviando...' : 'Enviar'}</span>
        </button>
      </header>

      {error && (
        <div className="mx-3 mt-3 px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-200">{error}</div>
      )}

      <div className="flex-1 flex flex-col overflow-y-auto">
        <div className={row}>
          <span className="text-sm text-text-muted w-10">De</span>
          {canChooseFrom ? (
            <select
              value={fromId}
              onChange={(e) => chooseFrom(e.target.value)}
              aria-label="Enviar pela conta"
              className="flex-1 min-w-0 py-3 bg-transparent text-sm text-text-primary focus:outline-none"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.email}
                </option>
              ))}
            </select>
          ) : (
            <span className="flex-1 py-3 text-sm text-text-secondary truncate">{account.email}</span>
          )}
        </div>
        <div className={row}>
          <span className="text-sm text-text-muted w-10">Para</span>
          <input
            type="email"
            inputMode="email"
            autoCapitalize="none"
            multiple
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className={input}
            autoFocus={!replying}
          />
          {!showCc && (
            <button type="button" onClick={() => setShowCc(true)} className="text-xs text-brand-400 px-2 py-1">
              Cc/Cco
            </button>
          )}
        </div>
        {showCc && (
          <>
            <div className={row}>
              <span className="text-sm text-text-muted w-10">Cc</span>
              <input type="email" inputMode="email" autoCapitalize="none" multiple value={cc} onChange={(e) => setCc(e.target.value)} className={input} />
            </div>
            <div className={row}>
              <span className="text-sm text-text-muted w-10">Cco</span>
              <input type="email" inputMode="email" autoCapitalize="none" multiple value={bcc} onChange={(e) => setBcc(e.target.value)} className={input} />
            </div>
          </>
        )}
        <div className={row}>
          <input
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Assunto"
            className={`${input} font-semibold`}
          />
        </div>

        <RichEditor
          key={editorKey}
          ref={editorRef}
          initialHtml={initialHtml}
          caretLine={draft.caretLine ?? 0}
          autoFocus={replying}
          onAttach={() => setAttachOpen(true)}
          onChange={() => {
            edited.current = true;
          }}
        />

        {(attachments.length > 0 || picking) && (
          <div className="px-4 py-2 space-y-2">
            <p className={`text-[11px] font-semibold ${overLimit ? 'text-rose-300' : 'text-text-muted'}`}>
              {attachments.length === 1 ? '1 anexo' : `${attachments.length} anexos`} · {formatSize(total)}
              {overLimit ? ' — acima de 25 MB, o limite da maioria dos provedores' : ''}
            </p>
            <div className="flex flex-wrap gap-2">
              {attachments.map((a) => (
                <span
                  key={a.id}
                  className="inline-flex items-center gap-1.5 max-w-full pl-2.5 pr-1 py-1 rounded-lg bg-bg-card border border-border-subtle text-xs"
                >
                  <Paperclip className="w-3.5 h-3.5 text-text-muted shrink-0" />
                  <span className="truncate max-w-[170px]">{a.name}</span>
                  <span className="text-text-muted shrink-0">{formatSize(a.size)}</span>
                  <button
                    type="button"
                    onClick={() => {
                      edited.current = true;
                      setAttachments((prev) => prev.filter((x) => x.id !== a.id));
                    }}
                    className="p-1 text-text-muted"
                    aria-label={`Remover ${a.name}`}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              ))}
              {picking && (
                <span className="inline-flex items-center gap-2 px-2.5 py-1.5 text-xs text-text-muted">
                  <Spinner className="w-3.5 h-3.5" /> Anexando...
                </span>
              )}
            </div>
          </div>
        )}

        {quote && (
          <div className="mx-4 my-3 rounded-xl border border-border-subtle bg-bg-card">
            <div className="flex items-center gap-2 pl-3 pr-1 py-1.5 text-xs">
              <span className="flex-1 text-text-secondary">
                {quote.kind === 'forward' ? 'Mensagem encaminhada' : 'Mensagem original'} — vai no fim do e-mail
              </span>
              <button
                type="button"
                onClick={() => setShowQuote((v) => !v)}
                className="inline-flex items-center gap-1 px-2 py-1.5 font-semibold text-brand-300"
                aria-expanded={showQuote}
              >
                {showQuote ? 'Ocultar' : 'Ver'}
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showQuote ? 'rotate-180' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (window.confirm('Tirar a mensagem original deste e-mail?')) setQuote(null);
                }}
                className="px-2 py-1.5 font-semibold text-rose-300"
              >
                Remover
              </button>
            </div>
            {showQuote && (
              <pre className="px-3 pb-3 max-h-64 overflow-y-auto whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-text-muted">
                {quote.intro}
                {'\n\n'}
                {quote.text}
              </pre>
            )}
          </div>
        )}
      </div>

      {attachOpen && (
        <ActionSheet
          title="Anexar"
          onClose={() => setAttachOpen(false)}
          actions={[
            { label: 'Fotos', hint: 'Escolher na galeria do celular', icon: ImageIcon, onPick: () => void pick('photos') },
            { label: 'Arquivos', hint: 'Documentos, PDFs, planilhas...', icon: FileText, onPick: () => void pick('files') },
          ]}
        />
      )}
    </div>
  );
};
