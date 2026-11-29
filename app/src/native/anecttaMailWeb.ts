import { WebPlugin } from '@capacitor/core';
import type { NotifyConfig } from '@/utils/notify';
import type { AccountTestResult, DiscoveryResult } from '@/utils/accountSetup';
import type { AccountPayload, AnecttaMailPlugin, NotificationStatus } from './anecttaMail';
import type {
  HeaderPage,
  LocalFile,
  MailFolderInfo,
  MessageBody,
  MessageHeader,
  OutgoingMessage,
  SendResult,
} from '@/types/mail';

/** Imagens de demonstração (SVG), para ver anexos e páginas de PDF no navegador. */
const svgData = (w: number, h: number, body: string) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`
  )}`;
const escXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const demoPhoto = () =>
  svgData(
    1200,
    800,
    '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0ea5e9"/><stop offset="1" stop-color="#6366f1"/></linearGradient></defs>' +
      '<rect width="1200" height="800" fill="url(#g)"/><circle cx="930" cy="210" r="110" fill="#fde68a"/>' +
      '<path d="M0 640 L300 380 L520 600 L760 420 L1200 700 L1200 800 L0 800Z" fill="#0f172a" opacity=".55"/>' +
      '<text x="60" y="110" font-family="sans-serif" font-size="60" fill="#fff">Foto (demonstração)</text>'
  );

const demoPdfPage = (page: number, pages: number, name: string) =>
  svgData(
    1000,
    1414,
    '<rect width="1000" height="1414" fill="#fff"/>' +
      `<text x="80" y="140" font-family="sans-serif" font-size="42" fill="#0f172a">${escXml(name)}</text>` +
      `<text x="80" y="205" font-family="sans-serif" font-size="28" fill="#475569">Página ${page} de ${pages} (demonstração)</text>` +
      Array.from({ length: 14 }, (_, i) => `<rect x="80" y="${290 + i * 70}" width="${840 - (i % 3) * 120}" height="22" rx="6" fill="#e2e8f0"/>`).join('')
  );

const DEMO_PDF_PAGES = 3;

/**
 * Implementação de demonstração para o navegador (desenvolvimento). Tudo fica em memória;
 * nenhuma senha é gravada. No aparelho, quem responde é o motor nativo IMAP/SMTP.
 */
interface DemoMessage {
  header: MessageHeader;
  body: MessageBody;
}

const HOUR = 3600_000;

function demoMailbox(owner: string): Record<string, DemoMessage[]> {
  const now = Date.now();
  let uid = 100;
  const make = (
    fromName: string,
    fromEmail: string,
    subject: string,
    text: string,
    hoursAgo: number,
    extra: Partial<MessageHeader> = {},
    html = ''
  ): DemoMessage => {
    uid += 1;
    return {
      header: {
        uid,
        messageId: `<demo-${uid}@anectta.demo>`,
        inReplyTo: '',
        references: '',
        from: { name: fromName, email: fromEmail },
        to: [{ name: '', email: owner }],
        cc: [],
        subject,
        date: now - hoursAgo * HOUR,
        seen: false,
        flagged: false,
        answered: false,
        hasAttachments: false,
        size: text.length,
        ...extra,
      },
      body: { uid, text, html, attachments: [] },
    };
  };
  const meeting = make('Marina Duarte', 'marina.duarte@exemplo.com.br', 'Reunião de alinhamento do projeto',
    'Olá,\n\nPodemos fazer a reunião na sexta-feira às 14h? Segue a pauta em anexo.\n\nAbraços,\nMarina', 1,
    { hasAttachments: true });
  meeting.body.attachments = [
    { partId: '2', name: 'pauta-reuniao.pdf', contentType: 'application/pdf', size: 48_213, inline: false },
  ];
  const newsletter = make('Novidades Exemplo', 'news@novidades-exemplo.com', 'As novidades desta semana',
    'Confira as novidades desta semana.', 6, {},
    '<h2 style="color:#1d4ed8">Novidades da semana</h2><p>Confira os destaques.</p>' +
      '<p><img src="https://novidades-exemplo.com/banner.png" width="600" height="200" alt="Banner"></p>' +
      '<p><img src="https://novidades-exemplo.com/abertura.gif" width="1" height="1"></p>');
  newsletter.body.listUnsubscribe =
    '<mailto:sair@novidades-exemplo.com?subject=sair>, <https://novidades-exemplo.com/sair/123>';
  newsletter.body.listUnsubscribePost = 'List-Unsubscribe=One-Click';
  const inbox = [
    meeting,
    newsletter,
    make('Financeiro Exemplo', 'cobranca@exemplo.com.br', 'Fatura de dezembro disponível',
      'Sua fatura no valor de R$ 389,90 vence em 05/12.', 3, { seen: true },
      '<p>Sua fatura no valor de <b>R$ 389,90</b> vence em <b>05/12</b>.</p>' +
        '<p><img src="https://exemplo.com.br/pixel.gif" width="1" height="1"></p>'),
    // Conversa com o Rafael: as mensagens dele ficam na Entrada; as suas, em Enviados
    make('Rafael Moura', 'rafael@cliente-exemplo.com.br', 'Re: Proposta comercial',
      'Obrigado! Vou analisar e te retorno ainda esta semana.\n\nEm qua., 25/11/2026 às 10:00, Você escreveu:\n' +
        '> Olá Rafael, segue a proposta comercial do projeto. Fico à disposição.', 48,
      { seen: true, messageId: '<prop-2@cliente-exemplo.com.br>', inReplyTo: '<prop-1@anectta.demo>', references: '<prop-1@anectta.demo>' }),
    make('Rafael Moura', 'rafael@cliente-exemplo.com.br', 'Re: Proposta comercial',
      'Bom dia! Revisei a proposta e deixei os comentários. Consegue me retornar até amanhã?\n\n' +
        'Em qui., 26/11/2026 às 18:00, Você escreveu:\n> Combinado, fico no aguardo.', 20,
      {
        flagged: true,
        messageId: '<prop-4@cliente-exemplo.com.br>',
        inReplyTo: '<prop-3@anectta.demo>',
        references: '<prop-1@anectta.demo> <prop-2@cliente-exemplo.com.br> <prop-3@anectta.demo>',
      }),
    make('Equipe de Suporte', 'suporte@servico-exemplo.com', 'Seu chamado #4821 foi respondido',
      'Olá! Seu chamado foi respondido pela nossa equipe.', 30, { seen: true }),
    make('Juliana Prado', 'juliana@exemplo.com.br', 'Fotos do evento',
      'Oi! Seguem as fotos do evento de ontem.', 52, { seen: true, hasAttachments: true }),
  ];
  inbox[inbox.length - 1].body.attachments = [
    { partId: '2', name: 'foto-do-evento.jpg', contentType: 'image/jpeg', size: 245_000, inline: false },
  ];
  for (let i = 1; i <= 30; i += 1) {
    inbox.push(make(`Contato ${i}`, `contato${i}@exemplo.com.br`, `Mensagem antiga ${i}`,
      `Conteúdo da mensagem antiga ${i}.`, 72 + i * 10, { seen: true }));
  }
  // Como no IMAP real: UIDs crescem com a chegada (a mais nova tem o maior UID).
  inbox
    .sort((a, b) => a.header.date - b.header.date)
    .forEach((m, i) => {
      m.header.uid = 1000 + i;
      m.body.uid = 1000 + i;
    });
  return {
    INBOX: inbox,
    'Itens Enviados': [
      make('Você', owner, 'Re: Orçamento aprovado', 'Perfeito, vamos seguir com o orçamento.', 5, { seen: true }),
      make('Você', owner, 'Proposta comercial',
        'Olá Rafael, segue a proposta comercial do projeto. Fico à disposição.\n\n-- \nEnviado do meu celular', 72,
        { seen: true, messageId: '<prop-1@anectta.demo>', to: [{ name: 'Rafael Moura', email: 'rafael@cliente-exemplo.com.br' }] }),
      make('Você', owner, 'Re: Proposta comercial',
        'Combinado, fico no aguardo.\n\n-- \nEnviado do meu celular\n\nEm qua., 25/11/2026 às 14:00, Rafael Moura escreveu:\n' +
          '> Obrigado! Vou analisar e te retorno ainda esta semana.', 30,
        {
          seen: true,
          messageId: '<prop-3@anectta.demo>',
          inReplyTo: '<prop-2@cliente-exemplo.com.br>',
          references: '<prop-1@anectta.demo> <prop-2@cliente-exemplo.com.br>',
          to: [{ name: 'Rafael Moura', email: 'rafael@cliente-exemplo.com.br' }],
        }),
    ],
    Rascunhos: [],
    Arquivo: [
      make('Newsletter Exemplo', 'news@exemplo.com', 'Novidades da semana', 'Confira as novidades.', 100, { seen: true }),
    ],
    Spam: [make('Promoção!!!', 'oferta@spam-exemplo.com', 'Você ganhou um prêmio', 'Clique aqui.', 8)],
    Lixeira: [],
  };
}

const ROLES: Record<string, MailFolderInfo['role']> = {
  INBOX: 'inbox',
  'Itens Enviados': 'sent',
  Rascunhos: 'drafts',
  Arquivo: 'archive',
  Spam: 'junk',
  Lixeira: 'trash',
};

export class AnecttaMailWeb extends WebPlugin implements AnecttaMailPlugin {
  private readonly boxes = new Map<string, Record<string, DemoMessage[]>>();
  private readonly passwords = new Map<string, string>();

  private box(account: AccountPayload): Record<string, DemoMessage[]> {
    const key = account.email.toLowerCase();
    let b = this.boxes.get(key);
    if (!b) {
      b = demoMailbox(account.email);
      this.boxes.set(key, b);
    }
    return b;
  }

  private ensureAuth(account: AccountPayload): void {
    const pwd = account.password || this.passwords.get(account.id);
    if (!pwd) throw new Error('A senha desta conta não está salva neste aparelho.');
    if (pwd === 'erro') throw new Error('Usuário ou senha incorretos (IMAP).');
  }

  private delay(): Promise<void> {
    return new Promise((r) => setTimeout(r, 250));
  }

  async saveAccountPassword(o: { accountId: string; password: string }): Promise<void> {
    this.passwords.set(o.accountId, o.password);
  }

  async removeAccountPassword(o: { accountId: string }): Promise<void> {
    this.passwords.delete(o.accountId);
  }

  async hasAccountPassword(o: { accountId: string }): Promise<{ has: boolean }> {
    return { has: this.passwords.has(o.accountId) };
  }

  async testConnection(o: { account: AccountPayload }): Promise<{ message: string }> {
    await this.delay();
    this.ensureAuth(o.account);
    const total = this.box(o.account).INBOX.length;
    return { message: `Conexão bem-sucedida (demonstração). Caixa de Entrada com ${total} mensagens.` };
  }

  /**
   * Demonstração da configuração automática: provedores conhecidos; "...@empresa-exemplo.com.br"
   * hospedado no Google (registro MX); "...@semservidor.com.br" não encontrado; outros domínios
   * pelo teste de portas.
   */
  async discoverSettings(o: { email: string }): Promise<DiscoveryResult> {
    await new Promise((r) => setTimeout(r, 900));
    const domain = (o.email.split('@')[1] || '').trim().toLowerCase();
    const known: Record<string, Partial<DiscoveryResult>> = {
      'gmail.com': { providerId: 'gmail', providerName: 'Google (Gmail / Google Workspace)', oauth: 'google', appPassword: true },
      'outlook.com': { providerId: 'outlook', providerName: 'Microsoft (Outlook.com / Hotmail)', oauth: 'microsoft' },
      'hotmail.com': { providerId: 'outlook', providerName: 'Microsoft (Outlook.com / Hotmail)', oauth: 'microsoft' },
      'yahoo.com.br': { providerId: 'yahoo', providerName: 'Yahoo', appPassword: true },
      'uol.com.br': { providerId: 'uol', providerName: 'UOL' },
      'terra.com.br': { providerId: 'terra', providerName: 'Terra' },
      'bol.com.br': { providerId: 'bol', providerName: 'BOL' },
    };
    if (known[domain]) return { found: true, source: 'provedor-conhecido', trail: ['demonstração'], ...known[domain] };
    if (domain === 'empresa-exemplo.com.br') {
      return {
        found: true,
        source: 'registro-mx',
        providerId: 'gmail',
        providerName: 'Google (Gmail / Google Workspace)',
        oauth: 'google',
        appPassword: true,
        trail: ['MX do domínio: aspmx.l.google.com'],
      };
    }
    if (!domain.includes('.') || domain === 'semservidor.com.br') {
      return { found: false, trail: ['nenhum servidor comum respondeu'] };
    }
    return {
      found: true,
      source: 'teste-de-portas',
      providerName: domain,
      incoming: { protocol: 'imap', host: `mail.${domain}`, port: 993, security: 'ssl' },
      outgoing: { protocol: 'smtp', host: `smtp.${domain}`, port: 587, security: 'starttls' },
      trail: ['servidores responderam (demonstração)'],
    };
  }

  /** Demonstração do teste: senha "erro" falha na entrada; senha "smtp" falha só no envio. */
  async testAccount(o: { account: AccountPayload }): Promise<AccountTestResult> {
    await new Promise((r) => setTimeout(r, 800));
    const pwd = o.account.password || this.passwords.get(o.account.id) || '';
    const okIn = { ok: true, message: `Recebimento OK (IMAP) — ${this.box(o.account).INBOX.length} mensagens na Caixa de Entrada.` };
    const okOut = { ok: true, message: 'Envio OK (SMTP) — login aceito.' };
    if (pwd === 'erro') {
      const fail = (kind: string) => ({
        ok: false,
        code: 'auth',
        message: `Usuário ou senha incorretos no servidor de ${kind}.`,
        hint: 'Confira a senha (letras maiúsculas/minúsculas) e se o usuário é o e-mail completo.',
      });
      return { incoming: fail('entrada'), outgoing: fail('saída') };
    }
    if (pwd === 'smtp') {
      return {
        incoming: okIn,
        outgoing: {
          ok: false,
          code: 'tls-mismatch',
          message: `Tipo de segurança não combina com a porta ${o.account.smtpPort} do servidor de saída.`,
          hint: 'Para SMTP: porta 465 usa SSL/TLS e porta 587 usa STARTTLS. Use "Usar padrões".',
        },
      };
    }
    return { incoming: okIn, outgoing: okOut };
  }

  async listFolders(o: { account: AccountPayload }): Promise<{ folders: MailFolderInfo[] }> {
    await this.delay();
    this.ensureAuth(o.account);
    const b = this.box(o.account);
    return {
      folders: Object.keys(b).map((path) => ({
        path,
        name: path === 'INBOX' ? 'Caixa de Entrada' : path,
        role: ROLES[path] || 'other',
        total: b[path].length,
        unread: b[path].filter((m) => !m.header.seen).length,
      })),
    };
  }

  async fetchHeaders(o: {
    account: AccountPayload;
    folder: string;
    limit?: number;
    beforeUid?: number;
  }): Promise<HeaderPage> {
    await this.delay();
    this.ensureAuth(o.account);
    const all = [...(this.box(o.account)[o.folder] || [])].sort((a, b) => b.header.uid - a.header.uid);
    const older = o.beforeUid ? all.filter((m) => m.header.uid < (o.beforeUid as number)) : all;
    const page = older.slice(0, o.limit || 40);
    return {
      folder: o.folder,
      uidValidity: 1,
      total: all.length,
      hasMore: older.length > page.length,
      messages: page.map((m) => ({ ...m.header })),
    };
  }

  async searchHeaders(o: {
    account: AccountPayload;
    folder: string;
    text?: string;
    unseen?: boolean;
    flagged?: boolean;
    limit?: number;
  }): Promise<HeaderPage> {
    await this.delay();
    this.ensureAuth(o.account);
    const q = (o.text || '').trim().toLowerCase();
    if (!q && !o.unseen && !o.flagged) throw new Error('Informe o que buscar.');
    const found = [...(this.box(o.account)[o.folder] || [])]
      .filter((m) => {
        const h = m.header;
        if (o.unseen && h.seen) return false;
        if (o.flagged && !h.flagged) return false;
        if (!q) return true;
        return [h.from.name, h.from.email, h.subject, ...h.to.map((t) => t.email), m.body.text]
          .join(' ')
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => b.header.uid - a.header.uid);
    const page = found.slice(0, o.limit || 50);
    return {
      folder: o.folder,
      uidValidity: 1,
      total: found.length,
      hasMore: found.length > page.length,
      messages: page.map((m) => ({ ...m.header })),
    };
  }

  async fetchBody(o: { account: AccountPayload; folder: string; uid: number; markSeen?: boolean }): Promise<MessageBody> {
    await this.delay();
    this.ensureAuth(o.account);
    const msg = (this.box(o.account)[o.folder] || []).find((m) => m.header.uid === o.uid);
    if (!msg) throw new Error('Mensagem não encontrada. Ela pode ter sido movida ou excluída em outro aparelho.');
    if (o.markSeen !== false) msg.header.seen = true;
    return { ...msg.body };
  }

  async setFlags(o: { account: AccountPayload; folder: string; uids: number[]; seen?: boolean; flagged?: boolean }): Promise<void> {
    await this.delay();
    for (const m of this.box(o.account)[o.folder] || []) {
      if (!o.uids.includes(m.header.uid)) continue;
      if (typeof o.seen === 'boolean') m.header.seen = o.seen;
      if (typeof o.flagged === 'boolean') m.header.flagged = o.flagged;
    }
  }

  async moveMessages(o: { account: AccountPayload; folder: string; uids: number[]; toFolder: string }): Promise<void> {
    await this.delay();
    const b = this.box(o.account);
    const moving = (b[o.folder] || []).filter((m) => o.uids.includes(m.header.uid));
    b[o.folder] = (b[o.folder] || []).filter((m) => !o.uids.includes(m.header.uid));
    b[o.toFolder] = [...(b[o.toFolder] || []), ...moving];
  }

  async deleteMessages(o: { account: AccountPayload; folder: string; uids: number[]; trashFolder?: string }): Promise<void> {
    if (o.trashFolder && o.trashFolder !== o.folder) {
      await this.moveMessages({ ...o, toFolder: o.trashFolder });
      return;
    }
    await this.delay();
    const b = this.box(o.account);
    b[o.folder] = (b[o.folder] || []).filter((m) => !o.uids.includes(m.header.uid));
  }

  async sendMessage(o: { account: AccountPayload; message: OutgoingMessage }): Promise<SendResult> {
    await this.delay();
    this.ensureAuth(o.account);
    if (o.message.to.length === 0) throw new Error('Informe ao menos um destinatário.');
    const b = this.box(o.account);
    const uid = Date.now() % 1_000_000;
    b['Itens Enviados'].push({
      header: {
        uid,
        messageId: `<sent-${uid}@anectta.demo>`,
        inReplyTo: o.message.inReplyTo || '',
        references: o.message.references || '',
        from: { name: o.account.displayName, email: o.account.email },
        to: o.message.to.map((email) => ({ name: '', email })),
        cc: [],
        subject: o.message.subject,
        date: Date.now(),
        seen: true,
        flagged: false,
        answered: false,
        hasAttachments: (o.message.attachments || []).length > 0,
        size: o.message.text.length,
      },
      body: {
        uid,
        text: o.message.text,
        html: o.message.html || '',
        attachments: (o.message.attachments || []).map((a, i) => ({
          partId: String(i + 2),
          name: a.name,
          contentType: a.contentType,
          size: 0,
          inline: false,
        })),
      },
    });
    return { messageId: `<sent-${uid}@anectta.demo>`, savedToSent: true, sentFolder: 'Itens Enviados' };
  }

  async downloadAttachment(o: {
    account: AccountPayload;
    folder: string;
    uid: number;
    partId: string;
    name: string;
  }): Promise<{ path: string; size: number; name: string }> {
    await this.delay();
    const msg = (this.box(o.account)[o.folder] || []).find((m) => m.header.uid === o.uid);
    const att = msg?.body.attachments.find((a) => a.partId === o.partId);
    if (!att) throw new Error('Anexo não encontrado nesta mensagem.');
    const path = att.contentType.startsWith('image/')
      ? demoPhoto()
      : att.contentType === 'application/pdf'
        ? `demo-pdf:${att.name}`
        : `demo-file:${att.name}`;
    return { path, size: att.size, name: att.name };
  }

  async pdfInfo(): Promise<{ pages: number }> {
    await this.delay();
    return { pages: DEMO_PDF_PAGES };
  }

  async renderPdfPage(o: { path: string; page: number; width: number }): Promise<{ path: string; width: number; height: number }> {
    await this.delay();
    return { path: demoPdfPage(o.page + 1, DEMO_PDF_PAGES, o.path.replace(/^demo-pdf:/, '')), width: 1000, height: 1414 };
  }

  async openWith(): Promise<void> {
    throw new Error('No celular, este botão abre o arquivo em outro app (demonstração).');
  }

  async shareFile(): Promise<void> {
    throw new Error('No celular, este botão compartilha o arquivo (demonstração).');
  }

  async pickFiles(o: { kind: 'photos' | 'files' }): Promise<{ files: LocalFile[]; skipped: LocalFile[] }> {
    await this.delay();
    const file: LocalFile =
      o.kind === 'photos'
        ? { path: demoPhoto(), name: 'foto-do-evento.jpg', size: 245_000, contentType: 'image/jpeg' }
        : { path: 'demo-file:proposta-comercial.pdf', name: 'proposta-comercial.pdf', size: 182_400, contentType: 'application/pdf' };
    return { files: [file], skipped: [] };
  }

  async clearAttachmentCache(): Promise<void> {
    // Na demonstração nada é gravado no aparelho.
  }

  // ---- Avisos: no navegador não há segundo plano; a demonstração só simula o estado.
  private notifyPermission: 'granted' | 'denied' | 'prompt' = 'prompt';
  private notifyConfig: NotifyConfig | null = null;
  private lastCheck = 0;

  private status(): NotificationStatus {
    return {
      permission: this.notifyPermission,
      enabledInSystem: true,
      batteryUnrestricted: false,
      lastCheckMs: this.lastCheck,
      errors: {},
    };
  }

  async notificationStatus(): Promise<NotificationStatus> {
    return this.status();
  }

  async requestNotificationPermission(): Promise<NotificationStatus> {
    this.notifyPermission = 'granted';
    return this.status();
  }

  async configureNotifications(o: { config: NotifyConfig }): Promise<void> {
    this.notifyConfig = o.config;
    if (o.config.accounts.some((a) => a.enabled)) this.lastCheck = Date.now();
  }

  async markInboxSeen(): Promise<void> {
    // nada a guardar na demonstração
  }

  async clearNotifications(): Promise<void> {
    // nada a limpar na demonstração
  }

  async checkNow(): Promise<void> {
    this.lastCheck = Date.now();
  }

  async openBatterySettings(): Promise<void> {
    throw new Error('No celular, este botão abre os ajustes de bateria do Android (demonstração).');
  }

  async openNotificationSettings(): Promise<void> {
    throw new Error('No celular, este botão abre os ajustes de notificação do Android (demonstração).');
  }

  async fetchThread(o: {
    account: AccountPayload;
    folders: string[];
    ids: string[];
    limit?: number;
  }): Promise<{ messages: MessageHeader[] }> {
    await this.delay();
    const ids = o.ids.map((x) => x.trim()).filter(Boolean);
    const b = this.box(o.account);
    const out: MessageHeader[] = [];
    for (const folder of new Set(o.folders)) {
      for (const m of b[folder] || []) {
        const h = m.header;
        const refs = `${h.inReplyTo} ${h.references}`;
        if (ids.includes(h.messageId) || ids.some((id) => refs.includes(id))) out.push({ ...h, folder });
      }
    }
    out.sort((x, y) => x.date - y.date);
    return { messages: out.slice(-(o.limit || 40)) };
  }

  async fetchHeader(o: { account: AccountPayload; folder: string; uid: number }): Promise<{ header?: MessageHeader | null }> {
    await this.delay();
    const msg = (this.box(o.account)[o.folder] || []).find((m) => m.header.uid === o.uid);
    return { header: msg ? { ...msg.header } : null };
  }
}
