package com.anectta.mail.engine;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import com.anectta.mail.engine.AccountDiscovery.ServerSpec;
import com.icegreen.greenmail.util.GreenMail;
import com.icegreen.greenmail.util.ServerSetupTest;

import org.junit.Test;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Descoberta automática dos servidores. A rede é simulada (nenhum dado sai do computador),
 * exceto o teste de portas, que conversa com um servidor IMAP/SMTP de teste local (GreenMail).
 */
public class AccountDiscoveryTest {

    /** Rede de mentira: páginas por URL e servidores que respondem ("host:porta"). */
    private static final class FakeNet implements AccountDiscovery.Network {
        final Map<String, String> pages = new HashMap<>();
        final Set<String> alive = new HashSet<>();
        final List<String> calls = Collections.synchronizedList(new ArrayList<>());

        @Override
        public String get(String url, Map<String, String> headers, int timeoutMs) {
            calls.add(url);
            return pages.get(url);
        }

        @Override
        public boolean probe(ServerSpec spec, int timeoutMs) {
            calls.add("probe " + spec.host + ":" + spec.port);
            return alive.contains(spec.host + ":" + spec.port);
        }
    }

    private static final String DOH_GOOGLE = "https://dns.google/resolve?name=empresa.test&type=MX";
    private static final String DOH_CLOUDFLARE = "https://cloudflare-dns.com/dns-query?name=empresa.test&type=MX";
    private static final String ISPDB = "https://autoconfig.thunderbird.net/v1.1/empresa.test";
    private static final String SEM_MX = "{\"Status\":0,\"TC\":false,\"Question\":[{\"name\":\"empresa.test.\",\"type\":15}],"
            + "\"Authority\":[{\"name\":\"empresa.test.\",\"type\":6,\"TTL\":300,\"data\":\"ns1.empresa.test. adm.empresa.test. 1 2 3 4 5\"}]}";

    private static String mx(String... records) {
        StringBuilder sb = new StringBuilder("{\"Status\":0,\"Question\":[{\"name\":\"empresa.test.\",\"type\":15}],\"Answer\":[");
        for (int i = 0; i < records.length; i++) {
            if (i > 0) sb.append(',');
            sb.append("{\"name\":\"empresa.test.\",\"type\":15,\"TTL\":300,\"data\":\"").append(records[i]).append("\"}");
        }
        return sb.append("]}").toString();
    }

    private static String xml(String inner) {
        return "<?xml version=\"1.0\"?><clientConfig version=\"1.1\"><emailProvider id=\"x\">" + inner
                + "</emailProvider></clientConfig>";
    }

    private static String server(String tag, String type, String host, int port, String socket) {
        return "<" + tag + " type=\"" + type + "\"><hostname>" + host + "</hostname><port>" + port
                + "</port><socketType>" + socket + "</socketType><username>%EMAILADDRESS%</username></" + tag + ">";
    }

    @Test
    public void provedorConhecidoNaoUsaARede() {
        FakeNet net = new FakeNet();
        AccountDiscovery.Result r = new AccountDiscovery(net).discover("  Fulano@Gmail.com ");
        assertTrue(r.found);
        assertEquals(AccountDiscovery.SOURCE_KNOWN, r.source);
        assertEquals("gmail", r.providerId);
        assertEquals("imap.gmail.com", r.incoming.host);
        assertEquals(993, r.incoming.port);
        assertEquals("ssl", r.incoming.security);
        assertEquals("smtp.gmail.com", r.outgoing.host);
        assertEquals(465, r.outgoing.port);
        assertEquals("google", r.oauth);
        assertTrue(r.appPassword);
        assertTrue("nada deve sair do aparelho", net.calls.isEmpty());

        AccountDiscovery.Result uol = new AccountDiscovery(net).discover("cliente@uol.com.br");
        assertEquals("uol", uol.providerId);
        assertEquals("smtps.uol.com.br", uol.outgoing.host);
        assertEquals(587, uol.outgoing.port);
        assertEquals("starttls", uol.outgoing.security);
    }

    @Test
    public void basePublicaPrefereConexaoCriptografada() {
        FakeNet net = new FakeNet();
        net.pages.put(ISPDB, xml(
                server("incomingServer", "pop3", "pop.%EMAILDOMAIN%", 995, "SSL")
                        + server("incomingServer", "imap", "imap.%EMAILDOMAIN%", 143, "STARTTLS")
                        + server("incomingServer", "imap", "imap.%EMAILDOMAIN%", 993, "SSL")
                        + server("outgoingServer", "smtp", "smtp.%EMAILDOMAIN%", 587, "STARTTLS")
                        + server("outgoingServer", "smtp", "smtp.%EMAILDOMAIN%", 465, "SSL")));
        net.pages.put(DOH_GOOGLE, SEM_MX);
        AccountDiscovery.Result r = new AccountDiscovery(net).discover("voce@empresa.test");
        assertTrue(r.found);
        assertEquals(AccountDiscovery.SOURCE_PUBLIC_DB, r.source);
        assertEquals("empresa.test", r.providerName);
        assertEquals("imap", r.incoming.protocol);
        assertEquals("imap.empresa.test", r.incoming.host);
        assertEquals(993, r.incoming.port);
        assertEquals("ssl", r.incoming.security);
        assertEquals(465, r.outgoing.port);
        // Só o domínio vai para a internet, nunca o endereço completo
        for (String call : net.calls) assertFalse(call, call.contains("voce"));
    }

    @Test
    public void dominioQueSoTemPop3NaoServeNoCelular() {
        FakeNet net = new FakeNet();
        net.pages.put(ISPDB, xml(server("incomingServer", "pop3", "pop.empresa.test", 995, "SSL")
                + server("outgoingServer", "smtp", "smtp.empresa.test", 465, "SSL")));
        net.pages.put(DOH_GOOGLE, SEM_MX);
        AccountDiscovery.Result r = new AccountDiscovery(net).discover("voce@empresa.test");
        assertFalse(r.found);
        assertTrue(r.pop3Only);
        assertTrue(r.trail.toString(), r.trail.contains("o domínio publica só POP3"));
        // O teste de portas não tenta POP3
        for (String call : net.calls) assertFalse(call, call.contains(":995"));
    }

    @Test
    public void dominioProprioHospedadoNoGoogle() {
        FakeNet net = new FakeNet();
        net.pages.put(DOH_GOOGLE, mx("10 alt1.aspmx.l.google.com.", "1 aspmx.l.google.com."));
        AccountDiscovery.Result r = new AccountDiscovery(net).discover("voce@empresa.test");
        assertTrue(r.found);
        assertEquals(AccountDiscovery.SOURCE_MX, r.source);
        assertEquals("gmail", r.providerId);
        assertTrue(r.trail.toString(), r.trail.contains("MX do domínio: aspmx.l.google.com"));
    }

    @Test
    public void mxPeloCloudflareQuandoOGoogleNaoResponde() {
        FakeNet net = new FakeNet();
        net.pages.put(DOH_CLOUDFLARE, mx("0 empresa-test.mail.protection.outlook.com."));
        AccountDiscovery.Result r = new AccountDiscovery(net).discover("voce@empresa.test");
        assertEquals("m365", r.providerId);
        assertEquals("microsoft", r.oauth);
        assertEquals(587, r.outgoing.port);
    }

    @Test
    public void hospedagemEncontradaPelaBasePublicaDoMx() {
        FakeNet net = new FakeNet();
        net.pages.put(DOH_GOOGLE, mx("10 mx1.hospedagem-exemplo.com.br."));
        net.pages.put("https://autoconfig.thunderbird.net/v1.1/hospedagem-exemplo.com.br", xml(
                server("incomingServer", "imap", "imap.%EMAILDOMAIN%", 993, "SSL")
                        + server("outgoingServer", "smtp", "smtp.%EMAILDOMAIN%", 587, "STARTTLS")));
        AccountDiscovery.Result r = new AccountDiscovery(net).discover("voce@empresa.test");
        assertTrue(r.found);
        assertEquals(AccountDiscovery.SOURCE_MX, r.source);
        assertEquals("hospedagem-exemplo.com.br", r.providerName);
        assertEquals("imap.empresa.test", r.incoming.host);
        assertEquals("starttls", r.outgoing.security);
    }

    @Test
    public void testeDePortasNaOrdemDePreferencia() {
        FakeNet net = new FakeNet();
        net.pages.put(DOH_GOOGLE, SEM_MX);
        net.alive.add("mail.empresa.test:993");
        net.alive.add("imap.empresa.test:143");
        net.alive.add("smtp.empresa.test:587");
        AccountDiscovery.Result r = new AccountDiscovery(net).discover("voce@empresa.test");
        assertTrue(r.found);
        assertEquals(AccountDiscovery.SOURCE_PORTS, r.source);
        assertEquals("mail.empresa.test", r.incoming.host);
        assertEquals(993, r.incoming.port);
        assertEquals("ssl", r.incoming.security);
        assertEquals("smtp.empresa.test", r.outgoing.host);
        assertEquals(587, r.outgoing.port);
        assertEquals("starttls", r.outgoing.security);
    }

    @Test
    public void nadaEncontradoDevolveOQueAchou() {
        FakeNet net = new FakeNet();
        net.pages.put(DOH_GOOGLE, "{\"Status\":3,\"Question\":[{\"name\":\"empresa.test.\",\"type\":15}]}");
        net.alive.add("imap.empresa.test:993");
        AccountDiscovery.Result r = new AccountDiscovery(net).discover("voce@empresa.test");
        assertFalse(r.found);
        assertNotNull(r.incoming);
        assertNull(r.outgoing);
        assertTrue(r.trail.toString(), r.trail.contains("domínio sem registro MX"));
        assertEquals("nenhum servidor comum respondeu", r.trail.get(r.trail.size() - 1));
    }

    @Test
    public void enderecoInvalido() {
        AccountDiscovery.Result r = new AccountDiscovery(new FakeNet()).discover("sem-arroba");
        assertFalse(r.found);
        assertEquals("endereço de e-mail inválido", r.trail.get(0));
    }

    @Test
    public void leituraDasRespostas() {
        assertNull(AccountDiscovery.parseDohMx("<html>erro</html>"));
        assertTrue(AccountDiscovery.parseDohMx(SEM_MX).isEmpty());
        List<AccountDiscovery.Mx> list = AccountDiscovery.parseDohMx(mx("20 B.Exemplo.com.", "5 a.exemplo.com."));
        assertEquals(2, list.size());
        assertEquals("b.exemplo.com", list.get(0).exchange);
        assertEquals(20, list.get(0).priority);
        assertEquals("google.com", AccountDiscovery.baseDomainOf("aspmx.l.google.com."));
        assertEquals("hospedagem.com.br", AccountDiscovery.baseDomainOf("mx1.hospedagem.com.br"));
        assertEquals("exemplo.com", AccountDiscovery.baseDomainOf("exemplo.com"));
        assertTrue(AccountDiscovery.greetingMatches("imap", "* OK IMAP pronto"));
        assertTrue(AccountDiscovery.greetingMatches("imap", "* PREAUTH ok"));
        assertTrue(AccountDiscovery.greetingMatches("smtp", "220 smtp pronto"));
        assertFalse(AccountDiscovery.greetingMatches("imap", "220 smtp pronto"));
        assertFalse(AccountDiscovery.greetingMatches("smtp", "* OK IMAP pronto"));
    }

    @Test
    public void testeDePortaDeVerdade() {
        GreenMail greenMail = new GreenMail(ServerSetupTest.ALL);
        greenMail.start();
        try {
            AccountDiscovery.DefaultNetwork net = new AccountDiscovery.DefaultNetwork();
            int imap = ServerSetupTest.IMAP.getPort();
            int smtp = ServerSetupTest.SMTP.getPort();
            assertTrue(net.probe(new ServerSpec("imap", "127.0.0.1", imap, "starttls"), 3000));
            assertTrue(net.probe(new ServerSpec("smtp", "127.0.0.1", smtp, "starttls"), 3000));
            // Porta de SMTP não serve como IMAP
            assertFalse(net.probe(new ServerSpec("imap", "127.0.0.1", smtp, "starttls"), 3000));
            // Porta fechada
            assertFalse(net.probe(new ServerSpec("imap", "127.0.0.1", 1, "ssl"), 3000));
            // Certificado não confiável (o de teste é autoassinado): não conta como servidor encontrado
            assertFalse(net.probe(new ServerSpec("imap", "127.0.0.1", ServerSetupTest.IMAPS.getPort(), "ssl"), 3000));
        } finally {
            greenMail.stop();
        }
    }
}
