import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type {
  HeaderPage,
  LocalFile,
  MailAccount,
  MailFolderInfo,
  MessageBody,
  MessageHeader,
  OutgoingMessage,
  SendResult,
} from '@/types/mail';
import type { NotifyConfig } from '@/utils/notify';
import type { AccountTestResult, DiscoveryResult } from '@/utils/accountSetup';

/** Situação dos avisos no aparelho. */
export interface NotificationStatus {
  /** Permissão do Android 13+ para mostrar avisos. */
  permission: 'granted' | 'denied' | 'prompt';
  /** A pessoa não desligou as notificações do app nos ajustes do Android. */
  enabledInSystem: boolean;
  /** O app está livre da economia de bateria (avisos chegam mais no horário). */
  batteryUnrestricted: boolean;
  /** Última verificação em segundo plano (0 = nunca). */
  lastCheckMs: number;
  /** Último erro por conta (ex.: senha recusada). */
  errors: Record<string, string>;
}

/** Toque num aviso: abrir esta mensagem (uid 0 = só a Caixa de Entrada da conta). */
export interface NotificationOpened {
  accountId: string;
  folder: string;
  uid: number;
}

/** Conta enviada ao motor nativo; `password` só vai ao testar/salvar a conta. */
export type AccountPayload = MailAccount & { password?: string };

/**
 * Motor de e-mail nativo (Android: Java + Angus Mail). O aparelho conversa direto com o
 * servidor IMAP/SMTP do usuário — não existe servidor intermediário.
 */
export interface AnecttaMailPlugin {
  saveAccountPassword(options: { accountId: string; password: string }): Promise<void>;
  removeAccountPassword(options: { accountId: string }): Promise<void>;
  hasAccountPassword(options: { accountId: string }): Promise<{ has: boolean }>;

  testConnection(options: { account: AccountPayload }): Promise<{ message: string }>;
  /**
   * Configuração automática: descobre os servidores pelo e-mail (provedor conhecido, base pública,
   * configuração do domínio, registro MX ou teste de portas). Só o domínio sai do aparelho.
   */
  discoverSettings(options: { email: string }): Promise<DiscoveryResult>;
  /** Teste completo: entrada (IMAP) e saída (SMTP) separadamente, com a explicação de cada problema. */
  testAccount(options: { account: AccountPayload }): Promise<AccountTestResult>;
  listFolders(options: { account: AccountPayload }): Promise<{ folders: MailFolderInfo[] }>;
  fetchHeaders(options: {
    account: AccountPayload;
    folder: string;
    limit?: number;
    beforeUid?: number;
  }): Promise<HeaderPage>;
  /** Busca no servidor (texto no remetente, destinatário, assunto e corpo; e/ou não lidas, estrela). */
  searchHeaders(options: {
    account: AccountPayload;
    folder: string;
    text?: string;
    unseen?: boolean;
    flagged?: boolean;
    limit?: number;
  }): Promise<HeaderPage>;
  fetchBody(options: {
    account: AccountPayload;
    folder: string;
    uid: number;
    markSeen?: boolean;
  }): Promise<MessageBody>;
  setFlags(options: {
    account: AccountPayload;
    folder: string;
    uids: number[];
    seen?: boolean;
    flagged?: boolean;
  }): Promise<void>;
  moveMessages(options: {
    account: AccountPayload;
    folder: string;
    uids: number[];
    toFolder: string;
  }): Promise<void>;
  deleteMessages(options: {
    account: AccountPayload;
    folder: string;
    uids: number[];
    trashFolder?: string;
  }): Promise<void>;
  sendMessage(options: { account: AccountPayload; message: OutgoingMessage }): Promise<SendResult>;

  /** Baixa um anexo para a área privada do app (o caminho volta; o conteúdo não passa pela tela). */
  downloadAttachment(options: {
    account: AccountPayload;
    folder: string;
    uid: number;
    partId: string;
    name: string;
  }): Promise<{ path: string; size: number; name: string }>;
  /** Número de páginas de um PDF baixado. */
  pdfInfo(options: { path: string }): Promise<{ pages: number }>;
  /** Desenha uma página do PDF como imagem, na largura pedida (em pixels). */
  renderPdfPage(options: { path: string; page: number; width: number }): Promise<{ path: string; width: number; height: number }>;
  /** "Abrir com": outro app do celular abre o arquivo. */
  openWith(options: { path: string; contentType: string }): Promise<void>;
  /** Compartilhar o arquivo (salvar no Drive, enviar por outro app...). */
  shareFile(options: { path: string; contentType: string; name: string }): Promise<void>;
  /** Escolher fotos ou arquivos para anexar (copiados para a área privada do app). */
  pickFiles(options: { kind: 'photos' | 'files' }): Promise<{ files: LocalFile[]; skipped: LocalFile[] }>;
  /** Apaga anexos baixados ("received"), escolhidos para envio ("outgoing") ou todos. */
  clearAttachmentCache(options: { scope: 'received' | 'outgoing' | 'all' }): Promise<void>;

  // ---- Avisos de e-mail novo (verificação em segundo plano, com o app fechado)
  notificationStatus(): Promise<NotificationStatus>;
  /** Pede a permissão de avisos (Android 13+). */
  requestNotificationPermission(): Promise<NotificationStatus>;
  /** Contas (sem senha) e regras dos avisos; liga/desliga a verificação em segundo plano. */
  configureNotifications(options: { config: NotifyConfig }): Promise<void>;
  /** O app mostrou a Caixa de Entrada até `maxUid`: essas não viram aviso depois. */
  markInboxSeen(options: { accountId: string; uidValidity: number; maxUid: number }): Promise<void>;
  /** Some com os avisos de uma conta. */
  clearNotifications(options: { accountId: string }): Promise<void>;
  /** Verifica agora (sem esperar o próximo horário do Android). */
  checkNow(): Promise<void>;
  openBatterySettings(): Promise<void>;
  openNotificationSettings(): Promise<void>;
  /** Cabeçalho de uma mensagem pelo UID (ao tocar num aviso). */
  fetchHeader(options: { account: AccountPayload; folder: string; uid: number }): Promise<{ header?: MessageHeader | null }>;
  /** Mensagens da mesma conversa nas pastas indicadas (cada uma diz de que pasta veio). */
  fetchThread(options: { account: AccountPayload; folders: string[]; ids: string[]; limit?: number }): Promise<{ messages: MessageHeader[] }>;
  addListener(event: 'notificationOpened', listener: (data: NotificationOpened) => void): Promise<PluginListenerHandle>;
}

export const AnecttaMail = registerPlugin<AnecttaMailPlugin>('AnecttaMail', {
  // No navegador (desenvolvimento) não existe IMAP: usa uma caixa de demonstração em memória.
  web: () => import('./anecttaMailWeb').then((m) => new m.AnecttaMailWeb()),
});

/** true quando roda no navegador (modo demonstração). */
export const isDemoMode = !Capacitor.isNativePlatform();

/** Mensagem de erro amigável vinda do motor nativo. */
export function errorMessage(err: unknown, fallback = 'Não foi possível concluir a operação.'): string {
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = String((err as { message?: unknown }).message || '').trim();
    if (msg) return msg;
  }
  return fallback;
}
