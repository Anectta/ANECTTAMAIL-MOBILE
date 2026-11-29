/** Tipos do Anectta MAIL Mobile (conexão direta IMAP/SMTP do aparelho). */

export type Security = 'ssl' | 'starttls' | 'none';

/** Conta configurada no aparelho. A senha NÃO fica aqui: vive no cofre do sistema. */
export interface MailAccount {
  id: string;
  email: string;
  displayName: string;
  /** Usuário de login, se diferente do e-mail. */
  username?: string;
  imapHost: string;
  imapPort: number;
  imapSecurity: Security;
  smtpHost: string;
  smtpPort: number;
  smtpSecurity: Security;
  providerName?: string;
  /** Dica de senha de app (Gmail, Yahoo, iCloud...). */
  needsAppPassword?: boolean;
}

export type FolderRole = 'inbox' | 'sent' | 'drafts' | 'trash' | 'junk' | 'archive' | 'other';

export interface MailFolderInfo {
  path: string;
  name: string;
  role: FolderRole;
  total: number;
  unread: number;
}

export interface MailAddress {
  name: string;
  email: string;
}

export interface MessageHeader {
  uid: number;
  messageId: string;
  inReplyTo: string;
  references: string;
  from: MailAddress;
  to: MailAddress[];
  cc: MailAddress[];
  /** Para onde vão as respostas (Reply-To). Cabeçalhos antigos em cache podem não ter. */
  replyTo?: MailAddress[];
  subject: string;
  /** Data em milissegundos. */
  date: number;
  seen: boolean;
  flagged: boolean;
  answered: boolean;
  hasAttachments: boolean;
  size: number;
  /** Trecho do texto (preenchido depois que a mensagem é aberta uma vez). */
  snippet?: string;
  /** Conta de onde a mensagem veio (preenchido pelo app; necessário na Caixa unificada). */
  accountId?: string;
  /** Pasta de onde a mensagem veio (preenchido pelo app). */
  folder?: string;
}

export interface HeaderPage {
  folder: string;
  uidValidity: number;
  total: number;
  hasMore: boolean;
  messages: MessageHeader[];
}

export interface AttachmentInfo {
  partId: string;
  name: string;
  contentType: string;
  size: number;
  inline: boolean;
}

export interface MessageBody {
  uid: number;
  text: string;
  html: string;
  attachments: AttachmentInfo[];
  /** Cabeçalho List-Unsubscribe (newsletters), quando existir. */
  listUnsubscribe?: string;
  /** Cabeçalho List-Unsubscribe-Post ("List-Unsubscribe=One-Click"), quando existir. */
  listUnsubscribePost?: string;
}

/** Busca no servidor: texto e/ou só não lidas / com estrela. */
export interface ServerSearch {
  text?: string;
  unseen?: boolean;
  flagged?: boolean;
}

export interface OutgoingMessage {
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  text: string;
  html?: string;
  inReplyTo?: string;
  references?: string;
  attachments?: OutgoingAttachment[];
}

/** Arquivo anexado a um e-mail que vai ser enviado (já na área privada do app). */
export interface OutgoingAttachment {
  path: string;
  name: string;
  contentType: string;
}

/** Arquivo na área privada do app (anexo baixado ou escolhido para anexar). */
export interface LocalFile {
  path: string;
  name: string;
  size: number;
  contentType: string;
}

export interface SendResult {
  messageId: string;
  savedToSent: boolean;
  sentFolder: string;
}
