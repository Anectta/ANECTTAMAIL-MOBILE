package com.anectta.mail.engine;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import com.anectta.mail.engine.MailModels.FolderInfo;
import com.anectta.mail.engine.MailModels.HeaderPage;
import com.anectta.mail.engine.MailModels.MessageBody;
import com.anectta.mail.engine.MailModels.MessageHeader;
import com.anectta.mail.engine.MailModels.OutgoingMessage;
import com.anectta.mail.engine.MailModels.SendResult;
import com.icegreen.greenmail.util.GreenMail;
import com.icegreen.greenmail.util.ServerSetupTest;

import org.junit.After;
import org.junit.Before;
import org.junit.Test;

import java.io.File;
import java.util.Arrays;
import java.util.Base64;
import java.util.Collections;
import java.util.List;
import java.util.Properties;

import jakarta.activation.DataHandler;
import jakarta.mail.Message;
import jakarta.mail.Session;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeBodyPart;
import jakarta.mail.internet.MimeMessage;
import jakarta.mail.internet.MimeMultipart;
import jakarta.mail.util.ByteArrayDataSource;

/**
 * Testa o motor de e-mail contra um servidor IMAP/SMTP real em memória (GreenMail).
 * Nenhum dado sai do computador.
 */
public class MailEngineTest {

    private static final String USER = "teste@anectta.test";
    private static final String PASS = "senha-segura";

    private GreenMail greenMail;
    private MailEngine engine;

    @Before
    public void setUp() throws Exception {
        greenMail = new GreenMail(ServerSetupTest.SMTP_IMAP);
        greenMail.start();
        greenMail.setUser(USER, USER, PASS);
        greenMail.setUser("cliente@empresa.test", "cliente@empresa.test", "x");
        engine = new MailEngine();
        // Pastas padrão em português (como em muitos provedores brasileiros)
        for (String name : Arrays.asList("Itens Enviados", "Lixeira", "Arquivo", "Rascunhos", "Spam", "Projetos")) {
            greenMail.getManagers().getImapHostManager()
                    .createMailbox(greenMail.getManagers().getUserManager().getUser(USER), name);
        }
    }

    @After
    public void tearDown() {
        engine.closeAll();
        greenMail.stop();
    }

    private MailAccount account() {
        MailAccount a = new MailAccount();
        a.email = USER;
        a.displayName = "Teste Anectta";
        a.password = PASS;
        a.imapHost = "127.0.0.1";
        a.imapPort = ServerSetupTest.IMAP.getPort();
        a.imapSecurity = MailAccount.Security.NONE;
        a.smtpHost = "127.0.0.1";
        a.smtpPort = ServerSetupTest.SMTP.getPort();
        a.smtpSecurity = MailAccount.Security.NONE;
        return a;
    }

    private void deliverText(String subject, String body) throws Exception {
        MimeMessage m = new MimeMessage(Session.getInstance(new Properties()));
        m.setFrom(new InternetAddress("cliente@empresa.test", "Cliente Exemplo", "UTF-8"));
        m.setRecipients(Message.RecipientType.TO, USER);
        m.setSubject(subject, "UTF-8");
        m.setText(body, "UTF-8");
        m.saveChanges();
        greenMail.getManagers().getUserManager().getUser(USER).deliver(m);
    }

    private void deliverRich() throws Exception {
        Session s = Session.getInstance(new Properties());
        MimeMessage m = new MimeMessage(s);
        m.setFrom(new InternetAddress("financeiro@empresa.test", "Financeiro Ação", "UTF-8"));
        m.setRecipients(Message.RecipientType.TO, USER);
        m.setSubject("Fatura de dezembro — ação necessária", "UTF-8");

        MimeMultipart alt = new MimeMultipart("alternative");
        MimeBodyPart plain = new MimeBodyPart();
        plain.setText("Olá, segue a fatura.", "UTF-8");
        MimeBodyPart html = new MimeBodyPart();
        html.setText("<p>Olá, segue a <b>fatura</b>.</p><img src=\"cid:logo123\">", "UTF-8", "html");
        alt.addBodyPart(plain);
        alt.addBodyPart(html);
        MimeBodyPart altWrapper = new MimeBodyPart();
        altWrapper.setContent(alt);

        MimeMultipart related = new MimeMultipart("related");
        related.addBodyPart(altWrapper);
        MimeBodyPart image = new MimeBodyPart();
        byte[] png = Base64.getDecoder().decode(
                "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==");
        image.setDataHandler(new DataHandler(new ByteArrayDataSource(png, "image/png")));
        image.setContentID("<logo123>");
        image.setDisposition(MimeBodyPart.INLINE);
        related.addBodyPart(image);
        MimeBodyPart relatedWrapper = new MimeBodyPart();
        relatedWrapper.setContent(related);

        MimeMultipart mixed = new MimeMultipart("mixed");
        mixed.addBodyPart(relatedWrapper);
        MimeBodyPart pdf = new MimeBodyPart();
        pdf.setDataHandler(new DataHandler(new ByteArrayDataSource("%PDF-1.4 teste".getBytes(), "application/pdf")));
        pdf.setFileName("fatura-dezembro.pdf");
        pdf.setDisposition(MimeBodyPart.ATTACHMENT);
        mixed.addBodyPart(pdf);

        m.setContent(mixed);
        m.saveChanges();
        greenMail.getManagers().getUserManager().getUser(USER).deliver(m);
    }

    private FolderInfo folder(List<FolderInfo> list, String role) {
        for (FolderInfo f : list) if (role.equals(f.role)) return f;
        return null;
    }

    @Test
    public void testaConexaoComSucesso() throws Exception {
        deliverText("Oi", "Olá");
        String msg = engine.testConnection(account());
        assertTrue(msg, msg.contains("1 mensagem"));
    }

    @Test
    public void senhaErradaDaMensagemClara() {
        MailAccount a = account();
        a.password = "errada";
        try {
            engine.testConnection(a);
            fail("deveria falhar");
        } catch (MailException e) {
            assertTrue(e.getMessage(), e.getMessage().contains("Usuário ou senha incorretos (IMAP)"));
        }
    }

    @Test
    public void servidorInexistenteDaMensagemClara() {
        MailAccount a = account();
        a.imapHost = "servidor-que-nao-existe.invalid";
        try {
            engine.testConnection(a);
            fail("deveria falhar");
        } catch (MailException e) {
            assertTrue(e.getMessage(), e.getMessage().contains("não encontrado"));
        }
    }

    @Test
    public void listaPastasComPapeisEmPortugues() throws Exception {
        List<FolderInfo> folders = engine.listFolders(account());
        assertEquals("INBOX", folders.get(0).path);
        assertEquals(MailModels.ROLE_INBOX, folders.get(0).role);
        assertEquals("Itens Enviados", folder(folders, MailModels.ROLE_SENT).name);
        assertEquals("Lixeira", folder(folders, MailModels.ROLE_TRASH).name);
        assertEquals("Arquivo", folder(folders, MailModels.ROLE_ARCHIVE).name);
        assertEquals("Rascunhos", folder(folders, MailModels.ROLE_DRAFTS).name);
        assertEquals("Spam", folder(folders, MailModels.ROLE_JUNK).name);
        FolderInfo projetos = null;
        for (FolderInfo f : folders) if ("Projetos".equals(f.name)) projetos = f;
        assertNotNull(projetos);
        assertEquals(MailModels.ROLE_OTHER, projetos.role);
    }

    @Test
    public void paginaCabecalhosDoMaisNovoParaOMaisAntigo() throws Exception {
        for (int i = 1; i <= 7; i++) deliverText("Mensagem " + i, "corpo " + i);
        HeaderPage p1 = engine.fetchHeaders(account(), "INBOX", 3, 0);
        assertEquals(7, p1.total);
        assertEquals(3, p1.messages.size());
        assertEquals("Mensagem 7", p1.messages.get(0).subject);
        assertEquals("Mensagem 5", p1.messages.get(2).subject);
        assertTrue(p1.hasMore);
        assertEquals("Cliente Exemplo", p1.messages.get(0).from.name);
        assertEquals("cliente@empresa.test", p1.messages.get(0).from.email);
        assertFalse(p1.messages.get(0).seen);

        long oldest = p1.messages.get(2).uid;
        HeaderPage p2 = engine.fetchHeaders(account(), "INBOX", 3, oldest);
        assertEquals("Mensagem 4", p2.messages.get(0).subject);
        assertEquals("Mensagem 2", p2.messages.get(2).subject);
        assertTrue(p2.hasMore);

        HeaderPage p3 = engine.fetchHeaders(account(), "INBOX", 3, p2.messages.get(2).uid);
        assertEquals(1, p3.messages.size());
        assertEquals("Mensagem 1", p3.messages.get(0).subject);
        assertFalse(p3.hasMore);
    }

    @Test
    public void corpoComHtmlImagemEmbutidaEAnexo() throws Exception {
        deliverRich();
        HeaderPage page = engine.fetchHeaders(account(), "INBOX", 10, 0);
        MessageHeader h = page.messages.get(0);
        assertEquals("Fatura de dezembro — ação necessária", h.subject);
        assertEquals("Financeiro Ação", h.from.name);
        assertTrue(h.hasAttachments);

        MessageBody body = engine.fetchBody(account(), "INBOX", h.uid, true);
        assertEquals("Olá, segue a fatura.", body.text.trim());
        assertTrue(body.html, body.html.contains("<b>fatura</b>"));
        assertTrue("imagem cid: deve virar data URI", body.html.contains("data:image/png;base64,"));
        assertFalse(body.html.contains("cid:logo123"));

        MailModels.AttachmentInfo pdf = null;
        for (MailModels.AttachmentInfo a : body.attachments) if (!a.inline) pdf = a;
        assertNotNull(pdf);
        assertEquals("fatura-dezembro.pdf", pdf.name);
        assertEquals("application/pdf", pdf.contentType);

        // Abrir com markSeen=true marca como lida no servidor
        assertTrue(engine.fetchHeaders(account(), "INBOX", 10, 0).messages.get(0).seen);
    }

    @Test
    public void marcaLidaEEstrelaNoServidor() throws Exception {
        deliverText("Importante", "x");
        long uid = engine.fetchHeaders(account(), "INBOX", 10, 0).messages.get(0).uid;
        engine.setFlags(account(), "INBOX", new long[] {uid}, true, true);
        MessageHeader h = engine.fetchHeaders(account(), "INBOX", 10, 0).messages.get(0);
        assertTrue(h.seen);
        assertTrue(h.flagged);
        engine.setFlags(account(), "INBOX", new long[] {uid}, false, null);
        h = engine.fetchHeaders(account(), "INBOX", 10, 0).messages.get(0);
        assertFalse(h.seen);
        assertTrue("estrela não deve mudar", h.flagged);
    }

    @Test
    public void moveEExcluiNoServidor() throws Exception {
        deliverText("Para arquivar", "a");
        deliverText("Para excluir", "b");
        List<MessageHeader> inbox = engine.fetchHeaders(account(), "INBOX", 10, 0).messages;
        long arquivar = inbox.get(1).uid;
        long excluir = inbox.get(0).uid;

        engine.moveMessages(account(), "INBOX", new long[] {arquivar}, "Arquivo");
        engine.deleteMessages(account(), "INBOX", new long[] {excluir}, "Lixeira");

        assertEquals(0, engine.fetchHeaders(account(), "INBOX", 10, 0).total);
        assertEquals("Para arquivar", engine.fetchHeaders(account(), "Arquivo", 10, 0).messages.get(0).subject);
        HeaderPage trash = engine.fetchHeaders(account(), "Lixeira", 10, 0);
        assertEquals("Para excluir", trash.messages.get(0).subject);

        // Excluir de dentro da Lixeira apaga de vez
        engine.deleteMessages(account(), "Lixeira", new long[] {trash.messages.get(0).uid}, "Lixeira");
        assertEquals(0, engine.fetchHeaders(account(), "Lixeira", 10, 0).total);
    }

    @Test
    public void enviaPorSmtpEGuardaCopiaEmEnviados() throws Exception {
        OutgoingMessage out = new OutgoingMessage();
        out.to = Collections.singletonList("Cliente <cliente@empresa.test>");
        out.subject = "Proposta comercial — revisão";
        out.text = "Segue a proposta revisada.";
        out.html = "<p>Segue a proposta <b>revisada</b>.</p>";
        out.inReplyTo = "<original@empresa.test>";
        out.references = "<original@empresa.test>";

        SendResult r = engine.send(account(), out);
        assertTrue(r.messageId.length() > 0);
        assertTrue(r.savedToSent);
        assertEquals("Itens Enviados", r.sentFolderPath);

        assertTrue(greenMail.waitForIncomingEmail(5000, 1));
        MimeMessage received = greenMail.getReceivedMessagesForDomain("empresa.test")[0];
        assertEquals("Proposta comercial — revisão", received.getSubject());
        assertEquals("<original@empresa.test>", received.getHeader("In-Reply-To")[0]);
        assertEquals("Teste Anectta", ((InternetAddress) received.getFrom()[0]).getPersonal());

        HeaderPage sent = engine.fetchHeaders(account(), "Itens Enviados", 10, 0);
        assertEquals(1, sent.total);
        assertTrue(sent.messages.get(0).seen);
    }

    private MimeMessage newMessage(String subject) throws Exception {
        MimeMessage m = new MimeMessage(Session.getInstance(new Properties()));
        m.setFrom(new InternetAddress("news@lista.test", "Lista Exemplo", "UTF-8"));
        m.setRecipients(Message.RecipientType.TO, USER);
        m.setSubject(subject, "UTF-8");
        return m;
    }

    private void deliver(MimeMessage m) throws Exception {
        m.saveChanges();
        greenMail.getManagers().getUserManager().getUser(USER).deliver(m);
    }

    private MessageHeader bySubject(List<MessageHeader> list, String subject) {
        for (MessageHeader h : list) if (subject.equals(h.subject)) return h;
        fail("mensagem não encontrada: " + subject);
        return null;
    }

    @Test
    public void anexoDetectadoPelaEstruturaSemFalsoPositivo() throws Exception {
        // "mixed" só com texto: antes era marcado como anexo
        MimeMessage soTexto = newMessage("Sem anexo");
        MimeMultipart mixed = new MimeMultipart("mixed");
        MimeBodyPart texto = new MimeBodyPart();
        texto.setText("Só texto.", "UTF-8");
        mixed.addBodyPart(texto);
        soTexto.setContent(mixed);
        deliver(soTexto);

        // Imagem embutida no corpo (cid:), mesmo com nome de arquivo: não é anexo
        MimeMessage comLogo = newMessage("Com logo");
        MimeMultipart related = new MimeMultipart("related");
        MimeBodyPart html = new MimeBodyPart();
        html.setText("<p>Oi</p><img src=\"cid:logo1\">", "UTF-8", "html");
        related.addBodyPart(html);
        MimeBodyPart logo = new MimeBodyPart();
        byte[] png = Base64.getDecoder().decode(
                "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==");
        logo.setDataHandler(new DataHandler(new ByteArrayDataSource(png, "image/png")));
        logo.setContentID("<logo1>");
        logo.setFileName("logo.png");
        logo.setDisposition(MimeBodyPart.INLINE);
        related.addBodyPart(logo);
        comLogo.setContent(related);
        deliver(comLogo);

        deliverRich(); // tem um PDF anexado

        List<MessageHeader> list = engine.fetchHeaders(account(), "INBOX", 10, 0).messages;
        assertFalse(bySubject(list, "Sem anexo").hasAttachments);
        assertFalse(bySubject(list, "Com logo").hasAttachments);
        assertTrue(bySubject(list, "Fatura de dezembro — ação necessária").hasAttachments);
    }

    @Test
    public void buscaNoServidorPorTextoNaoLidasEEstrela() throws Exception {
        deliverText("Proposta comercial", "valores em anexo");
        deliverText("Reuniao de sexta", "pauta da reuniao");
        deliverText("Outro assunto", "texto com a proposta no corpo");

        HeaderPage porTexto = engine.searchHeaders(account(), "INBOX", "proposta", false, false, 50);
        assertEquals(2, porTexto.total);
        assertEquals("Outro assunto", porTexto.messages.get(0).subject);
        assertEquals("Proposta comercial", porTexto.messages.get(1).subject);
        assertFalse(porTexto.hasMore);

        long reuniao = bySubject(engine.fetchHeaders(account(), "INBOX", 10, 0).messages, "Reuniao de sexta").uid;
        engine.setFlags(account(), "INBOX", new long[] {reuniao}, true, true);

        HeaderPage comEstrela = engine.searchHeaders(account(), "INBOX", "", false, true, 50);
        assertEquals(1, comEstrela.total);
        assertEquals("Reuniao de sexta", comEstrela.messages.get(0).subject);

        HeaderPage naoLidas = engine.searchHeaders(account(), "INBOX", "", true, false, 50);
        assertEquals(2, naoLidas.total);

        // Limite: devolve as mais novas e avisa que há mais
        HeaderPage limitada = engine.searchHeaders(account(), "INBOX", "", true, false, 1);
        assertEquals(1, limitada.messages.size());
        assertEquals("Outro assunto", limitada.messages.get(0).subject);
        assertTrue(limitada.hasMore);

        try {
            engine.searchHeaders(account(), "INBOX", "  ", false, false, 50);
            fail("busca vazia deveria falhar");
        } catch (MailException e) {
            assertTrue(e.getMessage().contains("buscar"));
        }
    }

    @Test
    public void respostaVaiParaOReplyToECabecalhosDeCancelamento() throws Exception {
        MimeMessage m = newMessage("Novidades da semana");
        m.setReplyTo(new InternetAddress[] {new InternetAddress("atendimento@lista.test")});
        m.setHeader("List-Unsubscribe", "<mailto:sair@lista.test?subject=sair>,\r\n <https://lista.test/sair/123>");
        m.setHeader("List-Unsubscribe-Post", "List-Unsubscribe=One-Click");
        m.setText("Confira as novidades.", "UTF-8");
        deliver(m);
        deliverText("Sem lista", "texto");

        List<MessageHeader> list = engine.fetchHeaders(account(), "INBOX", 10, 0).messages;
        MessageHeader news = bySubject(list, "Novidades da semana");
        assertEquals("atendimento@lista.test", news.replyTo.get(0).email);
        // Sem Reply-To, as respostas vão para o próprio remetente
        assertEquals("cliente@empresa.test", bySubject(list, "Sem lista").replyTo.get(0).email);

        MessageBody body = engine.fetchBody(account(), "INBOX", news.uid, false);
        assertTrue(body.listUnsubscribe, body.listUnsubscribe.contains("<https://lista.test/sair/123>"));
        assertFalse("sem quebras de linha", body.listUnsubscribe.contains("\n"));
        assertEquals("List-Unsubscribe=One-Click", body.listUnsubscribePost);

        MessageBody semLista = engine.fetchBody(account(), "INBOX", bySubject(list, "Sem lista").uid, false);
        assertEquals("", semLista.listUnsubscribe);
    }

    @Test
    public void baixaAnexoParaArquivoNoAparelho() throws Exception {
        deliverRich();
        MessageHeader h = engine.fetchHeaders(account(), "INBOX", 10, 0).messages.get(0);
        MailModels.AttachmentInfo pdf = null;
        for (MailModels.AttachmentInfo a : engine.fetchBody(account(), "INBOX", h.uid, false).attachments) {
            if (!a.inline) pdf = a;
        }
        assertNotNull(pdf);

        File dir = java.nio.file.Files.createTempDirectory("anexos").toFile();
        File saved = engine.saveAttachment(account(), "INBOX", h.uid, pdf.partId, dir, pdf.name);
        assertTrue(saved.isFile());
        assertTrue(saved.getName(), saved.getName().endsWith("fatura-dezembro.pdf"));
        assertEquals("%PDF-1.4 teste", new String(java.nio.file.Files.readAllBytes(saved.toPath()), "UTF-8"));
        assertFalse("sem arquivo temporário sobrando", new File(dir, saved.getName() + ".part").exists());

        try {
            engine.saveAttachment(account(), "INBOX", h.uid, "9", dir, "x");
            fail("parte inexistente deveria falhar");
        } catch (MailException e) {
            assertTrue(e.getMessage().contains("não encontrado"));
        }
        assertEquals("a_b_c.pdf", MailEngine.safeFileName("a/b\\c.pdf"));
        assertEquals("anexo", MailEngine.safeFileName("  "));
    }

    @Test
    public void enviaComAnexo() throws Exception {
        File file = File.createTempFile("relatorio", ".txt");
        java.nio.file.Files.write(file.toPath(), "conteúdo do relatório".getBytes("UTF-8"));

        OutgoingMessage out = new OutgoingMessage();
        out.to = Collections.singletonList("cliente@empresa.test");
        out.subject = "Relatório";
        out.text = "Segue o relatório.";
        out.html = "<p>Segue o relatório.</p>";
        MailModels.OutgoingAttachment att = new MailModels.OutgoingAttachment();
        att.path = file.getAbsolutePath();
        att.name = "relatório de vendas.txt";
        att.contentType = "text/plain";
        out.attachments.add(att);
        engine.send(account(), out);

        assertTrue(greenMail.waitForIncomingEmail(5000, 1));
        MimeMessage received = greenMail.getReceivedMessagesForDomain("empresa.test")[0];
        assertTrue(received.isMimeType("multipart/mixed"));
        MimeMultipart mp = (MimeMultipart) received.getContent();
        assertEquals(2, mp.getCount());
        assertTrue(mp.getBodyPart(0).isMimeType("multipart/alternative"));
        assertEquals("relatório de vendas.txt", mp.getBodyPart(1).getFileName());
        java.io.InputStream in = mp.getBodyPart(1).getInputStream();
        java.io.ByteArrayOutputStream bytes = new java.io.ByteArrayOutputStream();
        byte[] buf = new byte[1024];
        int n;
        while ((n = in.read(buf)) != -1) bytes.write(buf, 0, n);
        assertEquals("conteúdo do relatório", new String(bytes.toByteArray(), "UTF-8").trim());

        // Arquivo que sumiu do aparelho: mensagem clara, nada é enviado
        att.path = new File(file.getParentFile(), "nao-existe.txt").getAbsolutePath();
        try {
            engine.send(account(), out);
            fail("deveria falhar");
        } catch (MailException e) {
            assertTrue(e.getMessage(), e.getMessage().contains("não está mais no aparelho"));
        }
    }

    @Test
    public void emailsNovosDesdeAUltimaVerificacao() throws Exception {
        deliverText("Antiga 1", "a");
        deliverText("Antiga 2", "b");

        // Primeira verificação: só marca o ponto de partida (e-mails antigos não viram aviso)
        MailModels.NewMail first = engine.fetchNewSince(account(), "INBOX", 0, 0, 20);
        assertTrue(first.baseline);
        assertTrue(first.messages.isEmpty());
        assertTrue(first.lastUid > 0);

        deliverText("Nova 1", "c");
        deliverText("Nova 2", "d");
        MailModels.NewMail second = engine.fetchNewSince(account(), "INBOX", first.uidValidity, first.lastUid, 20);
        assertFalse(second.baseline);
        assertEquals(2, second.messages.size());
        assertEquals("Nova 2", second.messages.get(0).subject);
        assertEquals("Nova 1", second.messages.get(1).subject);

        // Nada novo: nada volta (mesmo com o "UID n:*" do IMAP devolvendo a última)
        MailModels.NewMail third = engine.fetchNewSince(account(), "INBOX", second.uidValidity, second.lastUid, 20);
        assertTrue(third.messages.isEmpty());
        assertEquals(second.lastUid, third.lastUid);

        // Limite: só as mais recentes
        for (int i = 1; i <= 4; i++) deliverText("Lote " + i, "x");
        MailModels.NewMail limited = engine.fetchNewSince(account(), "INBOX", third.uidValidity, third.lastUid, 2);
        assertEquals(2, limited.messages.size());
        assertEquals("Lote 4", limited.messages.get(0).subject);

        // Pasta recriada no servidor (outro UIDVALIDITY): recomeça do ponto de partida
        assertTrue(engine.fetchNewSince(account(), "INBOX", first.uidValidity + 999, third.lastUid, 20).baseline);

        MessageHeader byUid = engine.fetchHeaderByUid(account(), "INBOX", second.messages.get(1).uid);
        assertEquals("Nova 1", byUid.subject);
        assertEquals(null, engine.fetchHeaderByUid(account(), "INBOX", 999999));
    }

    private void deliverReply(String subject, String messageId, String inReplyTo, String references) throws Exception {
        MimeMessage m = new MimeMessage(Session.getInstance(new Properties())) {
            @Override
            protected void updateMessageID() throws jakarta.mail.MessagingException {
                setHeader("Message-ID", messageId);
            }
        };
        m.setFrom(new InternetAddress("cliente@empresa.test", "Cliente Exemplo", "UTF-8"));
        m.setRecipients(Message.RecipientType.TO, USER);
        m.setSubject(subject, "UTF-8");
        if (inReplyTo != null) m.setHeader("In-Reply-To", inReplyTo);
        if (references != null) m.setHeader("References", references);
        m.setText("texto de " + subject, "UTF-8");
        deliver(m);
    }

    @Test
    public void conversaEmVariasPastas() throws Exception {
        // Você escreveu (fica em Enviados); o cliente respondeu duas vezes (Entrada)
        OutgoingMessage out = new OutgoingMessage();
        out.to = Collections.singletonList("cliente@empresa.test");
        out.subject = "Proposta comercial";
        out.text = "Segue a proposta.";
        SendResult sent = engine.send(account(), out);
        String original = sent.messageId;

        // Datas em segundos diferentes (a data de chegada do IMAP tem precisão de segundos)
        Thread.sleep(1100);
        deliverReply("Re: Proposta comercial", "<r1@empresa.test>", original, original);
        Thread.sleep(1100);
        deliverReply("Re: Proposta comercial", "<r2@empresa.test>", "<r1@empresa.test>", original + " <r1@empresa.test>");
        deliverText("Assunto sem relação", "outro");

        // Abrindo a última resposta: acha a original em Enviados e a primeira resposta na Entrada
        List<MessageHeader> thread = engine.fetchThread(account(), Arrays.asList("INBOX", "Itens Enviados", "Arquivo"),
                Arrays.asList("<r2@empresa.test>", original, "<r1@empresa.test>"), 40);
        assertEquals(3, thread.size());
        assertEquals("Itens Enviados", thread.get(0).folder);
        assertEquals("Proposta comercial", thread.get(0).subject);
        assertEquals("INBOX", thread.get(1).folder);
        assertEquals("<r1@empresa.test>", thread.get(1).messageId);
        assertEquals("<r2@empresa.test>", thread.get(2).messageId);

        // Pasta que não existe é ignorada; sem identificadores, nada volta
        assertEquals(3, engine.fetchThread(account(), Arrays.asList("INBOX", "Itens Enviados", "Nao Existe"),
                Collections.singletonList(original), 40).size());
        assertTrue(engine.fetchThread(account(), Collections.singletonList("INBOX"), Collections.<String>emptyList(), 40).isEmpty());
    }

    @Test
    public void semDestinatarioNaoEnvia() {
        try {
            engine.send(account(), new OutgoingMessage());
            fail("deveria falhar");
        } catch (MailException e) {
            assertTrue(e.getMessage().contains("destinatário"));
        }
    }
}
