package com.anectta.mail.engine;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import javax.net.ssl.SSLParameters;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

/**
 * Descoberta automática dos servidores de e-mail a partir do endereço (mesma ordem do
 * Anectta MAIL Desktop; para em quem responder primeiro):
 *  1. Lista interna de provedores conhecidos (instantâneo, sem rede).
 *  2. Base pública de configurações de provedores (consulta só o DOMÍNIO — nunca o e-mail).
 *  3. Configuração publicada pelo próprio domínio (autoconfig).
 *  4. Registro MX do domínio (ex.: domínio próprio hospedado no Google, Microsoft, Locaweb...).
 *  5. Teste dos endereços e portas mais comuns (imap./mail./smtp. + 993/143/465/587).
 *
 * No celular só existe IMAP (sem POP3): servidores que só oferecem POP3 não contam como achados.
 * Não depende do Android: é testado na JVM. As chamadas são bloqueantes (use fora da thread de tela).
 */
public final class AccountDiscovery {

    public static final String SOURCE_KNOWN = "provedor-conhecido";
    public static final String SOURCE_PUBLIC_DB = "base-publica";
    public static final String SOURCE_DOMAIN = "dominio";
    public static final String SOURCE_MX = "registro-mx";
    public static final String SOURCE_PORTS = "teste-de-portas";

    private static final int HTTP_TIMEOUT_MS = 5_000;
    private static final int PROBE_TIMEOUT_MS = 4_000;

    /** Um servidor: protocolo ("imap", "pop3" ou "smtp"), endereço, porta e segurança ("ssl", "starttls", "none"). */
    public static final class ServerSpec {
        public final String protocol;
        public final String host;
        public final int port;
        public final String security;

        public ServerSpec(String protocol, String host, int port, String security) {
            this.protocol = protocol;
            this.host = host;
            this.port = port;
            this.security = security;
        }

        @Override
        public String toString() {
            return protocol + "://" + host + ":" + port + " (" + security + ")";
        }
    }

    public static final class Result {
        public boolean found;
        /** Como foi encontrado (para mostrar ao usuário). */
        public String source = "";
        /** Provedor reconhecido (mesmos ids do assistente do desktop), quando houver. */
        public String providerId = "";
        public String providerName = "";
        public ServerSpec incoming;
        public ServerSpec outgoing;
        /** Login pelo navegador disponível no provedor ("google" ou "microsoft"). */
        public String oauth = "";
        /** O provedor exige senha de aplicativo quando não se usa login pelo navegador. */
        public boolean appPassword;
        /** O domínio só oferece POP3 (o app do celular lê por IMAP). */
        public boolean pop3Only;
        /** Linhas de diagnóstico (o que foi tentado). */
        public final List<String> trail = new ArrayList<>();
    }

    /** Acesso à rede (trocável nos testes). */
    public interface Network {
        /** Conteúdo da URL (HTTPS), ou null se não respondeu / não é 2xx. */
        String get(String url, Map<String, String> headers, int timeoutMs);

        /** Abre a porta e espera a saudação do servidor (sem fazer login). */
        boolean probe(ServerSpec spec, int timeoutMs);
    }

    private static final class Preset {
        final String providerId;
        final String providerName;
        final ServerSpec incoming;
        final ServerSpec outgoing;
        final String oauth;
        final boolean appPassword;

        Preset(String providerId, String providerName, ServerSpec incoming, ServerSpec outgoing, String oauth, boolean appPassword) {
            this.providerId = providerId;
            this.providerName = providerName;
            this.incoming = incoming;
            this.outgoing = outgoing;
            this.oauth = oauth;
            this.appPassword = appPassword;
        }
    }

    private static ServerSpec imap(String host) {
        return new ServerSpec("imap", host, 993, "ssl");
    }

    private static ServerSpec imap(String host, int port, String security) {
        return new ServerSpec("imap", host, port, security);
    }

    private static ServerSpec smtp(String host) {
        return new ServerSpec("smtp", host, 465, "ssl");
    }

    private static ServerSpec smtp(String host, int port, String security) {
        return new ServerSpec("smtp", host, port, security);
    }

    private static final Preset GMAIL = new Preset("gmail", "Google (Gmail / Google Workspace)",
            imap("imap.gmail.com"), smtp("smtp.gmail.com"), "google", true);
    private static final Preset MICROSOFT_PERSONAL = new Preset("outlook", "Microsoft (Outlook.com / Hotmail)",
            imap("outlook.office365.com"), smtp("smtp.office365.com", 587, "starttls"), "microsoft", false);
    private static final Preset MICROSOFT_365 = new Preset("m365", "Microsoft 365",
            imap("outlook.office365.com"), smtp("smtp.office365.com", 587, "starttls"), "microsoft", false);
    private static final Preset YAHOO = new Preset("yahoo", "Yahoo",
            imap("imap.mail.yahoo.com"), smtp("smtp.mail.yahoo.com"), "", true);
    private static final Preset ICLOUD = new Preset("icloud", "iCloud",
            imap("imap.mail.me.com"), smtp("smtp.mail.me.com", 587, "starttls"), "", true);
    private static final Preset AOL = new Preset("aol", "AOL",
            imap("imap.aol.com"), smtp("smtp.aol.com"), "", true);
    private static final Preset LOCAWEB = new Preset("locaweb", "Locaweb",
            imap("email-ssl.com.br"), smtp("email-ssl.com.br"), "", false);
    private static final Preset ZOHO = new Preset("zoho", "Zoho Mail",
            imap("imap.zoho.com"), smtp("smtp.zoho.com"), "", false);

    /** Domínios de e-mail gratuitos/conhecidos. */
    private static final Map<String, Preset> KNOWN_DOMAINS = new HashMap<>();

    static {
        for (String d : Arrays.asList("gmail.com", "googlemail.com")) KNOWN_DOMAINS.put(d, GMAIL);
        for (String d : Arrays.asList("outlook.com", "outlook.com.br", "hotmail.com", "hotmail.com.br", "live.com", "msn.com")) {
            KNOWN_DOMAINS.put(d, MICROSOFT_PERSONAL);
        }
        for (String d : Arrays.asList("yahoo.com", "yahoo.com.br", "ymail.com", "rocketmail.com")) KNOWN_DOMAINS.put(d, YAHOO);
        for (String d : Arrays.asList("icloud.com", "me.com", "mac.com")) KNOWN_DOMAINS.put(d, ICLOUD);
        KNOWN_DOMAINS.put("aol.com", AOL);
        KNOWN_DOMAINS.put("zoho.com", ZOHO);
        KNOWN_DOMAINS.put("uol.com.br", new Preset("uol", "UOL",
                imap("imap.uol.com.br"), smtp("smtps.uol.com.br", 587, "starttls"), "", false));
        KNOWN_DOMAINS.put("bol.com.br", new Preset("bol", "BOL",
                imap("imap.bol.com.br"), smtp("smtps.bol.com.br", 587, "starttls"), "", false));
        KNOWN_DOMAINS.put("terra.com.br", new Preset("terra", "Terra",
                imap("imap.terra.com.br"), smtp("smtp.terra.com.br", 587, "starttls"), "", false));
    }

    /** Servidores de MX conhecidos → configuração do provedor que hospeda o domínio. */
    private static final Map<Pattern, Preset> MX_RULES = new LinkedHashMap<>();

    static {
        MX_RULES.put(Pattern.compile("(^|\\.)google\\.com$|(^|\\.)googlemail\\.com$", Pattern.CASE_INSENSITIVE), GMAIL);
        MX_RULES.put(Pattern.compile("\\.mail\\.protection\\.outlook\\.com$|(^|\\.)outlook\\.com$", Pattern.CASE_INSENSITIVE), MICROSOFT_365);
        MX_RULES.put(Pattern.compile("(^|\\.)locaweb\\.com\\.br$", Pattern.CASE_INSENSITIVE), LOCAWEB);
        MX_RULES.put(Pattern.compile("(^|\\.)zoho\\.(com|eu|in)$", Pattern.CASE_INSENSITIVE), ZOHO);
        MX_RULES.put(Pattern.compile("(^|\\.)yahoodns\\.net$", Pattern.CASE_INSENSITIVE), YAHOO);
        MX_RULES.put(Pattern.compile("(^|\\.)titan\\.email$", Pattern.CASE_INSENSITIVE),
                new Preset("titan", "Titan Mail", imap("imap.titan.email"), smtp("smtp.titan.email"), "", false));
        MX_RULES.put(Pattern.compile("(^|\\.)hostinger\\.(com|com\\.br)$", Pattern.CASE_INSENSITIVE),
                new Preset("hostinger", "Hostinger", imap("imap.hostinger.com"), smtp("smtp.hostinger.com"), "", false));
        MX_RULES.put(Pattern.compile("(^|\\.)secureserver\\.net$", Pattern.CASE_INSENSITIVE),
                new Preset("godaddy", "GoDaddy", imap("imap.secureserver.net"), smtp("smtpout.secureserver.net"), "", false));
    }

    private final Network net;

    public AccountDiscovery() {
        this(new DefaultNetwork());
    }

    public AccountDiscovery(Network net) {
        this.net = net;
    }

    // ------------------------------------------------------------------ leitura de dados

    /** Servidores de entrada (IMAP e POP3) e saída lidos do XML de autoconfiguração. */
    public static final class Autoconfig {
        public final List<ServerSpec> imap = new ArrayList<>();
        public final List<ServerSpec> pop3 = new ArrayList<>();
        public final List<ServerSpec> smtp = new ArrayList<>();
    }

    private static int securityRank(ServerSpec s) {
        return "ssl".equals(s.security) ? 0 : "starttls".equals(s.security) ? 1 : 2;
    }

    /** Lê o XML de autoconfiguração (formato público usado por vários programas de e-mail). */
    public static Autoconfig parseAutoconfigXml(String xml, String domain) {
        Autoconfig out = new Autoconfig();
        if (xml == null) return out;
        readBlocks(xml, "incomingServer", "imap", domain, out.imap);
        readBlocks(xml, "incomingServer", "pop3", domain, out.pop3);
        readBlocks(xml, "outgoingServer", "smtp", domain, out.smtp);
        return out;
    }

    private static void readBlocks(String xml, String tag, String type, String domain, List<ServerSpec> into) {
        Pattern block = Pattern.compile(
                "<" + tag + "[^>]*type=[\"']" + type + "[\"'][^>]*>([\\s\\S]*?)</" + tag + ">", Pattern.CASE_INSENSITIVE);
        Matcher m = block.matcher(xml);
        while (m.find()) {
            String body = m.group(1);
            String host = tagValue(body, "hostname").replaceAll("(?i)%EMAILDOMAIN%", domain).trim();
            int port;
            try {
                port = Integer.parseInt(tagValue(body, "port").trim());
            } catch (NumberFormatException e) {
                continue;
            }
            if (host.isEmpty() || port <= 0) continue;
            String socket = tagValue(body, "socketType").trim().toUpperCase(Locale.ROOT);
            String security = "SSL".equals(socket) ? "ssl" : "STARTTLS".equals(socket) ? "starttls" : "none";
            into.add(new ServerSpec(type, host, port, security));
        }
        // Prefere criptografado: SSL, depois STARTTLS (ordenação estável)
        Collections.sort(into, (a, b) -> securityRank(a) - securityRank(b));
    }

    private static String tagValue(String body, String name) {
        Matcher m = Pattern.compile("<" + name + ">([^<]*)</" + name + ">", Pattern.CASE_INSENSITIVE).matcher(body);
        return m.find() ? m.group(1) : "";
    }

    /** Registro MX (prioridade e servidor). */
    public static final class Mx {
        public final int priority;
        public final String exchange;

        public Mx(int priority, String exchange) {
            this.priority = priority;
            this.exchange = exchange;
        }
    }

    private static final Pattern DOH_OBJECT = Pattern.compile("\\{[^{}]*\\}");
    private static final Pattern DOH_TYPE = Pattern.compile("\"type\"\\s*:\\s*(\\d+)");
    private static final Pattern DOH_DATA = Pattern.compile("\"data\"\\s*:\\s*\"([^\"]*)\"");

    /**
     * Registros MX na resposta de DNS sobre HTTPS (formato JSON). null = resposta inválida;
     * lista vazia = o domínio não tem MX.
     */
    public static List<Mx> parseDohMx(String json) {
        if (json == null || !json.contains("\"Status\"")) return null;
        List<Mx> out = new ArrayList<>();
        int answer = json.indexOf("\"Answer\"");
        if (answer < 0) return out;
        Matcher obj = DOH_OBJECT.matcher(json.substring(answer));
        while (obj.find()) {
            String o = obj.group();
            Matcher t = DOH_TYPE.matcher(o);
            Matcher d = DOH_DATA.matcher(o);
            if (!t.find() || !"15".equals(t.group(1)) || !d.find()) continue;
            String[] parts = d.group(1).trim().split("\\s+");
            if (parts.length < 2) continue;
            int prio;
            try {
                prio = Integer.parseInt(parts[0]);
            } catch (NumberFormatException e) {
                prio = 0;
            }
            String host = parts[1].replaceAll("\\.$", "").toLowerCase(Locale.ROOT);
            if (!host.isEmpty()) out.add(new Mx(prio, host));
        }
        return out;
    }

    /** Domínio "registrável" de um host do MX (ex.: aspmx.l.google.com → google.com). */
    public static String baseDomainOf(String host) {
        String h = host.toLowerCase(Locale.ROOT).replaceAll("\\.$", "");
        String[] parts = h.split("\\.");
        if (parts.length <= 2) return h;
        String lastTwo = parts[parts.length - 2] + "." + parts[parts.length - 1];
        List<String> twoLevelTlds = Arrays.asList("com.br", "net.br", "org.br", "co.uk", "com.au");
        return twoLevelTlds.contains(lastTwo) ? parts[parts.length - 3] + "." + lastTwo : lastTwo;
    }

    private static String enc(String s) {
        try {
            return URLEncoder.encode(s, "UTF-8");
        } catch (Exception e) {
            return s;
        }
    }

    // ------------------------------------------------------------------ rede

    private String autoconfig(String url) {
        String text = net.get(url, Collections.emptyMap(), HTTP_TIMEOUT_MS);
        return text != null && text.contains("clientConfig") ? text : null;
    }

    /** MX pelo DNS sobre HTTPS (só o nome do domínio é enviado). */
    private List<Mx> lookupMx(String domain) {
        Map<String, String> headers = Collections.singletonMap("accept", "application/dns-json");
        for (String url : Arrays.asList(
                "https://dns.google/resolve?name=" + enc(domain) + "&type=MX",
                "https://cloudflare-dns.com/dns-query?name=" + enc(domain) + "&type=MX")) {
            List<Mx> mx = parseDohMx(net.get(url, headers, HTTP_TIMEOUT_MS));
            if (mx != null) return mx;
        }
        return new ArrayList<>();
    }

    /** Testa candidatos em paralelo e devolve o primeiro (na ordem de preferência) que respondeu. */
    private ServerSpec firstReachable(List<ServerSpec> candidates) {
        if (candidates.isEmpty()) return null;
        ExecutorService pool = Executors.newFixedThreadPool(candidates.size());
        try {
            List<Future<Boolean>> results = new ArrayList<>();
            for (ServerSpec c : candidates) results.add(pool.submit(() -> net.probe(c, PROBE_TIMEOUT_MS)));
            // Cada teste: até PROBE para conectar e até PROBE para a saudação
            long deadline = System.currentTimeMillis() + 2L * PROBE_TIMEOUT_MS + 1_000;
            for (int i = 0; i < candidates.size(); i++) {
                long left = Math.max(1, deadline - System.currentTimeMillis());
                if (Boolean.TRUE.equals(getQuietly(results.get(i), left))) return candidates.get(i);
            }
            return null;
        } finally {
            pool.shutdownNow();
        }
    }

    private static <T> T getQuietly(Future<T> f, long ms) {
        try {
            return f.get(ms, TimeUnit.MILLISECONDS);
        } catch (Exception e) {
            return null;
        }
    }

    // ------------------------------------------------------------------ descoberta

    private static Result fromPreset(Result r, Preset p, String source) {
        r.found = true;
        r.source = source;
        r.providerId = p.providerId;
        r.providerName = p.providerName;
        r.incoming = p.incoming;
        r.outgoing = p.outgoing;
        r.oauth = p.oauth;
        r.appPassword = p.appPassword;
        r.pop3Only = false;
        return r;
    }

    /** Usa o XML se tiver IMAP e SMTP (só POP3 fica marcado: o celular lê por IMAP). */
    private static boolean fromAutoconfig(Result r, Autoconfig cfg, String source, String providerName) {
        if (!cfg.imap.isEmpty() && !cfg.smtp.isEmpty()) {
            r.found = true;
            r.source = source;
            r.providerName = providerName;
            r.incoming = cfg.imap.get(0);
            r.outgoing = cfg.smtp.get(0);
            r.pop3Only = false;
            return true;
        }
        if (cfg.imap.isEmpty() && !cfg.pop3.isEmpty()) r.pop3Only = true;
        return false;
    }

    public Result discover(String emailAddress) {
        Result r = new Result();
        String email = emailAddress == null ? "" : emailAddress.trim().toLowerCase(Locale.ROOT);
        int at = email.lastIndexOf('@');
        String domain = at >= 0 ? email.substring(at + 1) : "";
        if (domain.isEmpty() || !domain.contains(".")) {
            r.trail.add("endereço de e-mail inválido");
            return r;
        }

        // 1. Provedor conhecido
        Preset known = KNOWN_DOMAINS.get(domain);
        if (known != null) {
            r.trail.add("provedor conhecido: " + known.providerName);
            return fromPreset(r, known, SOURCE_KNOWN);
        }

        // 2/3. Base pública e configuração do próprio domínio, junto com o MX (em paralelo; só o domínio é enviado)
        ExecutorService pool = Executors.newFixedThreadPool(4);
        String ispdb;
        String domainCfg;
        String domainWellKnown;
        List<Mx> mx;
        try {
            Future<String> fIspdb = pool.submit(() -> autoconfig("https://autoconfig.thunderbird.net/v1.1/" + enc(domain)));
            Future<String> fDomain = pool.submit(() -> autoconfig("https://autoconfig." + domain + "/mail/config-v1.1.xml"));
            Future<String> fWellKnown = pool.submit(
                    () -> autoconfig("https://" + domain + "/.well-known/autoconfig/mail/config-v1.1.xml"));
            Future<List<Mx>> fMx = pool.submit((Callable<List<Mx>>) () -> lookupMx(domain));
            long wait = HTTP_TIMEOUT_MS * 2L + 2_000;
            ispdb = getQuietly(fIspdb, wait);
            domainCfg = getQuietly(fDomain, wait);
            domainWellKnown = getQuietly(fWellKnown, wait);
            mx = getQuietly(fMx, wait);
        } finally {
            pool.shutdownNow();
        }

        String[][] sources = {
                {ispdb, SOURCE_PUBLIC_DB, "base pública"},
                {domainCfg, SOURCE_DOMAIN, "configuração do domínio"},
                {domainWellKnown, SOURCE_DOMAIN, "configuração do domínio"},
        };
        for (String[] s : sources) {
            if (s[0] == null) continue;
            if (fromAutoconfig(r, parseAutoconfigXml(s[0], domain), s[1], domain)) {
                r.trail.add("encontrado na " + s[2]);
                return r;
            }
        }
        r.trail.add(r.pop3Only ? "o domínio publica só POP3" : "sem configuração publicada para o domínio");

        // 4. Registro MX
        List<String> mxHosts = new ArrayList<>();
        if (mx != null) {
            List<Mx> sorted = new ArrayList<>(mx);
            Collections.sort(sorted, (a, b) -> a.priority - b.priority);
            for (Mx m : sorted) mxHosts.add(m.exchange.toLowerCase(Locale.ROOT).replaceAll("\\.$", ""));
        }
        if (!mxHosts.isEmpty()) {
            r.trail.add("MX do domínio: " + mxHosts.get(0));
            for (String host : mxHosts) {
                for (Map.Entry<Pattern, Preset> rule : MX_RULES.entrySet()) {
                    if (rule.getKey().matcher(host).find()) {
                        r.trail.add("domínio hospedado em " + rule.getValue().providerName);
                        return fromPreset(r, rule.getValue(), SOURCE_MX);
                    }
                }
            }
            // Base pública pelo domínio do provedor do MX (ex.: hospedagens que atendem vários domínios)
            String mxBase = baseDomainOf(mxHosts.get(0));
            if (!mxBase.isEmpty() && !mxBase.equals(domain)) {
                String xml = autoconfig("https://autoconfig.thunderbird.net/v1.1/" + enc(mxBase));
                if (xml != null && fromAutoconfig(r, parseAutoconfigXml(xml, domain), SOURCE_MX, mxBase)) {
                    r.trail.add("encontrado pela hospedagem do domínio (" + mxBase + ")");
                    return r;
                }
            }
        } else {
            r.trail.add("domínio sem registro MX");
        }

        // 5. Teste dos endereços e portas mais comuns (só IMAP: o celular não lê por POP3)
        List<ServerSpec> incomingCandidates = Arrays.asList(
                imap("imap." + domain, 993, "ssl"),
                imap("mail." + domain, 993, "ssl"),
                imap(domain, 993, "ssl"),
                imap("imap." + domain, 143, "starttls"),
                imap("mail." + domain, 143, "starttls"));
        List<ServerSpec> outgoingCandidates = Arrays.asList(
                smtp("smtp." + domain, 465, "ssl"),
                smtp("mail." + domain, 465, "ssl"),
                smtp("smtp." + domain, 587, "starttls"),
                smtp("mail." + domain, 587, "starttls"),
                smtp(domain, 465, "ssl"),
                smtp(domain, 587, "starttls"));
        ExecutorService both = Executors.newFixedThreadPool(2);
        ServerSpec incoming;
        ServerSpec outgoing;
        try {
            Future<ServerSpec> fIn = both.submit(() -> firstReachable(incomingCandidates));
            Future<ServerSpec> fOut = both.submit(() -> firstReachable(outgoingCandidates));
            incoming = getQuietly(fIn, 2L * PROBE_TIMEOUT_MS + 3_000);
            outgoing = getQuietly(fOut, 2L * PROBE_TIMEOUT_MS + 3_000);
        } finally {
            both.shutdownNow();
        }
        if (incoming != null && outgoing != null) {
            r.trail.add("servidores responderam: " + incoming.host + ":" + incoming.port + " e "
                    + outgoing.host + ":" + outgoing.port);
            r.found = true;
            r.source = SOURCE_PORTS;
            r.providerName = domain;
            r.incoming = incoming;
            r.outgoing = outgoing;
            r.pop3Only = false;
            return r;
        }
        r.trail.add("nenhum servidor comum respondeu");
        r.found = false;
        r.incoming = incoming;
        r.outgoing = outgoing;
        return r;
    }

    // ------------------------------------------------------------------ rede de verdade

    /** HTTPS com tempo-limite e teste de porta com saudação do servidor. */
    public static final class DefaultNetwork implements Network {

        private static final int MAX_BODY_BYTES = 256 * 1024;

        @Override
        public String get(String url, Map<String, String> headers, int timeoutMs) {
            HttpURLConnection c = null;
            try {
                c = (HttpURLConnection) new URL(url).openConnection();
                c.setConnectTimeout(timeoutMs);
                c.setReadTimeout(timeoutMs);
                c.setInstanceFollowRedirects(true);
                for (Map.Entry<String, String> h : headers.entrySet()) c.setRequestProperty(h.getKey(), h.getValue());
                int code = c.getResponseCode();
                if (code < 200 || code >= 300) return null;
                try (InputStream in = c.getInputStream()) {
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        out.write(buf, 0, n);
                        if (out.size() > MAX_BODY_BYTES) return null;
                    }
                    return new String(out.toByteArray(), StandardCharsets.UTF_8);
                }
            } catch (Exception e) {
                return null;
            } finally {
                if (c != null) c.disconnect();
            }
        }

        /**
         * SSL direto verifica o certificado e o nome do servidor (como a conexão de verdade faz):
         * um servidor com certificado não confiável não serviria para a conta neste aparelho.
         * STARTTLS/sem segurança: basta a saudação em texto (a negociação fica para o login).
         */
        @Override
        public boolean probe(ServerSpec spec, int timeoutMs) {
            Socket socket = null;
            try {
                Socket plain = new Socket();
                plain.connect(new InetSocketAddress(spec.host, spec.port), timeoutMs);
                socket = plain;
                if ("ssl".equals(spec.security)) {
                    SSLSocket ssl = (SSLSocket) ((SSLSocketFactory) SSLSocketFactory.getDefault())
                            .createSocket(plain, spec.host, spec.port, true);
                    SSLParameters params = ssl.getSSLParameters();
                    params.setEndpointIdentificationAlgorithm("HTTPS");
                    ssl.setSSLParameters(params);
                    socket = ssl;
                }
                socket.setSoTimeout(timeoutMs);
                if (socket instanceof SSLSocket) ((SSLSocket) socket).startHandshake();
                return greetingMatches(spec.protocol, readGreeting(socket.getInputStream()));
            } catch (IOException | RuntimeException e) {
                return false;
            } finally {
                closeQuietly(socket);
            }
        }

        private static String readGreeting(InputStream in) throws IOException {
            byte[] buf = new byte[512];
            int n = in.read(buf);
            return n <= 0 ? "" : new String(buf, 0, n, StandardCharsets.US_ASCII);
        }

        private static void closeQuietly(Socket s) {
            if (s == null) return;
            try {
                s.close();
            } catch (IOException ignored) {
                // nada a fazer
            }
        }
    }

    /** A saudação confere com o protocolo? (SMTP "220", POP3 "+OK", IMAP "* OK" ou "* PREAUTH"). */
    public static boolean greetingMatches(String protocol, String greeting) {
        if (greeting == null) return false;
        if ("smtp".equals(protocol)) return greeting.startsWith("220");
        if ("pop3".equals(protocol)) return greeting.startsWith("+OK");
        return greeting.startsWith("* OK") || greeting.startsWith("* PREAUTH");
    }
}
