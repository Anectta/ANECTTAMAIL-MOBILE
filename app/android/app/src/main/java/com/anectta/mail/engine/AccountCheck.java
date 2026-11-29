package com.anectta.mail.engine;

import java.net.ConnectException;
import java.net.NoRouteToHostException;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Properties;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import jakarta.mail.AuthenticationFailedException;
import jakarta.mail.Folder;
import jakarta.mail.MessagingException;
import jakarta.mail.Session;
import jakarta.mail.Store;
import jakarta.mail.Transport;

/**
 * Teste completo de uma conta (como no assistente do Anectta MAIL Desktop): entrada (IMAP) e
 * saída (SMTP) separadamente, com login, e explicação clara do problema quando algo falha.
 */
public final class AccountCheck {

    private static final int TEST_IO_TIMEOUT_MS = 20_000;

    private AccountCheck() {}

    /** Resultado de uma etapa (entrada ou saída). */
    public static final class Step {
        public boolean ok;
        /** Mensagem curta para o usuário. */
        public String message = "";
        /** O que fazer para resolver. */
        public String hint = "";
        /** Link de ajuda (ex.: como gerar senha de aplicativo). */
        public String helpUrl = "";
        public String helpLabel = "";
        /** auth, app-password, oauth-required, not-found, refused, timeout, tls-mismatch, certificate, unknown. */
        public String code = "";

        static Step ok(String message) {
            Step s = new Step();
            s.ok = true;
            s.message = message;
            return s;
        }

        static Step fail(String code, String message, String hint) {
            Step s = new Step();
            s.code = code;
            s.message = message;
            s.hint = hint == null ? "" : hint;
            return s;
        }
    }

    public static final class Result {
        public Step incoming;
        public Step outgoing;
    }

    /** Testa entrada e saída ao mesmo tempo. */
    public static Result run(MailAccount a) {
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            Future<Step> in = pool.submit(() -> testImap(a));
            Future<Step> out = pool.submit(() -> a.smtpHost == null || a.smtpHost.trim().isEmpty()
                    ? Step.fail("not-found", "Servidor de saída (SMTP) não informado.", "")
                    : testSmtp(a));
            Result r = new Result();
            r.incoming = await(in, a, "entrada", "imap", a.imapHost, a.imapPort);
            r.outgoing = await(out, a, "saída", "smtp", a.smtpHost, a.smtpPort);
            return r;
        } finally {
            pool.shutdownNow();
        }
    }

    private static Step await(Future<Step> f, MailAccount a, String kind, String protocol, String host, int port) {
        try {
            return f.get(TEST_IO_TIMEOUT_MS * 3L, TimeUnit.MILLISECONDS);
        } catch (Exception e) {
            return classify(new SocketTimeoutException("timed out"), kind, protocol, host, port, a.email);
        }
    }

    private static Properties withTestTimeout(Properties p, String proto) {
        p.put("mail." + proto + ".timeout", String.valueOf(TEST_IO_TIMEOUT_MS));
        p.put("mail." + proto + ".writetimeout", String.valueOf(TEST_IO_TIMEOUT_MS));
        return p;
    }

    static Step testImap(MailAccount a) {
        String proto = a.imapSecurity == MailAccount.Security.SSL ? "imaps" : "imap";
        Store store = null;
        try {
            Session session = Session.getInstance(withTestTimeout(MailEngine.imapProperties(a), proto));
            store = session.getStore(proto);
            store.connect(a.imapHost.trim(), a.imapPort, a.loginUser(), a.password);
            Folder inbox = store.getFolder("INBOX");
            inbox.open(Folder.READ_ONLY);
            int total = inbox.getMessageCount();
            inbox.close(false);
            return Step.ok("Recebimento OK (IMAP) — " + total + (total == 1 ? " mensagem" : " mensagens")
                    + " na Caixa de Entrada.");
        } catch (Exception e) {
            return classify(e, "entrada", "imap", a.imapHost, a.imapPort, a.email);
        } finally {
            if (store != null) {
                try {
                    store.close();
                } catch (MessagingException ignored) {
                    // nada a fazer
                }
            }
        }
    }

    static Step testSmtp(MailAccount a) {
        String proto = a.smtpSecurity == MailAccount.Security.SSL ? "smtps" : "smtp";
        Transport t = null;
        try {
            Session session = Session.getInstance(withTestTimeout(MailEngine.smtpProperties(a), proto));
            t = session.getTransport(proto);
            t.connect(a.smtpHost.trim(), a.smtpPort, a.loginUser(), a.password);
            return Step.ok("Envio OK (SMTP) — login aceito.");
        } catch (Exception e) {
            return classify(e, "saída", "smtp", a.smtpHost, a.smtpPort, a.email);
        } finally {
            if (t != null) {
                try {
                    t.close();
                } catch (MessagingException ignored) {
                    // nada a fazer
                }
            }
        }
    }

    // ------------------------------------------------------------------ explicação do erro

    /** Ajuda específica de cada provedor para senha de aplicativo. */
    static String[] appPasswordHelp(String email, String host) {
        String s = ((email == null ? "" : email) + " " + (host == null ? "" : host)).toLowerCase(Locale.ROOT);
        if (s.matches("(?s).*(@yahoo\\.|@ymail\\.com|@rocketmail\\.com|yahoo\\.com).*")) {
            return new String[] {"Yahoo", "https://login.yahoo.com/account/security"};
        }
        if (s.matches("(?s).*(gmail\\.com|googlemail\\.com|google\\.com).*")) {
            return new String[] {"Google", "https://myaccount.google.com/apppasswords"};
        }
        if (s.matches("(?s).*(@icloud\\.com|@me\\.com|@mac\\.com|mail\\.me\\.com|icloud\\.com).*")) {
            return new String[] {"Apple (iCloud)", "https://account.apple.com"};
        }
        if (s.matches("(?s).*(@aol\\.com|@aim\\.com|aol\\.com).*")) return new String[] {"AOL", "https://login.aol.com/account/security"};
        return null;
    }

    static boolean isMicrosoft(String email, String host) {
        String s = ((email == null ? "" : email) + " " + (host == null ? "" : host)).toLowerCase(Locale.ROOT);
        return s.matches("(?s).*(@outlook\\.|@hotmail\\.|@live\\.|@msn\\.com|office365\\.com|outlook\\.com).*");
    }

    private static List<Throwable> chain(Throwable e) {
        List<Throwable> out = new ArrayList<>();
        Set<Throwable> seen = new HashSet<>();
        Throwable cur = e;
        while (cur != null && seen.add(cur)) {
            out.add(cur);
            Throwable next = cur.getCause();
            if (next == null && cur instanceof MessagingException) next = ((MessagingException) cur).getNextException();
            cur = next;
        }
        return out;
    }

    private static boolean has(List<Throwable> chain, Class<?> type) {
        for (Throwable t : chain) if (type.isInstance(t)) return true;
        return false;
    }

    /** Traduz o erro técnico em mensagem + orientação (kind = "entrada" ou "saída"). */
    public static Step classify(Throwable e, String kind, String protocol, String host, int port, String email) {
        List<Throwable> chain = chain(e);
        StringBuilder sb = new StringBuilder();
        for (Throwable t : chain) sb.append(t.getClass().getSimpleName()).append(' ').append(t.getMessage()).append(' ');
        String text = sb.toString().toLowerCase(Locale.ROOT);
        String h = host == null ? "" : host.trim();
        String where = h + ":" + port;

        if (has(chain, UnknownHostException.class) || text.contains("unable to resolve host")) {
            return Step.fail("not-found", "Servidor de " + kind + " não encontrado (" + h + ").",
                    "Confira se o endereço do servidor está escrito corretamente. Se não souber, peça ao seu provedor de e-mail.");
        }
        if ((has(chain, ConnectException.class) || has(chain, NoRouteToHostException.class))
                && text.matches("(?s).*(refused|econnrefused).*")) {
            return Step.fail("refused", "O servidor de " + kind + " recusou a conexão na porta " + port + ".",
                    "A porta provavelmente está errada. Use \"Usar padrões\" ou confira a porta com o seu provedor.");
        }
        if (text.matches("(?s).*(certpathvalidator|trust anchor|pkix|verify identity|subject alternative|"
                + "certificate|self.signed|hostname .* not verified).*")) {
            return Step.fail("certificate",
                    "O certificado de segurança do servidor de " + kind + " não é reconhecido (" + h + ").",
                    "Confira o endereço do servidor: use o nome que o seu provedor informa (o certificado precisa "
                            + "ser desse endereço). Servidores com certificado próprio ainda não funcionam no celular.");
        }
        if (text.matches("(?s).*(unrecognized ssl message|plaintext connection|wrong.version.number|unexpected message|"
                + "packet length|unknown protocol|record.layer|tls_validate_record_header|starttls).*")) {
            return Step.fail("tls-mismatch", "Tipo de segurança não combina com a porta " + port + " do servidor de " + kind + ".",
                    "smtp".equals(protocol)
                            ? "Para SMTP: porta 465 usa SSL/TLS e porta 587 usa STARTTLS. Use \"Usar padrões\"."
                            : "Para IMAP: porta 993 usa SSL/TLS e 143 usa STARTTLS. Use \"Usar padrões\".");
        }
        if (has(chain, SocketTimeoutException.class)
                || text.matches("(?s).*(timed? ?out|etimedout|connection reset|socket closed|broken pipe|ehostunreach|"
                + "network is unreachable|connectexception|noroutetohost).*")) {
            return Step.fail("timeout", "O servidor de " + kind + " não respondeu (" + where + ").",
                    "A porta pode estar bloqueada pela rede ou o servidor está fora do ar. Tente outra porta com "
                            + "\"Usar padrões\" ou outra rede (Wi-Fi ou dados móveis).");
        }
        boolean authFailed = has(chain, AuthenticationFailedException.class) || text.matches(
                "(?s).*(authentication failed|authenticate failed|invalid credentials|login failed|auth.*fail|535|534|"
                        + "username and password not accepted|incorrect password|invalid login|logon failure|"
                        + "bad credentials|web login required|application-specific password|basicauthblocked).*");
        if (authFailed) {
            if (isMicrosoft(email, host)) {
                return Step.fail("oauth-required", "A Microsoft recusou o login com senha no servidor de " + kind + ".",
                        "Contas Microsoft (Outlook, Hotmail, Live e Microsoft 365) exigem o login pelo navegador "
                                + "(OAuth 2.0), que ainda não está disponível no app do celular.");
            }
            String[] help = appPasswordHelp(email, host);
            if (help != null) {
                Step s = Step.fail("app-password", help[0] + " recusou o login no servidor de " + kind + ".",
                        help[0] + " exige uma \"senha de aplicativo\" para programas de e-mail — a senha normal da "
                                + "conta não funciona. Gere uma e use-a aqui.");
                s.helpUrl = help[1];
                s.helpLabel = "Gerar senha de aplicativo (" + help[0] + ")";
                return s;
            }
            return Step.fail("auth", "Usuário ou senha incorretos no servidor de " + kind + ".",
                    "Confira a senha (letras maiúsculas/minúsculas) e se o usuário é o e-mail completo.");
        }
        String detail = MailErrors.rootMessage(e);
        return Step.fail("unknown", "Não foi possível conectar ao servidor de " + kind + " (" + where + ").",
                detail.length() > 300 ? detail.substring(0, 300) : detail);
    }
}
