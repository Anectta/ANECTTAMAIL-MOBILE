import React from 'react';
import { Browser } from '@capacitor/browser';
import { AlertTriangle, ExternalLink, KeyRound, ShieldAlert, type LucideIcon } from 'lucide-react';
import { detectProviderType } from '@/utils/accountSetup';

/** Abre a página de ajuda do provedor no navegador do celular. */
export function openHelp(url: string): void {
  void Browser.open({ url }).catch(() => undefined);
}

const MICROSOFT_HELP =
  'https://support.microsoft.com/pt-br/office/m%C3%A9todos-de-autentica%C3%A7%C3%A3o-modernos-necess%C3%A1rios-para-continuar-a-sincronizar-o-e-mail-do-outlook-em-aplicativos-de-e-mail-que-n%C3%A3o-s%C3%A3o-da-microsoft-c5aeed13-c4a7-4743-a148-b2964bb1c82d';

const Notice: React.FC<{
  tone: 'amber' | 'rose';
  icon: LucideIcon;
  title: string;
  children: React.ReactNode;
  linkLabel: string;
  url: string;
}> = ({ tone, icon: Icon, title, children, linkLabel, url }) => {
  const amber = tone === 'amber';
  return (
    <div
      className={`mt-2.5 p-3 rounded-xl text-xs space-y-1.5 border ${
        amber ? 'bg-amber-500/10 border-amber-500/30 text-amber-200' : 'bg-rose-500/10 border-rose-500/30 text-rose-200'
      }`}
    >
      <div className={`flex items-center gap-1.5 font-bold ${amber ? 'text-amber-300' : 'text-rose-300'}`}>
        <Icon className={`w-4 h-4 shrink-0 ${amber ? 'text-amber-400' : 'text-rose-400'}`} />
        <span>{title}</span>
      </div>
      <p className="text-[12px] leading-relaxed font-normal">{children}</p>
      <div className="pt-1">
        <button
          type="button"
          onClick={() => openHelp(url)}
          className={`inline-flex items-center text-[12px] font-semibold underline underline-offset-2 ${amber ? 'text-amber-300' : 'text-rose-300'}`}
        >
          <span>{linkLabel}</span>
          <ExternalLink className="w-3 h-3 ml-1 shrink-0" />
        </button>
      </div>
    </div>
  );
};

/**
 * Avisos de senha por provedor (mesmos textos do alloM@il Desktop): Gmail, Yahoo, iCloud e AOL
 * exigem senha de aplicativo; a Microsoft exige login moderno. Domínios próprios: sem aviso.
 */
export const ProviderNotice: React.FC<{ email?: string; host?: string; providerId?: string }> = ({ email, host, providerId }) => {
  const provider = detectProviderType(email, host, providerId);
  if (provider === 'microsoft') {
    return (
      <Notice tone="rose" icon={ShieldAlert} title="Aviso: Contas Microsoft (Outlook, Hotmail e Live)" linkLabel="Ver comunicado oficial da Microsoft" url={MICROSOFT_HELP}>
        A Microsoft <strong>desativou o login por senha</strong> (incluindo senhas normais e senhas de app) para conexões IMAP em
        contas <strong>@outlook.com</strong>, <strong>@hotmail.com</strong> e <strong>@live.com</strong>. A Microsoft agora exige
        autenticação moderna via <strong>OAuth 2.0</strong> (&quot;Entrar com a Microsoft&quot;). Conexões apenas com usuário e senha
        não são mais aceitas pelos servidores da Microsoft.
      </Notice>
    );
  }
  if (provider === 'gmail') {
    return (
      <Notice tone="amber" icon={KeyRound} title="Atenção ao usar o Gmail (Google):" linkLabel="Gerar Senha de App na Conta Google" url="https://myaccount.google.com/apppasswords">
        O Gmail <strong>exige uma Senha de App de 16 dígitos</strong>. O usuário precisa ter a <strong>Verificação em Duas Etapas</strong>{' '}
        ativada em sua Conta Google antes de gerá-la. Não utilize a sua senha pessoal comum.
      </Notice>
    );
  }
  if (provider === 'yahoo') {
    return (
      <Notice tone="amber" icon={AlertTriangle} title="Atenção ao usar o Yahoo Mail:" linkLabel="Acessar Central de Segurança do Yahoo" url="https://login.yahoo.com/account/security">
        Não utilize a sua senha comum. Para conectar sua conta, acesse a página de Segurança do Yahoo, crie uma senha de aplicativo
        exclusiva e cole o código gerado aqui. Lembre-se de que essa senha continua ativa mesmo se você alterar sua senha principal,
        sendo necessário excluí-la manualmente no Yahoo caso pare de usar este app.
      </Notice>
    );
  }
  if (provider === 'icloud') {
    return (
      <Notice tone="amber" icon={KeyRound} title="Atenção ao usar o iCloud Mail (Apple):" linkLabel="Gerar Senha no Portal do ID Apple" url="https://appleid.apple.com/account/manage">
        A Apple exige obrigatoriamente uma <strong>Senha Específica de App</strong> gerada nas configurações do seu ID Apple. Sua
        senha comum do ID Apple não funcionará para conexão IMAP/SMTP direta.
      </Notice>
    );
  }
  if (provider === 'aol') {
    return (
      <Notice tone="amber" icon={AlertTriangle} title="Atenção ao usar o AOL Mail:" linkLabel="Acessar Central de Segurança da AOL" url="https://login.aol.com/account/security">
        O AOL Mail pertence ao mesmo grupo do Yahoo e <strong>exige exatamente a mesma Senha de Aplicativo</strong> de 16 caracteres
        gerada na segurança da conta AOL. Não utilize sua senha pessoal de login.
      </Notice>
    );
  }
  return null;
};
