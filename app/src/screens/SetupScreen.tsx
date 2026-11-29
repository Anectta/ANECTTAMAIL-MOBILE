import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Eye,
  EyeOff,
  Info,
  RotateCcw,
  Search,
  Server,
  Sparkles,
} from 'lucide-react';
import { AnecttaMail, errorMessage, isDemoMode } from '@/native/anecttaMail';
import { newAccountId } from '@/services/accountStore';
import type { MailAccount, Security } from '@/types/mail';
import { Spinner } from '@/components/ui';
import { BrandWordmark } from '@/components/BrandLogo';
import { ExtraBadge, ProviderIcon } from '@/components/ProviderIcons';
import { ProviderNotice, openHelp } from '@/components/ProviderNotice';
import { domainOf, findExtraProvider, searchExtraProviders } from '@/shared/extraMailProviders';
import {
  SECURITY_LABELS,
  defaultPort,
  portAfterSecurityChange,
  securityPortWarning,
  type MailSecurity,
} from '@/shared/mailServerDefaults';
import {
  DISCOVERY_SOURCE_LABEL,
  MAIN_PROVIDERS,
  applyDiscovery,
  buildAccount,
  detectProviderType,
  findMainProvider,
  isValidEmail,
  providerForAccount,
  serversForProvider,
  usesAppPassword,
  type AccountTestResult,
  type DiscoveryResult,
  type ProviderId,
  type ServerFields,
  type TestStep,
} from '@/utils/accountSetup';

interface Props {
  /** Conta existente (para trocar a senha ou ajustar servidores). */
  existing?: MailAccount;
  canCancel: boolean;
  onCancel: () => void;
  /** `tested`: falso quando a pessoa salvou sem testar. */
  onSaved: (account: MailAccount, info: { tested: boolean }) => void;
}

const input =
  'w-full px-3 py-2.5 text-sm bg-bg-input border border-border-subtle rounded-xl focus:outline-none focus:border-accent text-text-primary placeholder:text-text-muted';
const smallInput =
  'w-full px-2.5 py-2 text-[13px] bg-bg-input border border-border-subtle rounded-lg font-mono focus:outline-none focus:border-accent text-text-primary placeholder:text-text-muted';

/**
 * Assistente "Vamos conectar sua conta" (mesmo padrão do alloM@il Desktop): configuração
 * automática pelo e-mail, lista de provedores, "Mais provedores" e configuração manual.
 */
export const SetupScreen: React.FC<Props> = ({ existing, canCancel, onCancel, onSaved }) => {
  const [provider, setProvider] = useState<ProviderId | null>(existing ? providerForAccount(existing) : null);
  const [accountId] = useState(() => existing?.id || newAccountId());

  const [displayName, setDisplayName] = useState(existing?.displayName || '');
  const [email, setEmail] = useState(existing?.email || '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [username, setUsername] = useState(existing?.username || '');
  const [servers, setServers] = useState<ServerFields>(() =>
    existing
      ? {
          incomingHost: existing.imapHost,
          incomingPort: existing.imapPort,
          incomingSecurity: existing.imapSecurity,
          outgoingHost: existing.smtpHost,
          outgoingPort: existing.smtpPort,
          outgoingSecurity: existing.smtpSecurity,
        }
      : serversForProvider('manual', '')
  );

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [accountTest, setAccountTest] = useState<AccountTestResult | null>(null);

  const [showMoreProviders, setShowMoreProviders] = useState(false);
  const [providerQuery, setProviderQuery] = useState('');

  const [autoEmail, setAutoEmail] = useState('');
  const [discovering, setDiscovering] = useState(false);
  const [discovery, setDiscovery] = useState<DiscoveryResult | null>(null);

  const extraProvider = findExtraProvider(provider);
  const mainProvider = findMainProvider(provider);
  /** O formulário mostra os servidores (editáveis): manual, "Mais provedores" e ao atualizar uma conta. */
  const showsServers = provider === 'manual' || Boolean(extraProvider) || Boolean(existing);
  const providerType = detectProviderType(email, servers.incomingHost, provider || undefined);
  const appPassword = usesAppPassword(providerType);
  const extraResults = useMemo(() => searchExtraProviders(providerQuery), [providerQuery]);

  // Trocar de etapa (lista ↔ formulário) começa do topo
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [provider]);

  // Ao digitar o e-mail: atualiza os servidores que dependem do domínio (se o usuário não editou)
  const autoHostsRef = useRef<{ incoming: string; outgoing: string }>({ incoming: '', outgoing: '' });
  useEffect(() => {
    if (!extraProvider || existing) return;
    const d = domainOf(email);
    if (!d) return;
    const inc = extraProvider.incoming(d).host;
    const out = extraProvider.outgoing(d).host;
    const patch: Partial<ServerFields> = {};
    const next = { ...autoHostsRef.current };
    if (servers.incomingHost === autoHostsRef.current.incoming) {
      next.incoming = inc;
      if (servers.incomingHost !== inc) patch.incomingHost = inc;
    }
    if (servers.outgoingHost === autoHostsRef.current.outgoing) {
      next.outgoing = out;
      if (servers.outgoingHost !== out) patch.outgoingHost = out;
    }
    autoHostsRef.current = next;
    if (Object.keys(patch).length > 0) setServers((s) => ({ ...s, ...patch }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [email, provider]);

  const patchServers = (patch: Partial<ServerFields>) => {
    setServers((s) => ({ ...s, ...patch }));
    setAccountTest(null);
  };

  const selectProvider = (id: ProviderId, forEmail = email) => {
    setProvider(id);
    setTestResult(null);
    setAccountTest(null);
    setDiscovery(null);
    const next = serversForProvider(id, forEmail);
    setServers(next);
    autoHostsRef.current = { incoming: next.incomingHost, outgoing: next.outgoingHost };
  };

  const backToList = () => {
    setProvider(null);
    setTestResult(null);
    setAccountTest(null);
  };

  /** Configuração automática: descobre os servidores pelo e-mail e abre o formulário já preenchido. */
  const autoDiscover = async () => {
    const addr = autoEmail.trim();
    if (!isValidEmail(addr)) {
      setTestResult({ success: false, message: 'Digite um endereço de e-mail válido, por exemplo voce@empresa.com.br.' });
      return;
    }
    setDiscovering(true);
    setTestResult(null);
    setAccountTest(null);
    try {
      const res = await AnecttaMail.discoverSettings({ email: addr });
      const { provider: id, servers: found } = applyDiscovery(res);
      selectProvider(id, addr);
      setEmail(addr);
      if (Object.keys(found).length > 0) setServers((s) => ({ ...s, ...found }));
      setDiscovery(res);
    } catch {
      selectProvider('manual', addr);
      setEmail(addr);
      setDiscovery({ found: false, trail: ['falha na descoberta'] });
    } finally {
      setDiscovering(false);
    }
  };

  const account = (): MailAccount =>
    buildAccount({
      id: accountId,
      provider: provider || 'manual',
      email,
      displayName,
      username,
      servers,
      providerName: discovery?.providerName || existing?.providerName,
    });

  /** O que falta para conectar (null = tudo certo). */
  const missing = (needsPassword: boolean): string | null => {
    if (!email.trim() || (needsPassword && !password)) return 'Por favor, preencha o seu e-mail e a senha para conectar.';
    if (!isValidEmail(email)) return 'Digite um endereço de e-mail válido, por exemplo voce@empresa.com.br.';
    if (!servers.incomingHost.trim()) return 'Preencha o servidor de entrada (IMAP).';
    return null;
  };

  const save = async (tested: boolean) => {
    const acc = account();
    await AnecttaMail.saveAccountPassword({ accountId: acc.id, password });
    onSaved(acc, { tested });
  };

  const testAndConnect = async () => {
    const problem = missing(true);
    if (problem) {
      setTestResult({ success: false, message: problem });
      return;
    }
    setTesting(true);
    setTestResult(null);
    setAccountTest(null);
    try {
      const acc = account();
      const result = await AnecttaMail.testAccount({ account: { ...acc, password } });
      setAccountTest(result);
      if (result.incoming.ok && result.outgoing.ok) {
        setTestResult({ success: true, message: 'Recebimento e envio funcionando! Adicionando a conta...' });
        await new Promise((r) => setTimeout(r, 700));
        await save(true);
      }
    } catch (err) {
      setTestResult({ success: false, message: errorMessage(err, 'Erro ao comunicar com o servidor de e-mail.') });
    } finally {
      setTesting(false);
    }
  };

  const saveWithoutTest = async () => {
    if (!email.trim()) {
      setTestResult({ success: false, message: 'Preencha ao menos o endereço de e-mail.' });
      return;
    }
    const problem = missing(true);
    if (problem) {
      setTestResult({ success: false, message: problem });
      return;
    }
    try {
      await save(false);
    } catch (err) {
      setTestResult({ success: false, message: errorMessage(err, 'Não foi possível salvar a conta.') });
    }
  };

  const changeSecurity = (kind: 'incoming' | 'outgoing', sec: MailSecurity) => {
    if (kind === 'incoming') {
      patchServers({ incomingSecurity: sec, incomingPort: portAfterSecurityChange('imap', sec, servers.incomingPort) });
    } else {
      patchServers({ outgoingSecurity: sec, outgoingPort: portAfterSecurityChange('smtp', sec, servers.outgoingPort) });
    }
  };

  const useDefaultPorts = () =>
    patchServers({
      incomingPort: defaultPort('imap', servers.incomingSecurity),
      outgoingPort: defaultPort('smtp', servers.outgoingSecurity),
    });

  const formTitle = existing
    ? 'Atualizar conta'
    : mainProvider
      ? mainProvider.title
      : extraProvider
        ? `Conectar ${extraProvider.name}`
        : 'Configuração Manual (IMAP)';
  const formSubtitle = existing
    ? 'Digite a senha novamente para salvar; os servidores podem ser ajustados abaixo'
    : provider === 'manual'
      ? 'Preencha os endereços e portas do seu servidor'
      : extraProvider?.hosting
        ? 'Use o e-mail completo do seu domínio — os servidores abaixo são preenchidos e podem ser ajustados'
        : extraProvider
          ? 'Servidores pré-configurados (confira abaixo)'
          : 'Servidores pré-configurados com criptografia segura';
  const placeholder = mainProvider ? mainProvider.placeholder : extraProvider ? extraProvider.placeholder : 'voce@seudominio.com.br';
  const oauthProvider = provider === 'gmail' ? 'google' : provider === 'outlook' || provider === 'm365' ? 'microsoft' : null;

  const goBack = () => {
    if (provider && !existing) backToList();
    else if (canCancel) onCancel();
  };

  return (
    <div className="h-full flex flex-col bg-bg-app text-text-primary safe-top safe-bottom">
      {/* Faixa colorida e barra com o logo (como o assistente do desktop) */}
      <div className="w-full h-1 bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 shrink-0" />
      <header className="flex items-center gap-1 px-2 h-12 border-b border-border-subtle bg-bg-sidebar shrink-0">
        {(provider && !existing) || canCancel ? (
          <button type="button" onClick={goBack} className="p-2.5 rounded-xl text-text-secondary" aria-label="Voltar">
            <ArrowLeft className="w-5 h-5" />
          </button>
        ) : (
          <span className="w-2" />
        )}
        <BrandWordmark className="text-[15px]" />
        <span className="ml-1.5 text-[11px] text-text-muted font-medium">• Assistente de Conexão</span>
      </header>

      <div ref={scrollRef} className="flex-1 overflow-y-auto">
        <div className="w-full max-w-md mx-auto px-4 py-5">
          {isDemoMode && (
            <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
              Modo demonstração (navegador): use qualquer e-mail e senha. No celular, a conexão é real.
            </div>
          )}

          {!provider ? (
            /* ETAPA 1: escolher como conectar */
            <div>
              <div className="text-center mb-5">
                <h1 className="text-[26px] font-extrabold tracking-tight leading-tight">Vamos conectar sua conta</h1>
                <p className="text-text-secondary text-sm mt-1">Não se preocupe, leva só um instante.</p>
              </div>

              {/* Configuração automática: só o e-mail — o app descobre os servidores */}
              <div className="mb-4 p-3.5 rounded-2xl border border-blue-500/40 bg-accent-soft">
                <div className="flex items-center gap-1.5 mb-1">
                  <Sparkles className="w-4 h-4 text-blue-500" />
                  <span className="text-sm font-bold">Configuração automática</span>
                </div>
                <p className="text-xs text-text-secondary mb-2.5">
                  Digite seu e-mail e o alloM@il encontra os servidores sozinho — inclusive de domínios próprios (ex.:
                  voce@suaempresa.com.br).
                </p>
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void autoDiscover();
                  }}
                >
                  <input
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    autoCapitalize="none"
                    value={autoEmail}
                    onChange={(e) => setAutoEmail(e.target.value)}
                    placeholder="voce@empresa.com.br"
                    className="flex-1 min-w-0 px-3 py-2.5 text-sm bg-bg-input border border-border-subtle rounded-xl font-mono focus:outline-none focus:border-accent text-text-primary placeholder:text-text-muted"
                  />
                  <button
                    type="submit"
                    disabled={discovering}
                    className="px-3.5 py-2.5 bg-blue-600 active:bg-blue-700 disabled:opacity-60 text-white text-sm font-bold rounded-xl flex items-center gap-1.5 shrink-0"
                  >
                    {discovering ? <Spinner className="w-4 h-4" /> : <Search className="w-4 h-4" />}
                    {discovering ? 'Procurando...' : 'Continuar'}
                  </button>
                </form>
                {testResult && !testResult.success && (
                  <p className="mt-2 text-xs text-rose-300">{testResult.message}</p>
                )}
              </div>

              <div className="flex items-center gap-2 mb-2">
                <div className="flex-1 h-px bg-border-subtle" />
                <span className="text-[10px] uppercase tracking-wide text-text-muted font-semibold">ou escolha o provedor</span>
                <div className="flex-1 h-px bg-border-subtle" />
              </div>

              {/* Lista de provedores */}
              <div className="divide-y divide-border-subtle border border-border-subtle rounded-2xl overflow-hidden bg-bg-card">
                {[...MAIN_PROVIDERS.map((p) => ({ id: p.id as ProviderId, label: p.label })), { id: 'manual' as ProviderId, label: 'Configurar manualmente' }].map(
                  (p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => selectProvider(p.id)}
                      className="w-full flex items-center justify-between py-3 px-3.5 active:bg-bg-hover text-left"
                    >
                      <span className="flex items-center gap-3">
                        <ProviderIcon id={p.id} />
                        <span className="text-[15px] font-semibold">{p.label}</span>
                      </span>
                      <ChevronRight className="w-4 h-4 text-text-muted" />
                    </button>
                  )
                )}
              </div>

              {/* Mais provedores: lista expansível com busca */}
              <div className="mt-2">
                <button
                  type="button"
                  onClick={() => setShowMoreProviders((v) => !v)}
                  aria-expanded={showMoreProviders}
                  className="w-full flex items-center justify-center gap-1.5 py-2.5 text-sm font-semibold text-blue-500 rounded-xl active:bg-accent-soft"
                >
                  {showMoreProviders ? 'Menos provedores' : 'Mais provedores'}
                  <ChevronDown className={`w-4 h-4 transition-transform ${showMoreProviders ? 'rotate-180' : ''}`} />
                </button>
                {showMoreProviders && (
                  <div className="mt-1 p-2.5 rounded-2xl border border-border-subtle bg-bg-card">
                    <div className="relative mb-2">
                      <Search className="w-4 h-4 text-text-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={providerQuery}
                        onChange={(e) => setProviderQuery(e.target.value)}
                        placeholder="Procurar provedor..."
                        className="w-full pl-8 pr-2 py-2 text-sm bg-bg-input border border-border-subtle rounded-xl focus:outline-none focus:border-accent text-text-primary placeholder:text-text-muted"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {extraResults.map((ex) => (
                        <button
                          key={ex.id}
                          type="button"
                          onClick={() => selectProvider(ex.id)}
                          className="flex items-center gap-2 p-2 rounded-xl active:bg-bg-hover text-left"
                        >
                          <ExtraBadge badge={ex.badge} color={ex.color} size="grid" />
                          <span className="min-w-0">
                            <span className="block text-[13px] font-semibold truncate">{ex.name}</span>
                            {ex.hosting && <span className="block text-[11px] text-text-muted">Domínio próprio</span>}
                          </span>
                        </button>
                      ))}
                    </div>
                    {extraResults.length === 0 && (
                      <p className="text-xs text-text-muted text-center py-2">
                        Não encontrado — use a Configuração automática ou &quot;Configurar manualmente&quot;.
                      </p>
                    )}
                  </div>
                )}
              </div>

              {canCancel && (
                <div className="mt-5 text-center">
                  <button type="button" onClick={onCancel} className="text-sm font-medium text-text-secondary underline-offset-4 active:underline">
                    Cancelar e voltar para a Caixa de Entrada →
                  </button>
                </div>
              )}
            </div>
          ) : (
            /* ETAPA 2: formulário do provedor */
            <div>
              {!existing && (
                <button type="button" onClick={backToList} className="inline-flex items-center text-xs font-semibold text-text-secondary mb-4">
                  <ArrowLeft className="w-3.5 h-3.5 mr-1.5" />
                  Voltar à lista de provedores
                </button>
              )}

              <div className="flex items-center gap-3 mb-4">
                <ProviderIcon id={provider} size="lg" />
                <div className="min-w-0">
                  <h2 className="text-lg font-bold leading-tight">{formTitle}</h2>
                  <span className="text-xs text-text-muted">{formSubtitle}</span>
                </div>
              </div>

              {/* Resultado da configuração automática */}
              {discovery && (
                <div
                  className={`mb-3 p-3 rounded-xl text-xs flex items-start gap-2 border ${
                    discovery.found ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200' : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                  }`}
                >
                  {discovery.found ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-0.5">
                    {discovery.found ? (
                      <>
                        <span className="font-bold block">
                          Configurações encontradas{discovery.providerName ? `: ${discovery.providerName}` : ''}
                        </span>
                        <span>
                          Fonte: {DISCOVERY_SOURCE_LABEL[discovery.source || ''] || 'detecção automática'}. Agora digite sua senha e
                          toque em &quot;Testar e Conectar Conta&quot;.
                        </span>
                        {discovery.appPassword && (
                          <span className="block text-amber-300">
                            Este provedor exige uma senha de aplicativo (a senha normal da conta não funciona).
                          </span>
                        )}
                      </>
                    ) : (
                      <>
                        <span className="font-bold block">Não foi possível descobrir os servidores automaticamente</span>
                        <span>
                          Preencha os servidores abaixo (seu provedor de e-mail ou o responsável pelo seu domínio informa esses
                          dados).{discovery.incoming || discovery.outgoing ? ' Preenchemos o que conseguimos encontrar.' : ''}
                        </span>
                        {discovery.pop3Only && (
                          <span className="block">
                            Este domínio informa só o acesso POP3, e o app do celular lê os e-mails por IMAP. Confira com o seu
                            provedor o endereço IMAP.
                          </span>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Login moderno (OAuth 2.0): no celular, chega numa próxima versão */}
              {oauthProvider && (
                <div className="mb-3 p-3 rounded-xl bg-accent-soft border border-blue-500/40 text-xs">
                  <span className="font-bold flex items-center gap-1.5">
                    <Info className="w-4 h-4 text-blue-500 shrink-0" />
                    Login Moderno OAuth 2.0
                  </span>
                  <span className="block mt-1 text-text-secondary">
                    {oauthProvider === 'google'
                      ? 'O login direto com a conta Google chega numa próxima versão do app para celular. Por enquanto, use uma senha de aplicativo (abaixo).'
                      : 'O login direto com a Microsoft chega numa próxima versão do app para celular. Contas Microsoft que exigem esse login ainda não conectam por aqui — use o alloM@il no computador.'}
                  </span>
                </div>
              )}

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-text-secondary mb-1">Seu Nome Completo</label>
                  <input
                    type="text"
                    autoComplete="name"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Ex: Carlos Amoroso"
                    className={input}
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-text-secondary mb-1">Endereço de E-mail</label>
                  <input
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    autoCapitalize="none"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setAccountTest(null);
                    }}
                    placeholder={placeholder}
                    disabled={Boolean(existing)}
                    className={`${input} font-mono disabled:opacity-60`}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-text-secondary">
                      {appPassword ? 'Senha de Aplicativo (Exclusiva)' : 'Senha da Conta'}
                    </label>
                    {appPassword && <span className="text-[11px] text-amber-400 font-semibold">16 dígitos</span>}
                  </div>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        setAccountTest(null);
                      }}
                      placeholder="••••••••••••••••"
                      className={`${input} pr-11`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-2 text-text-muted"
                      aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <ProviderNotice email={email} host={servers.incomingHost} providerId={provider} />
                </div>

                {showsServers && (
                  <div className="pt-3 border-t border-border-subtle space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold flex items-center">
                        <Server className="w-3.5 h-3.5 mr-1 text-blue-500" /> Servidores de Correio
                      </span>
                      <span className="px-2.5 py-1 rounded-lg bg-bg-card border border-border-subtle text-[11px] font-semibold text-blue-500">
                        IMAP
                      </span>
                    </div>

                    <ServerRow
                      hostLabel="Servidor Entrada (IMAP)"
                      portLabel="Porta"
                      host={servers.incomingHost}
                      port={servers.incomingPort}
                      hostPlaceholder="ex: imap.seudominio.com.br"
                      portPlaceholder={String(defaultPort('imap', servers.incomingSecurity))}
                      onHost={(v) => patchServers({ incomingHost: v })}
                      onPort={(v) => patchServers({ incomingPort: v })}
                    />
                    <SecurityRow
                      label="Segurança (entrada)"
                      value={servers.incomingSecurity}
                      onChange={(s) => changeSecurity('incoming', s)}
                      warning={securityPortWarning('imap', servers.incomingSecurity, servers.incomingPort)}
                    />

                    <ServerRow
                      hostLabel="Servidor Saída (SMTP)"
                      portLabel="Porta SMTP"
                      host={servers.outgoingHost}
                      port={servers.outgoingPort}
                      hostPlaceholder="ex: smtp.seudominio.com.br"
                      portPlaceholder={String(defaultPort('smtp', servers.outgoingSecurity))}
                      onHost={(v) => patchServers({ outgoingHost: v })}
                      onPort={(v) => patchServers({ outgoingPort: v })}
                    />
                    <SecurityRow
                      label="Segurança (saída)"
                      value={servers.outgoingSecurity}
                      onChange={(s) => changeSecurity('outgoing', s)}
                      warning={securityPortWarning('smtp', servers.outgoingSecurity, servers.outgoingPort)}
                    />

                    <div>
                      <label className="block text-[11px] font-semibold text-text-secondary mb-1">
                        Usuário de login (se diferente do e-mail)
                      </label>
                      <input
                        type="text"
                        autoCapitalize="none"
                        value={username}
                        onChange={(e) => {
                          setUsername(e.target.value);
                          setAccountTest(null);
                        }}
                        placeholder={email || 'usuario'}
                        className={smallInput}
                      />
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={useDefaultPorts}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-blue-500 bg-accent-soft border border-blue-500/30 rounded-lg"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Usar padrões
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Resultado do teste detalhado: entrada e saída */}
              {accountTest && (
                <div className="mt-3 rounded-xl border border-border-subtle overflow-hidden divide-y divide-border-subtle">
                  <TestRow label="Recebimento (entrada)" step={accountTest.incoming} />
                  <TestRow label="Envio (saída)" step={accountTest.outgoing} />
                  {accountTest.incoming.ok && !accountTest.outgoing.ok && (
                    <div className="p-3 bg-bg-card flex items-center justify-between gap-2">
                      <span className="text-xs text-text-secondary">
                        O recebimento funciona. Você pode adicionar a conta agora e ajustar o envio depois em Configurações.
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void save(true).catch((err) =>
                            setTestResult({ success: false, message: errorMessage(err, 'Não foi possível salvar a conta.') })
                          )
                        }
                        className="px-3 py-1.5 text-xs font-semibold bg-bg-hover border border-border-subtle rounded-lg shrink-0"
                      >
                        Adicionar mesmo assim
                      </button>
                    </div>
                  )}
                </div>
              )}

              {testResult && (
                <div
                  className={`mt-3 p-3 rounded-xl text-xs flex items-start gap-2 border ${
                    testResult.success
                      ? 'bg-emerald-500/10 text-emerald-200 border-emerald-500/30'
                      : 'bg-rose-500/10 text-rose-200 border-rose-500/30'
                  }`}
                >
                  {testResult.success ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  )}
                  <span className="font-medium leading-relaxed">{testResult.message}</span>
                </div>
              )}

              <div className="mt-5 space-y-2">
                <button
                  type="button"
                  disabled={testing}
                  onClick={() => void testAndConnect()}
                  className="w-full py-3.5 px-4 bg-blue-600 active:bg-blue-700 text-white font-semibold rounded-xl flex items-center justify-center gap-2 disabled:opacity-60 text-[15px]"
                >
                  {testing ? (
                    <>
                      <Spinner className="w-4 h-4" />
                      <span>Validando credenciais com o servidor...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Testar e Conectar Conta</span>
                    </>
                  )}
                </button>
                <div className="flex items-center justify-between pt-1">
                  <button type="button" onClick={() => void saveWithoutTest()} className="py-2 text-xs text-text-secondary font-medium">
                    Salvar sem testar agora
                  </button>
                  {canCancel && (
                    <button type="button" onClick={onCancel} className="py-2 text-xs text-text-secondary font-medium">
                      Cancelar
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="py-2 border-t border-border-subtle text-center text-[10px] text-text-muted shrink-0">
        alloM@il &bull; Conexão Direta &bull; Sem Intermediação em Nuvem
      </div>
    </div>
  );
};

const ServerRow: React.FC<{
  hostLabel: string;
  portLabel: string;
  host: string;
  port: number | string;
  hostPlaceholder: string;
  portPlaceholder: string;
  onHost: (v: string) => void;
  onPort: (v: string) => void;
}> = (p) => (
  <div className="grid grid-cols-3 gap-2">
    <div className="col-span-2">
      <label className="block text-[11px] font-semibold text-text-secondary mb-1">{p.hostLabel}</label>
      <input
        type="text"
        autoCapitalize="none"
        autoCorrect="off"
        value={p.host}
        onChange={(e) => p.onHost(e.target.value)}
        placeholder={p.hostPlaceholder}
        className={smallInput}
      />
    </div>
    <div>
      <label className="block text-[11px] font-semibold text-text-secondary mb-1">{p.portLabel}</label>
      <input
        type="text"
        inputMode="numeric"
        value={p.port}
        onChange={(e) => p.onPort(e.target.value.replace(/[^\d]/g, ''))}
        placeholder={p.portPlaceholder}
        className={smallInput}
      />
    </div>
  </div>
);

const SecurityRow: React.FC<{
  label: string;
  value: Security;
  onChange: (s: MailSecurity) => void;
  warning: string | null;
}> = ({ label, value, onChange, warning }) => (
  <>
    <div className="flex items-center gap-2">
      <label className="text-[11px] font-semibold text-text-secondary shrink-0">{label}</label>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as MailSecurity)}
        className="flex-1 px-2 py-1.5 text-[13px] bg-bg-input border border-border-subtle rounded-lg text-text-primary"
      >
        {(['ssl', 'starttls', 'none'] as MailSecurity[]).map((s) => (
          <option key={s} value={s}>
            {SECURITY_LABELS[s]}
          </option>
        ))}
      </select>
    </div>
    {warning && (
      <p className="text-[11.5px] text-amber-300 flex items-start gap-1">
        <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
        {warning}
      </p>
    )}
  </>
);

const TestRow: React.FC<{ label: string; step: TestStep }> = ({ label, step }) => (
  <div className={`p-3 text-xs ${step.ok ? 'bg-emerald-500/10' : 'bg-rose-500/10'}`}>
    <div className="flex items-start gap-2">
      {step.ok ? (
        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
      ) : (
        <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
      )}
      <div className="min-w-0 space-y-0.5">
        <span className="font-bold block">{label}</span>
        <span className={step.ok ? 'text-emerald-200' : 'text-rose-200'}>{step.message}</span>
        {!step.ok && step.hint && <span className="block text-text-secondary">{step.hint}</span>}
        {!step.ok && step.helpUrl && (
          <button
            type="button"
            onClick={() => openHelp(step.helpUrl as string)}
            className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-blue-500"
          >
            <ExternalLink className="w-3 h-3" />
            {step.helpLabel || 'Abrir ajuda'}
          </button>
        )}
      </div>
    </div>
  </div>
);
