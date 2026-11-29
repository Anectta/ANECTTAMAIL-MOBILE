package com.anectta.mail.notify;

import android.content.Context;

import androidx.annotation.NonNull;
import androidx.work.Data;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import com.anectta.mail.engine.MailAccount;
import com.anectta.mail.engine.MailEngine;
import com.anectta.mail.engine.MailException;
import com.anectta.mail.engine.MailModels;
import com.anectta.mail.plugin.SecureVault;

import java.util.Collections;

/** Executa no provedor a ação escolhida no aviso (com o app aberto ou fechado). */
public class ActionWorker extends Worker {

    public ActionWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    private static String str(Data d, String key) {
        String v = d.getString(key);
        return v == null ? "" : v;
    }

    @NonNull
    @Override
    public Result doWork() {
        Context ctx = getApplicationContext();
        Data in = getInputData();
        String action = str(in, "action");
        String accountId = str(in, "accountId");
        long uid = in.getLong("uid", 0);
        int id = Notifier.idFor(accountId, uid);
        boolean reply = NotificationActionReceiver.ACTION_REPLY.equals(action);

        NotifyStore.AccountCfg acc = new NotifyStore(ctx).loadConfig().account(accountId);
        if (acc == null || uid <= 0) {
            Notifier.cancel(ctx, id);
            return Result.success();
        }
        String password = new SecureVault(ctx).get(SecureVault.passwordKey(accountId));
        if (password == null) {
            Notifier.status(ctx, id, acc.email, "Abra o app e entre na conta de novo.", false);
            return Result.failure();
        }
        MailAccount account = acc.toMailAccount(password);
        MailEngine engine = new MailEngine();
        try {
            if (reply) {
                MailModels.OutgoingMessage out = new MailModels.OutgoingMessage();
                out.to = Collections.singletonList(str(in, "replyTo"));
                out.subject = NotificationPlanner.replySubject(str(in, "subject"));
                out.text = NotificationPlanner.replyText(str(in, "text"), acc.signature);
                out.html = NotificationPlanner.replyHtml(out.text);
                out.inReplyTo = str(in, "messageId");
                out.references = NotificationPlanner.replyReferences(str(in, "references"), str(in, "messageId"));
                engine.send(account, out);
                try {
                    engine.setFlags(account, "INBOX", new long[] {uid}, true, null);
                } catch (MailException ignored) {
                    // a resposta já foi; marcar como lida é só um detalhe
                }
                Notifier.status(ctx, id, acc.email, "Resposta enviada.", false);
            } else if (NotificationActionReceiver.ACTION_ARCHIVE.equals(action)) {
                String archive = engine.findFolderByRole(account, MailModels.ROLE_ARCHIVE);
                if (archive != null) engine.moveMessages(account, "INBOX", new long[] {uid}, archive);
                else engine.setFlags(account, "INBOX", new long[] {uid}, true, null);
            } else {
                engine.setFlags(account, "INBOX", new long[] {uid}, true, null);
            }
            return Result.success();
        } catch (MailException e) {
            // Marcar/arquivar: tenta de novo mais tarde. Resposta: não repete (para não enviar duas vezes).
            if (!reply && getRunAttemptCount() < 3) return Result.retry();
            Notifier.status(ctx, id, acc.email,
                    (reply ? "A resposta não foi enviada: " : "Não foi possível concluir: ") + e.getMessage(), false);
            return Result.failure();
        } finally {
            engine.closeAll();
        }
    }
}
