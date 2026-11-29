import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bell, Hand, ImageOff, KeyRound, Palette, PenLine, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { Avatar } from '@/components/ui';
import type { NotificationStatus } from '@/native/anecttaMail';
import type { MailAccount } from '@/types/mail';
import { describeLastCheck, parseImportantList, type NotifySettings } from '@/utils/notify';
import type { AppPrefs } from '@/utils/prefs';
import { DEFAULT_SIGNATURE_TEXT, type MobileSignature } from '@/utils/signature';
import { SWIPE_OPTIONS, type SwipeAction } from '@/utils/swipe';
import { THEME_OPTIONS, type ResolvedTheme } from '@/utils/theme';

interface Props {
  account: MailAccount;
  accountCount: number;
  prefs: AppPrefs;
  /** Tema em uso agora (no automático, depende do celular). */
  resolvedTheme: ResolvedTheme;
  signature: MobileSignature;
  trustedCount: number;
  onChangePrefs: (prefs: AppPrefs) => void;
  onChangeSignature: (sig: MobileSignature) => void;
  onApplySignatureToAll: (sig: MobileSignature) => void;
  onClearTrusted: () => void;
  notify: NotifySettings;
  notifyStatus: NotificationStatus | null;
  onChangeNotify: (next: NotifySettings) => void;
  /** Liga/desliga os avisos desta conta (pede a permissão do Android se preciso). */
  onToggleAccountNotify: (on: boolean) => void;
  onOpenBatterySettings: () => void;
  onOpenNotificationSettings: () => void;
  onCheckNow: () => void;
  onBack: () => void;
  onEdit: () => void;
  onRemove: () => void;
}

const NotificationsSection: React.FC<Props> = (p) => {
  const enabled = p.notify.enabledAccounts.includes(p.account.id);
  const st = p.notifyStatus;
  const blocked = Boolean(st && (st.permission !== 'granted' || !st.enabledInSystem));
  const error = st?.errors?.[p.account.id];
  const [importantText, setImportantText] = useState(p.notify.important.join('\n'));
  useEffect(() => {
    setImportantText(p.notify.important.join('\n'));
  }, [p.notify.important]);
  const saveImportant = () => {
    const list = parseImportantList(importantText);
    if (list.join('\n') !== p.notify.important.join('\n')) p.onChangeNotify({ ...p.notify, important: list });
    setImportantText(list.join('\n'));
  };
  const timeInput = 'px-2.5 py-2 rounded-xl bg-bg-input border border-border-subtle text-sm text-text-primary disabled:opacity-50';

  return (
    <section className={`${card} space-y-3`}>
      <div className="flex items-center gap-3">
        <p className={`${sectionTitle} flex-1`}>
          <Bell className="w-4 h-4" /> Avisos de e-mail novo
        </p>
        <Toggle label="Avisar e-mails novos desta conta" checked={enabled} onChange={p.onToggleAccountNotify} />
      </div>
      <p className="text-[11px] text-text-muted">
        Com o app fechado, o celular confere sozinho, direto com o seu provedor (nenhum servidor no meio). O Android decide o
        momento: em geral entre 15 minutos e 1 hora, e à noite pode demorar mais. Com o app aberto, a lista atualiza na hora.
      </p>

      {enabled && blocked && (
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl border border-rose-500/30 bg-rose-500/10 text-xs text-rose-200">
          <span className="flex-1">Os avisos estão bloqueados nos ajustes do Android.</span>
          <button type="button" onClick={p.onOpenNotificationSettings} className="font-semibold shrink-0">
            Abrir ajustes
          </button>
        </div>
      )}
      {enabled && st && !st.batteryUnrestricted && (
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs text-amber-200">
          <span className="flex-1">A economia de bateria pode atrasar os avisos. Deixe o app “sem restrição”.</span>
          <button type="button" onClick={p.onOpenBatterySettings} className="font-semibold shrink-0">
            Liberar bateria
          </button>
        </div>
      )}
      {enabled && (
        <div className="flex items-center gap-2 text-xs text-text-secondary">
          <span className="flex-1">Última verificação: {describeLastCheck(st?.lastCheckMs || 0)}</span>
          <button type="button" onClick={p.onCheckNow} className="inline-flex items-center gap-1 font-semibold text-brand-300 shrink-0">
            <RefreshCw className="w-3.5 h-3.5" /> Verificar agora
          </button>
        </div>
      )}
      {enabled && error && (
        <p className="px-3 py-2 rounded-xl border border-rose-500/30 bg-rose-500/10 text-xs text-rose-200">Última tentativa: {error}</p>
      )}

      <div className="pt-3 border-t border-border-subtle space-y-3">
        <div className="flex items-center gap-3 text-sm">
          <span className="flex-1">Só de remetentes importantes</span>
          <Toggle
            label="Avisar só de remetentes importantes"
            checked={p.notify.onlyImportant}
            onChange={(onlyImportant) => p.onChangeNotify({ ...p.notify, onlyImportant })}
          />
        </div>
        <textarea
          value={importantText}
          onChange={(e) => setImportantText(e.target.value)}
          onBlur={saveImportant}
          rows={3}
          placeholder={'chefe@empresa.com.br\n@cliente.com.br'}
          aria-label="Remetentes importantes"
          className="w-full px-3 py-2.5 rounded-xl bg-bg-input border border-border-subtle text-sm text-text-primary placeholder:text-text-muted focus:outline-none"
        />
        <p className="text-[11px] text-text-muted">
          Um por linha. Use “@empresa.com.br” para todos de um domínio. Os importantes aparecem no topo da tela; no e-mail aberto,
          o sino marca o remetente como importante. Vale para todas as contas.
        </p>

        <div className="flex items-center gap-3 text-sm">
          <span className="flex-1">Horário de silêncio</span>
          <Toggle
            label="Horário de silêncio"
            checked={p.notify.quietEnabled}
            onChange={(quietEnabled) => p.onChangeNotify({ ...p.notify, quietEnabled })}
          />
        </div>
        <div className="flex items-center gap-2 text-sm">
          <span className="text-text-secondary">Das</span>
          <input
            type="time"
            value={p.notify.quietStart}
            disabled={!p.notify.quietEnabled}
            onChange={(e) => e.target.value && p.onChangeNotify({ ...p.notify, quietStart: e.target.value })}
            className={timeInput}
            aria-label="Início do silêncio"
          />
          <span className="text-text-secondary">às</span>
          <input
            type="time"
            value={p.notify.quietEnd}
            disabled={!p.notify.quietEnabled}
            onChange={(e) => e.target.value && p.onChangeNotify({ ...p.notify, quietEnd: e.target.value })}
            className={timeInput}
            aria-label="Fim do silêncio"
          />
        </div>
        <p className="text-[11px] text-text-muted">Nesse horário os avisos chegam sem som nem vibração.</p>
      </div>
    </section>
  );
};

const securityLabel = (s: MailAccount['imapSecurity']) =>
  s === 'ssl' ? 'SSL/TLS' : s === 'starttls' ? 'STARTTLS' : 'sem criptografia';

const card = 'p-4 rounded-2xl bg-bg-card border border-border-subtle';
const sectionTitle = 'flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-text-muted';

const Toggle: React.FC<{ checked: boolean; onChange: (v: boolean) => void; label: string }> = ({ checked, onChange, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={() => onChange(!checked)}
    className={`relative w-11 h-6 rounded-full shrink-0 transition-colors ${checked ? 'bg-accent' : 'bg-slate-600'}`}
  >
    <span
      className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-5' : ''}`}
    />
  </button>
);

const SwipeSelect: React.FC<{ label: string; value: SwipeAction; onChange: (v: SwipeAction) => void }> = ({
  label,
  value,
  onChange,
}) => (
  <label className="flex items-center gap-3 text-sm">
    <span className="flex-1">{label}</span>
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as SwipeAction)}
      className="max-w-[55%] px-2.5 py-2 rounded-xl bg-bg-input border border-border-subtle text-sm text-text-primary"
    >
      {SWIPE_OPTIONS.map((o) => (
        <option key={o.id} value={o.id}>
          {o.label}
        </option>
      ))}
    </select>
  </label>
);

export const SettingsScreen: React.FC<Props> = (p) => {
  const { account } = p;
  const [sigText, setSigText] = useState(p.signature.text);

  // Troca de conta ou assinatura carregada: mostra o texto dela
  useEffect(() => {
    setSigText(p.signature.text);
  }, [account.id, p.signature.text]);

  // Salva o texto da assinatura enquanto a pessoa digita (sem precisar de botão "Salvar")
  const latest = useRef({ sig: p.signature, save: p.onChangeSignature });
  latest.current = { sig: p.signature, save: p.onChangeSignature };
  useEffect(() => {
    if (sigText === latest.current.sig.text) return;
    const t = setTimeout(() => latest.current.save({ ...latest.current.sig, text: sigText }), 500);
    return () => clearTimeout(t);
  }, [sigText]);
  // Saiu da tela logo depois de digitar: salva o que ficou pendente
  const sigTextRef = useRef(sigText);
  sigTextRef.current = sigText;
  useEffect(
    () => () => {
      if (sigTextRef.current !== latest.current.sig.text) {
        latest.current.save({ ...latest.current.sig, text: sigTextRef.current });
      }
    },
    []
  );

  return (
    <div className="h-full flex flex-col bg-bg-app text-text-primary safe-top safe-bottom">
      <header className="flex items-center gap-2 px-2 py-2 bg-bg-sidebar border-b border-border-subtle">
        <button type="button" onClick={p.onBack} className="p-2.5 rounded-xl text-text-secondary" aria-label="Voltar">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-base font-bold">Configurações</h1>
      </header>

      <main className="flex-1 overflow-y-auto p-4 space-y-4 max-w-md w-full mx-auto">
        <div className={`${card} flex items-center gap-3`}>
          <Avatar address={{ name: account.displayName, email: account.email }} size={44} />
          <div className="min-w-0">
            <p className="font-bold truncate">{account.displayName || account.email}</p>
            <p className="text-xs text-text-muted truncate">{account.email}</p>
          </div>
        </div>

        <NotificationsSection {...p} />

        <section className={`${card} space-y-3`}>
          <p className={sectionTitle}>
            <Palette className="w-4 h-4" /> Aparência
          </p>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Tema do app">
            {THEME_OPTIONS.map((o) => {
              const on = p.prefs.theme === o.id;
              return (
                <button
                  key={o.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => p.onChangePrefs({ ...p.prefs, theme: o.id })}
                  className={`px-2 py-2.5 rounded-xl border text-center ${
                    on ? 'border-accent bg-accent-soft' : 'border-border-subtle bg-bg-input'
                  }`}
                >
                  <span className={`block text-sm ${on ? 'font-bold text-accent' : ''}`}>{o.label}</span>
                  <span className="block text-[10px] leading-tight text-text-muted mt-0.5">{o.hint}</span>
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-3 text-sm pt-1">
            <span className="flex-1">Modo escuro inteligente nos e-mails</span>
            <Toggle
              label="Modo escuro inteligente nos e-mails"
              checked={p.prefs.smartDarkEmails}
              onChange={(smartDarkEmails) => p.onChangePrefs({ ...p.prefs, smartDarkEmails })}
            />
          </div>
          <p className="text-[11px] text-text-muted">
            No tema escuro, e-mails simples (texto, listas e links) aparecem na cor do tema, melhor para ler à noite.
            E-mails com layout próprio, como newsletters, bancos e notas fiscais, continuam no fundo branco. Em cada e-mail, o
            botão “Ver original” volta ao branco.
            {p.resolvedTheme === 'light' ? ' (Agora o app está no tema claro.)' : ''}
          </p>
        </section>

        <section className={`${card} space-y-3`}>
          <div className="flex items-center gap-3">
            <p className={`${sectionTitle} flex-1`}>
              <PenLine className="w-4 h-4" /> Assinatura no celular
            </p>
            <Toggle
              label="Usar assinatura no celular"
              checked={p.signature.enabled}
              onChange={(enabled) => p.onChangeSignature({ ...p.signature, text: sigText, enabled })}
            />
          </div>
          <textarea
            value={sigText}
            onChange={(e) => setSigText(e.target.value)}
            disabled={!p.signature.enabled}
            rows={3}
            maxLength={600}
            placeholder={DEFAULT_SIGNATURE_TEXT}
            aria-label="Texto da assinatura"
            className="w-full px-3 py-2.5 rounded-xl bg-bg-input border border-border-subtle text-sm text-text-primary placeholder:text-text-muted focus:outline-none disabled:opacity-50"
          />
          <p className="text-[11px] text-text-muted">
            Vale só para os e-mails enviados por este celular, nesta conta. Entra abaixo do que você escrever, separada por
            “-- ”. A assinatura do computador continua a mesma.
          </p>
          {p.accountCount > 1 && (
            <button
              type="button"
              onClick={() => p.onApplySignatureToAll({ ...p.signature, text: sigText })}
              className="text-xs font-semibold text-brand-300"
            >
              Usar esta assinatura em todas as contas
            </button>
          )}
        </section>

        <section className={`${card} space-y-3`}>
          <p className={sectionTitle}>
            <Hand className="w-4 h-4" /> Lista de e-mails
          </p>
          <div className="flex items-center gap-3 text-sm">
            <span className="flex-1">Agrupar em conversas</span>
            <Toggle
              label="Agrupar em conversas"
              checked={p.prefs.conversations}
              onChange={(conversations) => p.onChangePrefs({ ...p.prefs, conversations })}
            />
          </div>
          <p className="text-[11px] text-text-muted">
            As trocas de mensagens viram uma linha só. Ao abrir, as mensagens anteriores aparecem como uma conversa (as suas,
            de Enviados, também), mostrando só o texto novo de cada uma.
          </p>
          <SwipeSelect
            label="Deslizar para a direita"
            value={p.prefs.swipeRight}
            onChange={(swipeRight) => p.onChangePrefs({ ...p.prefs, swipeRight })}
          />
          <SwipeSelect
            label="Deslizar para a esquerda"
            value={p.prefs.swipeLeft}
            onChange={(swipeLeft) => p.onChangePrefs({ ...p.prefs, swipeLeft })}
          />
          <p className="text-[11px] text-text-muted">
            Arquivar e excluir mostram “Desfazer” por alguns segundos. Em contas sem pasta de arquivo, “Arquivar” marca como
            lida. Segure uma mensagem para selecionar várias.
          </p>
        </section>

        <section className={`${card} space-y-3`}>
          <p className={sectionTitle}>
            <ImageOff className="w-4 h-4" /> Imagens nos e-mails
          </p>
          <div className="flex items-center gap-3 text-sm">
            <span className="flex-1">Mostrar imagens automaticamente no Wi-Fi</span>
            <Toggle
              label="Mostrar imagens automaticamente no Wi-Fi"
              checked={p.prefs.imagesOnWifi}
              onChange={(imagesOnWifi) => p.onChangePrefs({ ...p.prefs, imagesOnWifi })}
            />
          </div>
          <p className="text-[11px] text-text-muted">
            Desligado, as imagens externas só aparecem quando você pede: economiza dados móveis e o remetente não fica sabendo que
            você abriu o e-mail. Pixels de rastreamento são sempre bloqueados.
          </p>
          <div className="flex items-center gap-3 text-sm">
            <span className="flex-1 text-text-secondary">
              {p.trustedCount === 0
                ? 'Nenhum remetente com imagens sempre liberadas.'
                : `${p.trustedCount} ${p.trustedCount === 1 ? 'remetente' : 'remetentes'} com imagens sempre liberadas.`}
            </span>
            {p.trustedCount > 0 && (
              <button type="button" onClick={p.onClearTrusted} className="text-xs font-semibold text-brand-300 shrink-0">
                Limpar lista
              </button>
            )}
          </div>
        </section>

        <div className={`${card} text-sm space-y-2`}>
          <p className={sectionTitle}>Servidores</p>
          <p>
            <span className="text-text-muted">Recebimento (IMAP): </span>
            {account.imapHost}:{account.imapPort} · {securityLabel(account.imapSecurity)}
          </p>
          <p>
            <span className="text-text-muted">Envio (SMTP): </span>
            {account.smtpHost}:{account.smtpPort} · {securityLabel(account.smtpSecurity)}
          </p>
          <p className="flex items-start gap-2 pt-2 text-xs text-text-muted">
            <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-400" />
            <span>Conexão direta com o seu provedor. A senha fica cifrada no cofre do aparelho.</span>
          </p>
        </div>

        <button
          type="button"
          onClick={p.onEdit}
          className={`w-full flex items-center gap-3 ${card} text-sm text-left`}
        >
          <KeyRound className="w-5 h-5 text-brand-400" />
          <span className="flex-1">Atualizar senha ou servidores</span>
        </button>

        <button
          type="button"
          onClick={() => {
            if (window.confirm(`Remover a conta ${account.email} deste aparelho? Os e-mails continuam no servidor.`)) p.onRemove();
          }}
          className="w-full flex items-center gap-3 p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-200 text-left"
        >
          <Trash2 className="w-5 h-5 text-rose-400" />
          <span className="flex-1">Remover conta deste aparelho</span>
        </button>
      </main>
    </div>
  );
};
