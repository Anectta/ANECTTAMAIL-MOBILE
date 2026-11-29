package com.anectta.mail.notify;

import com.anectta.mail.engine.MailModels.MessageHeader;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Decide quais e-mails novos viram aviso e como (importante, silencioso), e monta a resposta
 * enviada pela própria notificação. Não depende do Android: é testado na JVM.
 */
public final class NotificationPlanner {

    private NotificationPlanner() {}

    /** Regras de aviso escolhidas pela pessoa nas Configurações do app. */
    public static final class Rules {
        /** E-mail da própria conta (o que você mesmo envia não vira aviso). */
        public String ownEmail = "";
        /** Avisar só de remetentes importantes. */
        public boolean onlyImportant;
        /** E-mails ("ana@x.com") ou domínios inteiros ("@empresa.com.br"), em minúsculas. */
        public Set<String> important = new HashSet<>();
        /** Horário de silêncio: os avisos chegam, mas sem som nem vibração. */
        public boolean quietEnabled;
        /** Minutos desde a meia-noite. */
        public int quietStart = 22 * 60;
        public int quietEnd = 7 * 60;

        public Rules copyFor(String email) {
            Rules r = new Rules();
            r.ownEmail = email == null ? "" : email;
            r.onlyImportant = onlyImportant;
            r.important = new HashSet<>(important);
            r.quietEnabled = quietEnabled;
            r.quietStart = quietStart;
            r.quietEnd = quietEnd;
            return r;
        }
    }

    /** Um aviso a mostrar. */
    public static final class Alert {
        public final MessageHeader header;
        /** Remetente importante: canal de destaque (aparece no topo da tela). */
        public final boolean important;
        /** Dentro do horário de silêncio. */
        public final boolean silent;

        Alert(MessageHeader header, boolean important, boolean silent) {
            this.header = header;
            this.important = important;
            this.silent = silent;
        }
    }

    private static String lower(String s) {
        return s == null ? "" : s.trim().toLowerCase(Locale.ROOT);
    }

    /** O remetente está na lista de importantes (pelo e-mail ou pelo domínio "@empresa.com.br")? */
    public static boolean isImportant(String email, Set<String> important) {
        String e = lower(email);
        if (e.isEmpty() || important == null || important.isEmpty()) return false;
        if (important.contains(e)) return true;
        int at = e.lastIndexOf('@');
        return at >= 0 && important.contains(e.substring(at));
    }

    /** Dentro do intervalo [início, fim), que pode passar da meia-noite (ex.: 22:00–07:00). */
    public static boolean inQuietHours(int minuteOfDay, int start, int end) {
        if (start == end) return false;
        return start < end ? minuteOfDay >= start && minuteOfDay < end : minuteOfDay >= start || minuteOfDay < end;
    }

    /** "22:30" → 1350 (minutos desde a meia-noite); valor inválido → {@code fallback}. */
    public static int parseTime(String hhmm, int fallback) {
        if (hhmm == null) return fallback;
        String[] p = hhmm.trim().split(":");
        if (p.length != 2) return fallback;
        try {
            int h = Integer.parseInt(p[0]);
            int m = Integer.parseInt(p[1]);
            if (h < 0 || h > 23 || m < 0 || m > 59) return fallback;
            return h * 60 + m;
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    /** E-mails novos → avisos (ignora os já lidos em outro aparelho e os enviados por você). */
    public static List<Alert> plan(List<MessageHeader> fresh, Rules rules, int minuteOfDay) {
        List<Alert> out = new ArrayList<>();
        if (fresh == null) return out;
        boolean quiet = rules.quietEnabled && inQuietHours(minuteOfDay, rules.quietStart, rules.quietEnd);
        String own = lower(rules.ownEmail);
        for (MessageHeader h : fresh) {
            if (h == null || h.seen) continue;
            String from = h.from == null ? "" : lower(h.from.email);
            if (!own.isEmpty() && own.equals(from)) continue;
            boolean important = isImportant(from, rules.important);
            if (rules.onlyImportant && !important) continue;
            out.add(new Alert(h, important, quiet));
        }
        return out;
    }

    // ------------------------------------------------------------------ resposta pela notificação

    /** "Re: assunto" (sem repetir o prefixo). */
    public static String replySubject(String subject) {
        String s = subject == null ? "" : subject.trim();
        if (s.toLowerCase(Locale.ROOT).matches("^(re|res|resp)\\s*:.*")) return s;
        return "Re: " + (s.isEmpty() ? "(sem assunto)" : s);
    }

    /** Texto da resposta + assinatura do celular (separada por "-- "). */
    public static String replyText(String text, String signature) {
        String t = text == null ? "" : text.trim();
        String sig = signature == null ? "" : signature.trim();
        return sig.isEmpty() ? t : t + "\n\n-- \n" + sig;
    }

    private static String escape(String s) {
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;");
    }

    /** Versão em HTML da resposta (assinatura em cinza, como no editor do app). */
    public static String replyHtml(String text) {
        StringBuilder sb = new StringBuilder("<div style=\"font-family:-apple-system,Roboto,'Segoe UI',sans-serif;font-size:15px;line-height:1.5\">");
        boolean signature = false;
        for (String line : (text == null ? "" : text).split("\n", -1)) {
            if (line.equals("-- ")) {
                signature = true;
                sb.append("<div style=\"color:#64748b\">--&nbsp;</div>");
                continue;
            }
            String esc = escape(line);
            sb.append(signature ? "<div style=\"color:#64748b\">" : "<div>").append(esc.isEmpty() ? "<br>" : esc).append("</div>");
        }
        return sb.append("</div>").toString();
    }

    /** Cabeçalho References da resposta: os anteriores + o Message-ID da mensagem respondida. */
    public static String replyReferences(String references, String messageId) {
        String refs = references == null ? "" : references.trim();
        String mid = messageId == null ? "" : messageId.trim();
        return (refs + " " + mid).trim();
    }
}
