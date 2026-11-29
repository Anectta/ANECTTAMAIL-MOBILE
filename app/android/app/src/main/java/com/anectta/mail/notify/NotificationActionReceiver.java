package com.anectta.mail.notify;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;

import androidx.core.app.RemoteInput;
import androidx.work.Constraints;
import androidx.work.Data;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.WorkManager;

/**
 * Botões do aviso (Marcar como lida, Arquivar, Responder). A tela responde na hora; o
 * servidor é atualizado em seguida, em segundo plano, mesmo com o app fechado.
 */
public class NotificationActionReceiver extends BroadcastReceiver {

    public static final String ACTION_READ = "com.anectta.mail.action.LIDA";
    public static final String ACTION_ARCHIVE = "com.anectta.mail.action.ARQUIVAR";
    public static final String ACTION_REPLY = "com.anectta.mail.action.RESPONDER";
    private static final int MAX_REPLY = 5000;

    private static String extra(Intent intent, String key) {
        String v = intent.getStringExtra(key);
        return v == null ? "" : v;
    }

    @Override
    public void onReceive(Context ctx, Intent intent) {
        String action = intent.getAction();
        String accountId = intent.getStringExtra("accountId");
        long uid = intent.getLongExtra("uid", 0);
        if (action == null || accountId == null || uid <= 0) return;
        int id = Notifier.idFor(accountId, uid);

        Data.Builder data = new Data.Builder()
                .putString("action", action)
                .putString("accountId", accountId)
                .putLong("uid", uid)
                .putString("messageId", extra(intent, "messageId"))
                .putString("references", extra(intent, "references"))
                .putString("subject", extra(intent, "subject"))
                .putString("replyTo", extra(intent, "replyTo"));

        if (ACTION_REPLY.equals(action)) {
            Bundle results = RemoteInput.getResultsFromIntent(intent);
            CharSequence typed = results == null ? null : results.getCharSequence(Notifier.KEY_REPLY);
            String text = typed == null ? "" : typed.toString().trim();
            if (text.isEmpty()) {
                Notifier.cancel(ctx, id);
                return;
            }
            data.putString("text", text.length() > MAX_REPLY ? text.substring(0, MAX_REPLY) : text);
            // Troca o campo de resposta por "Enviando..." (senão o Android fica girando)
            Notifier.status(ctx, id, "", "Enviando resposta...", true);
        } else {
            Notifier.cancel(ctx, id);
        }

        OneTimeWorkRequest req = new OneTimeWorkRequest.Builder(ActionWorker.class)
                .setInputData(data.build())
                .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build();
        WorkManager.getInstance(ctx).enqueue(req);
    }
}
