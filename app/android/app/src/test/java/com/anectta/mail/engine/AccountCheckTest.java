package com.anectta.mail.engine;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import com.icegreen.greenmail.util.GreenMail;
import com.icegreen.greenmail.util.ServerSetupTest;

import org.junit.After;
import org.junit.Before;
import org.junit.Test;

import jakarta.mail.AuthenticationFailedException;

/** Teste completo da conta (entrada e saída separados) contra um servidor de teste local (GreenMail). */
public class AccountCheckTest {

    private static final String USER = "teste@anectta.test";
    private static final String PASS = "senha-segura";

    private GreenMail greenMail;

    @Before
    public void setUp() {
        greenMail = new GreenMail(ServerSetupTest.SMTP_IMAP);
        greenMail.start();
        greenMail.setUser(USER, USER, PASS);
    }

    @After
    public void tearDown() {
        greenMail.stop();
    }

    private MailAccount account() {
        MailAccount a = new MailAccount();
        a.email = USER;
        a.password = PASS;
        a.imapHost = "127.0.0.1";
        a.imapPort = ServerSetupTest.IMAP.getPort();
        a.imapSecurity = MailAccount.Security.NONE;
        a.smtpHost = "127.0.0.1";
        a.smtpPort = ServerSetupTest.SMTP.getPort();
        a.smtpSecurity = MailAccount.Security.NONE;
        return a;
    }

    @Test
    public void contaCertaRecebeEEnvia() {
        AccountCheck.Result r = AccountCheck.run(account());
        assertTrue(r.incoming.message, r.incoming.ok);
        assertEquals("Recebimento OK (IMAP) — 0 mensagens na Caixa de Entrada.", r.incoming.message);
        assertTrue(r.outgoing.message, r.outgoing.ok);
        assertEquals("Envio OK (SMTP) — login aceito.", r.outgoing.message);
    }

    @Test
    public void senhaErradaExplicaNaEntrada() {
        MailAccount a = account();
        a.password = "errada";
        AccountCheck.Step in = AccountCheck.run(a).incoming;
        assertFalse(in.ok);
        assertEquals("auth", in.code);
        assertEquals("Usuário ou senha incorretos no servidor de entrada.", in.message);
    }

    @Test
    public void semServidorDeSaida() {
        MailAccount a = account();
        a.smtpHost = " ";
        AccountCheck.Result r = AccountCheck.run(a);
        assertTrue(r.incoming.ok);
        assertFalse(r.outgoing.ok);
        assertEquals("Servidor de saída (SMTP) não informado.", r.outgoing.message);
    }

    @Test
    public void servidorInexistente() {
        MailAccount a = account();
        a.imapHost = "servidor-que-nao-existe.invalid";
        AccountCheck.Step in = AccountCheck.run(a).incoming;
        assertEquals("not-found", in.code);
        assertEquals("Servidor de entrada não encontrado (servidor-que-nao-existe.invalid).", in.message);
    }

    @Test
    public void portaFechada() {
        MailAccount a = account();
        a.imapPort = 1;
        AccountCheck.Step in = AccountCheck.run(a).incoming;
        assertEquals(in.message, "refused", in.code);
        assertTrue(in.hint, in.hint.contains("Usar padrões"));
    }

    @Test
    public void segurancaQueNaoCombinaComAPorta() {
        MailAccount a = account();
        a.imapSecurity = MailAccount.Security.SSL; // a porta de teste é sem SSL
        AccountCheck.Step in = AccountCheck.run(a).incoming;
        assertEquals(in.message + " / " + in.hint, "tls-mismatch", in.code);
    }

    @Test
    public void provedoresQueExigemSenhaDeAplicativo() {
        AccountCheck.Step g = AccountCheck.classify(
                new AuthenticationFailedException("[ALERT] Application-specific password required"),
                "entrada", "imap", "imap.gmail.com", 993, "fulano@gmail.com");
        assertEquals("app-password", g.code);
        assertEquals("Google recusou o login no servidor de entrada.", g.message);
        assertEquals("https://myaccount.google.com/apppasswords", g.helpUrl);
        assertEquals("Gerar senha de aplicativo (Google)", g.helpLabel);

        AccountCheck.Step y = AccountCheck.classify(new AuthenticationFailedException("535 bad"),
                "saída", "smtp", "smtp.mail.yahoo.com", 465, "fulano@yahoo.com.br");
        assertEquals("Yahoo recusou o login no servidor de saída.", y.message);
    }

    @Test
    public void microsoftExigeLoginPeloNavegador() {
        AccountCheck.Step m = AccountCheck.classify(new AuthenticationFailedException("AUTHENTICATE failed."),
                "entrada", "imap", "outlook.office365.com", 993, "fulano@hotmail.com");
        assertEquals("oauth-required", m.code);
        assertTrue(m.hint, m.hint.contains("OAuth 2.0"));
    }
}
