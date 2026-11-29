package com.anectta.mail.notify;

import android.content.Context;

import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import com.anectta.mail.engine.MailEngine;
import com.anectta.mail.engine.MailException;
import com.anectta.mail.engine.MailModels.NewMail;
import com.anectta.mail.plugin.SecureVault;

import java.util.Calendar;
import java.util.concurrent.TimeUnit;

/**
 * Verificação em segundo plano (com o app fechado): o Android acorda o app de tempos em
 * tempos (no mínimo a cada 15 minutos), o app pergunta ao provedor se chegou e-mail e mostra
 * os avisos. Conexão direta com o provedor; nenhum servidor intermediário.
 */
public class SyncWorker extends Worker {

    private static final String PERIODIC = "anectta-avisos";
    private static final String NOW = "anectta-avisos-agora";
    /** No máximo isto de avisos por conta a cada verificação. */
    private static final int MAX_PER_CHECK = 20;

    public SyncWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    private static Constraints online() {
        return new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();
    }

    /** Liga (ou desliga) a verificação periódica conforme alguma conta estiver com avisos ligados. */
    public static void schedule(Context ctx) {
        WorkManager wm = WorkManager.getInstance(ctx);
        if (!new NotifyStore(ctx).loadConfig().anyEnabled()) {
            wm.cancelUniqueWork(PERIODIC);
            return;
        }
        PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(SyncWorker.class, 15, TimeUnit.MINUTES)
                .setConstraints(online())
                .build();
        wm.enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.KEEP, req);
    }

    /** Uma verificação agora (ex.: ao ligar os avisos ou pelo botão "Verificar agora"). */
    public static void runNow(Context ctx) {
        OneTimeWorkRequest req = new OneTimeWorkRequest.Builder(SyncWorker.class).setConstraints(online()).build();
        WorkManager.getInstance(ctx).enqueueUniqueWork(NOW, ExistingWorkPolicy.REPLACE, req);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context ctx = getApplicationContext();
        NotifyStore store = new NotifyStore(ctx);
        NotifyStore.Config cfg = store.loadConfig();
        if (!cfg.anyEnabled()) return Result.success();
        SecureVault vault = new SecureVault(ctx);
        MailEngine engine = new MailEngine();
        Calendar now = Calendar.getInstance();
        int minute = now.get(Calendar.HOUR_OF_DAY) * 60 + now.get(Calendar.MINUTE);
        try {
            for (NotifyStore.AccountCfg acc : cfg.accounts) {
                if (!acc.enabled || isStopped()) continue;
                String password = vault.get(SecureVault.passwordKey(acc.id));
                if (password == null) {
                    store.saveError(acc.id, "A senha desta conta não está no aparelho. Abra o app e entre de novo.");
                    continue;
                }
                try {
                    NewMail fresh = engine.fetchNewSince(acc.toMailAccount(password), "INBOX",
                            store.uidValidity(acc.id), store.lastUid(acc.id), MAX_PER_CHECK);
                    if (!fresh.baseline) {
                        Notifier.post(ctx, acc, NotificationPlanner.plan(fresh.messages, cfg.rules.copyFor(acc.email), minute));
                    }
                    store.saveState(acc.id, fresh.uidValidity, fresh.lastUid);
                } catch (MailException e) {
                    store.saveError(acc.id, e.getMessage());
                }
            }
        } finally {
            engine.closeAll();
            store.saveLastRun(System.currentTimeMillis());
        }
        return Result.success();
    }
}
