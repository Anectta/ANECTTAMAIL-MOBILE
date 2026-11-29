import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Hand, ImageOff, KeyRound, Palette, PenLine, ShieldCheck, Trash2 } from 'lucide-react';
import { Avatar } from '@/components/ui';
import type { MailAccount } from '@/types/mail';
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
  onBack: () => void;
  onEdit: () => void;
  onRemove: () => void;
}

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
            <Hand className="w-4 h-4" /> Gestos na lista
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
