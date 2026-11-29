package com.anectta.mail.notify;

import android.content.Context;
import android.content.SharedPreferences;

import com.anectta.mail.engine.MailAccount;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Configuração e estado dos avisos, guardados só no aparelho. As contas vêm do app (sem
 * senha: a senha continua no cofre do sistema).
 */
public final class NotifyStore {

    private static final String PREFS = "anectta_notify";
    private final SharedPreferences prefs;

    public NotifyStore(Context context) {
        prefs = context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** Conta como o serviço de avisos a enxerga. */
    public static final class AccountCfg {
        public String id = "";
        public String email = "";
        public String displayName = "";
        public String username = "";
        public String imapHost = "";
        public int imapPort = 993;
        public String imapSecurity = "ssl";
        public String smtpHost = "";
        public int smtpPort = 465;
        public String smtpSecurity = "ssl";
        /** Avisar e-mails novos desta conta. */
        public boolean enabled;
        /** A conta tem pasta de arquivo (mostra o botão "Arquivar" no aviso). */
        public boolean hasArchive = true;
        /** Assinatura do celular (vai nas respostas enviadas pelo aviso). */
        public String signature = "";

        public MailAccount toMailAccount(String password) {
            MailAccount a = new MailAccount();
            a.email = email;
            a.displayName = displayName;
            a.username = username;
            a.password = password;
            a.imapHost = imapHost;
            a.imapPort = imapPort;
            a.imapSecurity = MailAccount.parseSecurity(imapSecurity, MailAccount.Security.SSL);
            a.smtpHost = smtpHost;
            a.smtpPort = smtpPort;
            a.smtpSecurity = MailAccount.parseSecurity(smtpSecurity, MailAccount.Security.SSL);
            return a;
        }
    }

    public static final class Config {
        public final List<AccountCfg> accounts = new ArrayList<>();
        public final NotificationPlanner.Rules rules = new NotificationPlanner.Rules();

        public boolean anyEnabled() {
            for (AccountCfg a : accounts) if (a.enabled) return true;
            return false;
        }

        public AccountCfg account(String id) {
            if (id == null) return null;
            for (AccountCfg a : accounts) if (id.equals(a.id)) return a;
            return null;
        }
    }

    public synchronized void saveConfigJson(String json) {
        prefs.edit().putString("config", json).apply();
    }

    public synchronized Config loadConfig() {
        Config c = new Config();
        String raw = prefs.getString("config", null);
        if (raw == null) return c;
        try {
            JSONObject o = new JSONObject(raw);
            JSONArray accounts = o.optJSONArray("accounts");
            if (accounts != null) {
                for (int i = 0; i < accounts.length(); i++) {
                    JSONObject j = accounts.optJSONObject(i);
                    if (j == null) continue;
                    AccountCfg a = new AccountCfg();
                    a.id = j.optString("id", "");
                    a.email = j.optString("email", "");
                    a.displayName = j.optString("displayName", "");
                    a.username = j.optString("username", "");
                    a.imapHost = j.optString("imapHost", "");
                    a.imapPort = j.optInt("imapPort", 993);
                    a.imapSecurity = j.optString("imapSecurity", "ssl");
                    a.smtpHost = j.optString("smtpHost", "");
                    a.smtpPort = j.optInt("smtpPort", 465);
                    a.smtpSecurity = j.optString("smtpSecurity", "ssl");
                    a.enabled = j.optBoolean("enabled", false);
                    a.hasArchive = j.optBoolean("hasArchive", true);
                    a.signature = j.optString("signature", "");
                    if (!a.id.isEmpty() && !a.email.isEmpty() && !a.imapHost.isEmpty()) c.accounts.add(a);
                }
            }
            c.rules.onlyImportant = o.optBoolean("onlyImportant", false);
            JSONArray important = o.optJSONArray("important");
            if (important != null) {
                for (int i = 0; i < important.length(); i++) {
                    String s = important.optString(i, "").trim().toLowerCase(Locale.ROOT);
                    if (!s.isEmpty()) c.rules.important.add(s);
                }
            }
            c.rules.quietEnabled = o.optBoolean("quietEnabled", false);
            c.rules.quietStart = NotificationPlanner.parseTime(o.optString("quietStart", "22:00"), 22 * 60);
            c.rules.quietEnd = NotificationPlanner.parseTime(o.optString("quietEnd", "07:00"), 7 * 60);
        } catch (Exception ignored) {
            // configuração ilegível: sem avisos até o app mandar de novo
        }
        return c;
    }

    // ------------------------------------------------------------------ estado por conta

    public synchronized long uidValidity(String accountId) {
        return prefs.getLong("uv:" + accountId, 0);
    }

    public synchronized long lastUid(String accountId) {
        return prefs.getLong("last:" + accountId, 0);
    }

    /** Guarda até onde a Caixa de Entrada já foi verificada (nunca volta para trás). */
    public synchronized void saveState(String accountId, long uidValidity, long lastUid) {
        long last = uidValidity == uidValidity(accountId) ? Math.max(lastUid, lastUid(accountId)) : lastUid;
        prefs.edit()
                .putLong("uv:" + accountId, uidValidity)
                .putLong("last:" + accountId, last)
                .remove("err:" + accountId)
                .apply();
    }

    /** O app acabou de mostrar a Caixa de Entrada até {@code maxUid}: essas não viram aviso. */
    public synchronized void markSeen(String accountId, long uidValidity, long maxUid) {
        long currentUv = uidValidity(accountId);
        if (currentUv == 0 || currentUv != uidValidity) {
            prefs.edit().putLong("uv:" + accountId, uidValidity).putLong("last:" + accountId, maxUid).apply();
        } else if (maxUid > lastUid(accountId)) {
            prefs.edit().putLong("last:" + accountId, maxUid).apply();
        }
    }

    public synchronized void saveError(String accountId, String message) {
        prefs.edit().putString("err:" + accountId, message == null ? "Erro desconhecido." : message).apply();
    }

    public synchronized String lastError(String accountId) {
        return prefs.getString("err:" + accountId, null);
    }

    public synchronized void saveLastRun(long ms) {
        prefs.edit().putLong("lastRun", ms).apply();
    }

    public synchronized long lastRun() {
        return prefs.getLong("lastRun", 0);
    }
}
