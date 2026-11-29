package com.anectta.mail.notify;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.service.notification.StatusBarNotification;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.RemoteInput;

import com.anectta.mail.MainActivity;
import com.anectta.mail.R;
import com.anectta.mail.engine.MailModels.MessageHeader;

import java.util.List;

/** Mostra os avisos de e-mail novo (com ações) e as mensagens de "resposta enviada". */
public final class Notifier {

    private Notifier() {}

    public static final String CHANNEL_MAIL = "emails";
    public static final String CHANNEL_IMPORTANT = "importantes";
    public static final String CHANNEL_STATUS = "acoes";
    /** Abrir o app direto na mensagem do aviso. */
    public static final String ACTION_OPEN = "com.anectta.mail.OPEN_MESSAGE";
    public static final String KEY_REPLY = "texto_resposta";

    public static void ensureChannels(Context ctx) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel mail = new NotificationChannel(CHANNEL_MAIL, "Novos e-mails", NotificationManager.IMPORTANCE_DEFAULT);
        mail.setDescription("Avisos de e-mails que chegaram");
        NotificationChannel important = new NotificationChannel(CHANNEL_IMPORTANT, "E-mails importantes", NotificationManager.IMPORTANCE_HIGH);
        important.setDescription("Remetentes que você marcou como importantes (aparecem no topo da tela)");
        NotificationChannel status = new NotificationChannel(CHANNEL_STATUS, "Respostas e ações", NotificationManager.IMPORTANCE_LOW);
        status.setDescription("Confirmação de respostas enviadas pelos avisos");
        nm.createNotificationChannel(mail);
        nm.createNotificationChannel(important);
        nm.createNotificationChannel(status);
    }

    public static int idFor(String accountId, long uid) {
        return (accountId + ":" + uid).hashCode();
    }

    private static int summaryId(String accountId) {
        return ("resumo:" + accountId).hashCode();
    }

    private static String group(String accountId) {
        return "anectta-" + accountId;
    }

    private static int immutable() {
        return PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
    }

    /** A resposta digitada no aviso precisa de um PendingIntent mutável (Android 12+). */
    private static int mutable() {
        return PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
    }

    private static Intent openIntent(Context ctx, String accountId, long uid) {
        Intent i = new Intent(ctx, MainActivity.class);
        i.setAction(ACTION_OPEN);
        i.putExtra("accountId", accountId);
        i.putExtra("folder", "INBOX");
        i.putExtra("uid", uid);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return i;
    }

    private static Intent actionIntent(Context ctx, String action, NotifyStore.AccountCfg acc, MessageHeader h) {
        Intent i = new Intent(ctx, NotificationActionReceiver.class);
        i.setAction(action);
        i.putExtra("accountId", acc.id);
        i.putExtra("uid", h.uid);
        i.putExtra("messageId", h.messageId);
        i.putExtra("references", h.references);
        i.putExtra("subject", h.subject);
        String replyTo = !h.replyTo.isEmpty() && !h.replyTo.get(0).email.isEmpty() ? h.replyTo.get(0).email : h.from.email;
        i.putExtra("replyTo", replyTo);
        return i;
    }

    private static String sender(MessageHeader h) {
        return h.from.name == null || h.from.name.trim().isEmpty() ? h.from.email : h.from.name.trim();
    }

    /** Versão para a tela bloqueada (quando o Android esconde conteúdo sensível). */
    private static Notification publicVersion(Context ctx, String channel) {
        return new NotificationCompat.Builder(ctx, channel)
                .setSmallIcon(R.drawable.ic_stat_mail)
                .setContentTitle("Novo e-mail")
                .build();
    }

    /** Mostra os avisos de uma conta: um por e-mail, agrupados, com Marcar como lida / Arquivar / Responder. */
    public static void post(Context ctx, NotifyStore.AccountCfg acc, List<NotificationPlanner.Alert> alerts) {
        if (alerts == null || alerts.isEmpty()) return;
        ensureChannels(ctx);
        NotificationManagerCompat nm = NotificationManagerCompat.from(ctx);
        if (!nm.areNotificationsEnabled()) return;
        boolean anyImportant = false;
        boolean allSilent = true;
        NotificationCompat.InboxStyle summaryStyle = new NotificationCompat.InboxStyle().setSummaryText(acc.email);
        for (NotificationPlanner.Alert alert : alerts) {
            MessageHeader h = alert.header;
            anyImportant |= alert.important;
            allSilent &= alert.silent;
            int id = idFor(acc.id, h.uid);
            String who = sender(h);
            String subject = h.subject == null || h.subject.trim().isEmpty() ? "(sem assunto)" : h.subject.trim();
            String channel = alert.important ? CHANNEL_IMPORTANT : CHANNEL_MAIL;
            summaryStyle.addLine(who + " — " + subject);

            NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, channel)
                    .setSmallIcon(R.drawable.ic_stat_mail)
                    .setContentTitle(who)
                    .setContentText(subject)
                    .setStyle(new NotificationCompat.BigTextStyle().bigText(subject))
                    .setSubText(acc.email)
                    .setWhen(h.dateMillis > 0 ? h.dateMillis : System.currentTimeMillis())
                    .setShowWhen(true)
                    .setCategory(NotificationCompat.CATEGORY_EMAIL)
                    .setPriority(alert.important ? NotificationCompat.PRIORITY_HIGH : NotificationCompat.PRIORITY_DEFAULT)
                    .setAutoCancel(true)
                    .setOnlyAlertOnce(true)
                    .setSilent(alert.silent)
                    .setGroup(group(acc.id))
                    .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                    .setPublicVersion(publicVersion(ctx, channel))
                    .setContentIntent(PendingIntent.getActivity(ctx, id, openIntent(ctx, acc.id, h.uid), immutable()));

            b.addAction(0, "Marcar como lida",
                    PendingIntent.getBroadcast(ctx, id + 1, actionIntent(ctx, NotificationActionReceiver.ACTION_READ, acc, h), immutable()));
            if (acc.hasArchive) {
                b.addAction(0, "Arquivar",
                        PendingIntent.getBroadcast(ctx, id + 2, actionIntent(ctx, NotificationActionReceiver.ACTION_ARCHIVE, acc, h), immutable()));
            }
            RemoteInput input = new RemoteInput.Builder(KEY_REPLY).setLabel("Responder a " + who).build();
            b.addAction(new NotificationCompat.Action.Builder(0, "Responder",
                    PendingIntent.getBroadcast(ctx, id + 3, actionIntent(ctx, NotificationActionReceiver.ACTION_REPLY, acc, h), mutable()))
                    .addRemoteInput(input)
                    .setAllowGeneratedReplies(false)
                    .build());
            try {
                nm.notify(id, b.build());
            } catch (SecurityException ignored) {
                // sem permissão de notificação: nada a mostrar
            }
        }

        // Resumo do grupo: o Android junta os avisos da conta
        String channel = anyImportant ? CHANNEL_IMPORTANT : CHANNEL_MAIL;
        Notification summary = new NotificationCompat.Builder(ctx, channel)
                .setSmallIcon(R.drawable.ic_stat_mail)
                .setContentTitle("E-mails novos")
                .setContentText(acc.email)
                .setStyle(summaryStyle)
                .setGroup(group(acc.id))
                .setGroupSummary(true)
                .setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_CHILDREN)
                .setSilent(allSilent)
                .setAutoCancel(true)
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .setPublicVersion(publicVersion(ctx, channel))
                .setContentIntent(PendingIntent.getActivity(ctx, summaryId(acc.id), openIntent(ctx, acc.id, 0), immutable()))
                .build();
        try {
            nm.notify(summaryId(acc.id), summary);
        } catch (SecurityException ignored) {
            // sem permissão
        }
    }

    /** Aviso discreto de andamento/resultado (ex.: "Resposta enviada."). */
    public static void status(Context ctx, int id, String accountEmail, String text, boolean waiting) {
        ensureChannels(ctx);
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL_STATUS)
                .setSmallIcon(R.drawable.ic_stat_mail)
                .setContentTitle(text)
                .setOnlyAlertOnce(true)
                .setSilent(true)
                .setAutoCancel(true);
        if (accountEmail != null && !accountEmail.isEmpty()) b.setSubText(accountEmail);
        if (waiting) b.setProgress(0, 0, true);
        else b.setTimeoutAfter(8000);
        try {
            NotificationManagerCompat.from(ctx).notify(id, b.build());
        } catch (SecurityException ignored) {
            // sem permissão
        }
    }

    public static void cancel(Context ctx, int id) {
        NotificationManagerCompat.from(ctx).cancel(id);
    }

    /** Some com os avisos de uma conta (ex.: a pessoa abriu a Caixa de Entrada no app). */
    public static void cancelAccount(Context ctx, String accountId) {
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null) return;
        String g = group(accountId);
        for (StatusBarNotification sbn : nm.getActiveNotifications()) {
            if (g.equals(sbn.getNotification().getGroup())) nm.cancel(sbn.getTag(), sbn.getId());
        }
    }
}
