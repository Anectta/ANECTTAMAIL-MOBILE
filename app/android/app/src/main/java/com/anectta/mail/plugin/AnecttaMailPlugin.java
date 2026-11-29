package com.anectta.mail.plugin;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.pdf.PdfRenderer;
import android.net.Uri;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import android.os.PowerManager;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.webkit.MimeTypeMap;

import androidx.activity.result.ActivityResult;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.FileProvider;

import com.anectta.mail.engine.AccountDiscovery;
import com.anectta.mail.engine.AccountCheck;
import com.anectta.mail.engine.MailAccount;
import com.anectta.mail.engine.MailEngine;
import com.anectta.mail.engine.MailErrors;
import com.anectta.mail.engine.MailException;
import com.anectta.mail.engine.MailModels;
import com.anectta.mail.notify.Notifier;
import com.anectta.mail.notify.NotifyStore;
import com.anectta.mail.notify.SyncWorker;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Ponte entre o app (React) e o motor de e-mail nativo.
 *
 * A senha de cada conta fica no {@link SecureVault}. O app só a envia uma vez (ao salvar a
 * conta ou ao testar a conexão); nas demais chamadas, o motor a lê direto do cofre.
 */
@CapacitorPlugin(
        name = "AnecttaMail",
        permissions = {@Permission(strings = {Manifest.permission.POST_NOTIFICATIONS}, alias = "notifications")})
public class AnecttaMailPlugin extends Plugin {

    private final MailEngine engine = new MailEngine();
    /** Uma operação de rede por vez: simples, previsível e sem disputa pela conexão IMAP. */
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    /** Descoberta de servidores e teste de conta: conexões próprias, sem esperar a fila acima. */
    private final ExecutorService setup = Executors.newCachedThreadPool();
    private SecureVault vault;

    @Override
    public void load() {
        vault = new SecureVault(getContext());
        Notifier.ensureChannels(getContext());
        // App aberto pelo toque num aviso (app estava fechado)
        Activity activity = getActivity();
        Intent launch = activity == null ? null : activity.getIntent();
        if (launch != null && Notifier.ACTION_OPEN.equals(launch.getAction())) {
            emitNotificationOpened(launch);
            activity.setIntent(new Intent(activity, activity.getClass()));
        }
    }

    /** App já aberto e a pessoa tocou num aviso. */
    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (intent != null && Notifier.ACTION_OPEN.equals(intent.getAction())) emitNotificationOpened(intent);
    }

    private void emitNotificationOpened(Intent intent) {
        JSObject d = new JSObject();
        d.put("accountId", intent.getStringExtra("accountId"));
        d.put("folder", intent.getStringExtra("folder") == null ? "INBOX" : intent.getStringExtra("folder"));
        d.put("uid", intent.getLongExtra("uid", 0));
        // "true": guarda o evento até a tela do app estar pronta para recebê-lo
        notifyListeners("notificationOpened", d, true);
    }

    @Override
    protected void handleOnDestroy() {
        io.execute(engine::closeAll);
        io.shutdown();
        setup.shutdownNow();
    }

    private static String pwdKey(String accountId) {
        return SecureVault.passwordKey(accountId);
    }

    private interface Task {
        JSObject run() throws Exception;
    }

    private void runAsync(PluginCall call, Task task) {
        runOn(io, call, task);
    }

    private void runOn(ExecutorService executor, PluginCall call, Task task) {
        executor.execute(() -> {
            try {
                JSObject result = task.run();
                call.resolve(result == null ? new JSObject() : result);
            } catch (MailException e) {
                call.reject(e.getMessage(), "MAIL_ERROR");
            } catch (Exception e) {
                call.reject("Erro inesperado: " + MailErrors.rootMessage(e), "UNEXPECTED");
            }
        });
    }

    // ------------------------------------------------------------------ conta e cofre

    private MailAccount accountFrom(PluginCall call) throws MailException {
        JSObject o = call.getObject("account");
        if (o == null) throw new MailException("Conta não informada.");
        MailAccount a = new MailAccount();
        a.email = o.getString("email", "");
        a.displayName = o.getString("displayName", "");
        a.username = o.getString("username", "");
        a.imapHost = o.getString("imapHost", "");
        a.imapPort = o.getInteger("imapPort", 993);
        a.imapSecurity = MailAccount.parseSecurity(o.getString("imapSecurity"), MailAccount.Security.SSL);
        a.smtpHost = o.getString("smtpHost", "");
        a.smtpPort = o.getInteger("smtpPort", 465);
        a.smtpSecurity = MailAccount.parseSecurity(o.getString("smtpSecurity"), MailAccount.Security.SSL);
        if (a.email.trim().isEmpty() || a.imapHost.trim().isEmpty()) {
            throw new MailException("Configure o e-mail e o servidor IMAP da conta.");
        }
        String typed = o.getString("password", "");
        if (typed != null && !typed.isEmpty()) {
            a.password = typed;
        } else {
            String saved = vault.get(pwdKey(o.getString("id", "")));
            if (saved == null) {
                throw new MailException("A senha desta conta não está salva neste aparelho. "
                        + "Abra a configuração da conta e informe a senha novamente.");
            }
            a.password = saved;
        }
        return a;
    }

    @PluginMethod
    public void saveAccountPassword(PluginCall call) {
        String id = call.getString("accountId", "");
        String password = call.getString("password", "");
        if (id.isEmpty() || password.isEmpty()) {
            call.reject("Conta ou senha não informada.");
            return;
        }
        runAsync(call, () -> {
            vault.put(pwdKey(id), password);
            return null;
        });
    }

    @PluginMethod
    public void removeAccountPassword(PluginCall call) {
        String id = call.getString("accountId", "");
        runAsync(call, () -> {
            vault.remove(pwdKey(id));
            engine.closeAll();
            return null;
        });
    }

    @PluginMethod
    public void hasAccountPassword(PluginCall call) {
        String id = call.getString("accountId", "");
        JSObject r = new JSObject();
        r.put("has", vault.has(pwdKey(id)));
        call.resolve(r);
    }

    // ------------------------------------------------------------------ e-mail

    @PluginMethod
    public void testConnection(PluginCall call) {
        runAsync(call, () -> {
            MailAccount a = accountFrom(call);
            JSObject r = new JSObject();
            r.put("message", engine.testConnection(a));
            return r;
        });
    }

    /**
     * Configuração automática: descobre os servidores pelo e-mail (provedor conhecido, base
     * pública, domínio, registro MX ou teste de portas). Só o domínio sai do aparelho.
     */
    @PluginMethod
    public void discoverSettings(PluginCall call) {
        String email = call.getString("email", "");
        runOn(setup, call, () -> {
            AccountDiscovery.Result d = new AccountDiscovery().discover(email);
            JSObject r = new JSObject();
            r.put("found", d.found);
            if (!d.source.isEmpty()) r.put("source", d.source);
            if (!d.providerId.isEmpty()) r.put("providerId", d.providerId);
            if (!d.providerName.isEmpty()) r.put("providerName", d.providerName);
            if (d.incoming != null) r.put("incoming", serverJson(d.incoming));
            if (d.outgoing != null) r.put("outgoing", serverJson(d.outgoing));
            if (!d.oauth.isEmpty()) r.put("oauth", d.oauth);
            r.put("appPassword", d.appPassword);
            r.put("pop3Only", d.pop3Only);
            JSArray trail = new JSArray();
            for (String line : d.trail) trail.put(line);
            r.put("trail", trail);
            return r;
        });
    }

    /** Teste completo: entrada e saída separadamente, com explicação de cada problema. */
    @PluginMethod
    public void testAccount(PluginCall call) {
        runOn(setup, call, () -> {
            AccountCheck.Result t = AccountCheck.run(accountFrom(call));
            JSObject r = new JSObject();
            r.put("incoming", stepJson(t.incoming));
            r.put("outgoing", stepJson(t.outgoing));
            return r;
        });
    }

    private static JSObject serverJson(AccountDiscovery.ServerSpec s) {
        JSObject o = new JSObject();
        o.put("protocol", s.protocol);
        o.put("host", s.host);
        o.put("port", s.port);
        o.put("security", s.security);
        return o;
    }

    private static JSObject stepJson(AccountCheck.Step s) {
        JSObject o = new JSObject();
        o.put("ok", s.ok);
        o.put("message", s.message);
        if (!s.hint.isEmpty()) o.put("hint", s.hint);
        if (!s.helpUrl.isEmpty()) o.put("helpUrl", s.helpUrl);
        if (!s.helpLabel.isEmpty()) o.put("helpLabel", s.helpLabel);
        if (!s.code.isEmpty()) o.put("code", s.code);
        return o;
    }

    @PluginMethod
    public void listFolders(PluginCall call) {
        runAsync(call, () -> {
            JSArray list = new JSArray();
            for (MailModels.FolderInfo f : engine.listFolders(accountFrom(call))) {
                JSObject o = new JSObject();
                o.put("path", f.path);
                o.put("name", f.name);
                o.put("role", f.role);
                o.put("total", f.total);
                o.put("unread", f.unread);
                list.put(o);
            }
            JSObject r = new JSObject();
            r.put("folders", list);
            return r;
        });
    }

    @PluginMethod
    public void fetchHeaders(PluginCall call) {
        runAsync(call, () -> {
            MailModels.HeaderPage page = engine.fetchHeaders(
                    accountFrom(call),
                    call.getString("folder", "INBOX"),
                    call.getInt("limit", 40),
                    longOf(call.getData().opt("beforeUid")));
            return pageJson(page);
        });
    }

    @PluginMethod
    public void searchHeaders(PluginCall call) {
        runAsync(call, () -> {
            MailModels.HeaderPage page = engine.searchHeaders(
                    accountFrom(call),
                    call.getString("folder", "INBOX"),
                    call.getString("text", ""),
                    Boolean.TRUE.equals(call.getBoolean("unseen", false)),
                    Boolean.TRUE.equals(call.getBoolean("flagged", false)),
                    call.getInt("limit", 50));
            return pageJson(page);
        });
    }

    @PluginMethod
    public void fetchBody(PluginCall call) {
        runAsync(call, () -> {
            MailModels.MessageBody b = engine.fetchBody(
                    accountFrom(call),
                    call.getString("folder", "INBOX"),
                    longOf(call.getData().opt("uid")),
                    Boolean.TRUE.equals(call.getBoolean("markSeen", true)));
            JSArray atts = new JSArray();
            for (MailModels.AttachmentInfo a : b.attachments) {
                JSObject o = new JSObject();
                o.put("partId", a.partId);
                o.put("name", a.name);
                o.put("contentType", a.contentType);
                o.put("size", a.size);
                o.put("inline", a.inline);
                atts.put(o);
            }
            JSObject r = new JSObject();
            r.put("uid", b.uid);
            r.put("text", b.text);
            r.put("html", b.html);
            r.put("attachments", atts);
            r.put("listUnsubscribe", b.listUnsubscribe);
            r.put("listUnsubscribePost", b.listUnsubscribePost);
            return r;
        });
    }

    @PluginMethod
    public void setFlags(PluginCall call) {
        runAsync(call, () -> {
            Boolean seen = call.getData().has("seen") ? call.getBoolean("seen") : null;
            Boolean flagged = call.getData().has("flagged") ? call.getBoolean("flagged") : null;
            engine.setFlags(accountFrom(call), call.getString("folder", "INBOX"), uidsOf(call), seen, flagged);
            return null;
        });
    }

    @PluginMethod
    public void moveMessages(PluginCall call) {
        runAsync(call, () -> {
            String to = call.getString("toFolder", "");
            if (to.isEmpty()) throw new MailException("Pasta de destino não informada.");
            engine.moveMessages(accountFrom(call), call.getString("folder", "INBOX"), uidsOf(call), to);
            return null;
        });
    }

    @PluginMethod
    public void deleteMessages(PluginCall call) {
        runAsync(call, () -> {
            engine.deleteMessages(accountFrom(call), call.getString("folder", "INBOX"), uidsOf(call),
                    call.getString("trashFolder", ""));
            return null;
        });
    }

    @PluginMethod
    public void sendMessage(PluginCall call) {
        runAsync(call, () -> {
            JSObject m = call.getObject("message");
            if (m == null) throw new MailException("Mensagem não informada.");
            MailModels.OutgoingMessage out = new MailModels.OutgoingMessage();
            out.to = stringList(m.optJSONArray("to"));
            out.cc = stringList(m.optJSONArray("cc"));
            out.bcc = stringList(m.optJSONArray("bcc"));
            out.subject = m.getString("subject", "");
            out.text = m.getString("text", "");
            out.html = m.getString("html", "");
            out.inReplyTo = m.getString("inReplyTo", "");
            out.references = m.getString("references", "");
            out.saveToSent = m.optBoolean("saveToSent", true);
            JSONArray atts = m.optJSONArray("attachments");
            if (atts != null) {
                for (int i = 0; i < atts.length(); i++) {
                    JSONObject o = atts.optJSONObject(i);
                    if (o == null) continue;
                    MailModels.OutgoingAttachment att = new MailModels.OutgoingAttachment();
                    // Só arquivos da área privada do app podem ser anexados
                    att.path = cacheFile(o.optString("path", "")).getAbsolutePath();
                    att.name = o.optString("name", "");
                    att.contentType = o.optString("contentType", "");
                    out.attachments.add(att);
                }
            }
            MailModels.SendResult res = engine.send(accountFrom(call), out);
            JSObject r = new JSObject();
            r.put("messageId", res.messageId);
            r.put("savedToSent", res.savedToSent);
            r.put("sentFolder", res.sentFolderPath);
            return r;
        });
    }

    // ------------------------------------------------------------------ anexos (arquivos no aparelho)

    /** Anexos recebidos, baixados para abrir (apagados quando o app abre de novo). */
    private File receivedDir() {
        return new File(getContext().getCacheDir(), "anexos");
    }

    /** Arquivos escolhidos para anexar num e-mail (apagados depois do envio). */
    private File outgoingDir() {
        return new File(getContext().getCacheDir(), "anexos-envio");
    }

    /** Só arquivos dentro da área privada do app podem ser lidos, abertos ou anexados. */
    private File cacheFile(String path) throws MailException {
        if (path == null || path.isEmpty()) throw new MailException("Arquivo não informado.");
        try {
            File f = new File(path).getCanonicalFile();
            String cache = getContext().getCacheDir().getCanonicalPath() + File.separator;
            if (!f.getPath().startsWith(cache) || !f.isFile()) throw new MailException("Arquivo não encontrado no aparelho.");
            return f;
        } catch (IOException e) {
            throw new MailException("Arquivo não encontrado no aparelho.");
        }
    }

    private static String mimeOf(String declared, String fileName) {
        if (declared != null && declared.contains("/") && !declared.startsWith("application/octet-stream")) {
            return declared.toLowerCase(Locale.ROOT);
        }
        int dot = fileName == null ? -1 : fileName.lastIndexOf('.');
        if (dot >= 0) {
            String guess = MimeTypeMap.getSingleton().getMimeTypeFromExtension(fileName.substring(dot + 1).toLowerCase(Locale.ROOT));
            if (guess != null) return guess;
        }
        return declared != null && declared.contains("/") ? declared : "application/octet-stream";
    }

    private Uri shareableUri(File f) {
        return FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
    }

    private static void deleteTree(File f) {
        if (f == null || !f.exists()) return;
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteTree(k);
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    @PluginMethod
    public void downloadAttachment(PluginCall call) {
        runAsync(call, () -> {
            String name = call.getString("name", "");
            File f = engine.saveAttachment(
                    accountFrom(call),
                    call.getString("folder", "INBOX"),
                    longOf(call.getData().opt("uid")),
                    call.getString("partId", ""),
                    receivedDir(),
                    name);
            JSObject r = new JSObject();
            r.put("path", f.getAbsolutePath());
            r.put("size", f.length());
            r.put("name", name == null || name.isEmpty() ? f.getName() : name);
            return r;
        });
    }

    /** Abre o PDF com o leitor do próprio Android (sem biblioteca extra). */
    private static PdfRenderer openPdf(File f) throws MailException {
        ParcelFileDescriptor fd;
        try {
            fd = ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
        } catch (IOException e) {
            throw new MailException("Não foi possível abrir este PDF.");
        }
        try {
            return new PdfRenderer(fd);
        } catch (SecurityException e) {
            closeQuietly(fd);
            throw new MailException("Este PDF é protegido por senha. Use \"Abrir com\" para ver em outro app.");
        } catch (IOException | RuntimeException e) {
            closeQuietly(fd);
            throw new MailException("Não foi possível abrir este PDF. Use \"Abrir com\" para ver em outro app.");
        }
    }

    private static void closeQuietly(ParcelFileDescriptor fd) {
        try {
            fd.close();
        } catch (IOException ignored) {
        }
    }

    @PluginMethod
    public void pdfInfo(PluginCall call) {
        runAsync(call, () -> {
            PdfRenderer renderer = openPdf(cacheFile(call.getString("path", "")));
            try {
                JSObject r = new JSObject();
                r.put("pages", renderer.getPageCount());
                return r;
            } finally {
                renderer.close();
            }
        });
    }

    /** Desenha uma página do PDF como imagem (JPEG) na área privada do app. */
    @PluginMethod
    public void renderPdfPage(PluginCall call) {
        runAsync(call, () -> {
            File f = cacheFile(call.getString("path", ""));
            int pageIndex = Math.max(0, call.getInt("page", 0));
            int width = Math.max(200, Math.min(call.getInt("width", 1080), 2048));
            PdfRenderer renderer = openPdf(f);
            try {
                if (pageIndex >= renderer.getPageCount()) throw new MailException("Página não encontrada.");
                PdfRenderer.Page page = renderer.openPage(pageIndex);
                try {
                    int pw = Math.max(1, page.getWidth());
                    int ph = Math.max(1, page.getHeight());
                    int height = Math.max(1, Math.round(width * (float) ph / pw));
                    if (height > 4096) { // páginas muito compridas: limita a memória usada
                        height = 4096;
                        width = Math.max(1, Math.round(4096f * pw / ph));
                    }
                    File dir = new File(receivedDir(), "paginas");
                    if (!dir.isDirectory() && !dir.mkdirs()) throw new MailException("Não foi possível preparar o PDF.");
                    File out = new File(dir, f.getName() + "_p" + pageIndex + "_w" + width + ".jpg");
                    if (!out.isFile()) {
                        Bitmap bmp = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
                        try {
                            bmp.eraseColor(Color.WHITE);
                            page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                            try (OutputStream os = new FileOutputStream(out)) {
                                bmp.compress(Bitmap.CompressFormat.JPEG, 88, os);
                            }
                        } finally {
                            bmp.recycle();
                        }
                    }
                    JSObject r = new JSObject();
                    r.put("path", out.getAbsolutePath());
                    r.put("width", width);
                    r.put("height", height);
                    return r;
                } finally {
                    page.close();
                }
            } finally {
                renderer.close();
            }
        });
    }

    /** "Abrir com": mostra os apps do celular que abrem este tipo de arquivo. */
    @PluginMethod
    public void openWith(PluginCall call) {
        try {
            File f = cacheFile(call.getString("path", ""));
            Uri uri = shareableUri(f);
            Intent view = new Intent(Intent.ACTION_VIEW);
            view.setDataAndType(uri, mimeOf(call.getString("contentType", ""), f.getName()));
            view.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(view, "Abrir com");
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(chooser);
            call.resolve();
        } catch (MailException e) {
            call.reject(e.getMessage(), "MAIL_ERROR");
        } catch (ActivityNotFoundException e) {
            call.reject("Nenhum app deste celular abre este tipo de arquivo.", "NO_APP");
        } catch (Exception e) {
            call.reject("Não foi possível abrir o arquivo: " + MailErrors.rootMessage(e), "UNEXPECTED");
        }
    }

    /** Compartilhar: salvar no Drive, mandar por outro app etc. */
    @PluginMethod
    public void shareFile(PluginCall call) {
        try {
            File f = cacheFile(call.getString("path", ""));
            Uri uri = shareableUri(f);
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType(mimeOf(call.getString("contentType", ""), f.getName()));
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.setClipData(ClipData.newRawUri("", uri));
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(send, "Compartilhar");
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(chooser);
            call.resolve();
        } catch (MailException e) {
            call.reject(e.getMessage(), "MAIL_ERROR");
        } catch (Exception e) {
            call.reject("Não foi possível compartilhar o arquivo: " + MailErrors.rootMessage(e), "UNEXPECTED");
        }
    }

    /** Escolher fotos (seletor de fotos do Android) ou arquivos para anexar. Não pede permissão. */
    @PluginMethod
    public void pickFiles(PluginCall call) {
        boolean photos = "photos".equals(call.getString("kind", "files"));
        Intent intent;
        if (photos && Build.VERSION.SDK_INT >= 33) {
            intent = new Intent(MediaStore.ACTION_PICK_IMAGES);
            intent.putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, 10);
        } else if (photos) {
            intent = new Intent(Intent.ACTION_GET_CONTENT);
            intent.setType("image/*");
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        } else {
            intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.setType("*/*");
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        }
        try {
            startActivityForResult(call, intent, "pickFilesResult");
        } catch (ActivityNotFoundException e) {
            call.reject("O seletor de arquivos do celular não está disponível.", "NO_APP");
        }
    }

    @ActivityCallback
    private void pickFilesResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        List<Uri> uris = new ArrayList<>();
        if (result.getResultCode() == Activity.RESULT_OK && data != null) {
            ClipData clip = data.getClipData();
            if (clip != null) {
                for (int i = 0; i < clip.getItemCount(); i++) {
                    Uri u = clip.getItemAt(i).getUri();
                    if (u != null) uris.add(u);
                }
            } else if (data.getData() != null) {
                uris.add(data.getData());
            }
        }
        // Copiar pode demorar (arquivos grandes): fora da tela, na fila de rede/arquivos
        runAsync(call, () -> copyPicked(uris));
    }

    private static JSObject fileJson(String path, String name, long size, String type) {
        JSObject o = new JSObject();
        o.put("path", path);
        o.put("name", name);
        o.put("size", size);
        o.put("contentType", type);
        return o;
    }

    /** Copia os arquivos escolhidos para a área privada do app (o e-mail é montado a partir dela). */
    private JSObject copyPicked(List<Uri> uris) throws MailException {
        ContentResolver cr = getContext().getContentResolver();
        File dir = outgoingDir();
        if (!uris.isEmpty() && !dir.isDirectory() && !dir.mkdirs()) {
            throw new MailException("Não foi possível preparar a pasta de anexos.");
        }
        JSArray files = new JSArray();
        JSArray skipped = new JSArray();
        for (Uri uri : uris) {
            String name = "anexo";
            long size = -1;
            try (Cursor c = cr.query(uri, new String[] {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}, null, null, null)) {
                if (c != null && c.moveToFirst()) {
                    int ni = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                    int si = c.getColumnIndex(OpenableColumns.SIZE);
                    if (ni >= 0 && !c.isNull(ni)) name = c.getString(ni);
                    if (si >= 0 && !c.isNull(si)) size = c.getLong(si);
                }
            } catch (Exception ignored) {
                // sem nome/tamanho: segue com o padrão
            }
            String type = mimeOf(cr.getType(uri), name);
            if (size > MailEngine.MAX_OUTGOING_ATTACHMENTS_BYTES) {
                skipped.put(fileJson("", name, size, type));
                continue;
            }
            File out = new File(dir, System.currentTimeMillis() + "_" + Math.abs(uri.hashCode()) + "_" + MailEngine.safeFileName(name));
            long copied = 0;
            boolean tooBig = false;
            try (InputStream in = cr.openInputStream(uri); OutputStream os = new FileOutputStream(out)) {
                if (in == null) throw new IOException("sem conteúdo");
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) != -1) {
                    copied += n;
                    if (copied > MailEngine.MAX_OUTGOING_ATTACHMENTS_BYTES) {
                        tooBig = true;
                        break;
                    }
                    os.write(buf, 0, n);
                }
            } catch (IOException | SecurityException e) {
                //noinspection ResultOfMethodCallIgnored
                out.delete();
                skipped.put(fileJson("", name, size, type));
                continue;
            }
            if (tooBig) {
                //noinspection ResultOfMethodCallIgnored
                out.delete();
                skipped.put(fileJson("", name, copied, type));
                continue;
            }
            files.put(fileJson(out.getAbsolutePath(), name, copied, type));
        }
        JSObject r = new JSObject();
        r.put("files", files);
        r.put("skipped", skipped);
        return r;
    }

    /** Apaga anexos baixados ("received"), escolhidos para envio ("outgoing") ou todos. */
    @PluginMethod
    public void clearAttachmentCache(PluginCall call) {
        String scope = call.getString("scope", "all");
        runAsync(call, () -> {
            if (!"outgoing".equals(scope)) deleteTree(receivedDir());
            if (!"received".equals(scope)) deleteTree(outgoingDir());
            return null;
        });
    }

    // ------------------------------------------------------------------ avisos de e-mail novo

    private boolean notificationsAllowed() {
        return Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED;
    }

    private JSObject notificationStatusJson() {
        Context ctx = getContext();
        JSObject r = new JSObject();
        String permission;
        if (notificationsAllowed()) permission = "granted";
        else if (getPermissionState("notifications") == PermissionState.DENIED) permission = "denied";
        else permission = "prompt";
        r.put("permission", permission);
        r.put("enabledInSystem", NotificationManagerCompat.from(ctx).areNotificationsEnabled());
        PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
        r.put("batteryUnrestricted", pm != null && pm.isIgnoringBatteryOptimizations(ctx.getPackageName()));
        NotifyStore store = new NotifyStore(ctx);
        r.put("lastCheckMs", store.lastRun());
        JSObject errors = new JSObject();
        for (NotifyStore.AccountCfg a : store.loadConfig().accounts) {
            String e = store.lastError(a.id);
            if (e != null) errors.put(a.id, e);
        }
        r.put("errors", errors);
        return r;
    }

    @PluginMethod
    public void notificationStatus(PluginCall call) {
        call.resolve(notificationStatusJson());
    }

    /** Pede a permissão de notificação (Android 13+); nos anteriores ela já vem concedida. */
    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (notificationsAllowed()) {
            call.resolve(notificationStatusJson());
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationPermissionResult");
    }

    @PermissionCallback
    private void notificationPermissionResult(PluginCall call) {
        call.resolve(notificationStatusJson());
    }

    /**
     * Recebe do app as contas (sem senha) e as regras dos avisos, e liga/desliga a verificação
     * em segundo plano.
     */
    @PluginMethod
    public void configureNotifications(PluginCall call) {
        JSObject config = call.getObject("config");
        if (config == null) {
            call.reject("Configuração não informada.");
            return;
        }
        Context ctx = getContext();
        NotifyStore store = new NotifyStore(ctx);
        store.saveConfigJson(config.toString());
        SyncWorker.schedule(ctx);
        if (store.loadConfig().anyEnabled()) SyncWorker.runNow(ctx);
        call.resolve();
    }

    /** O app mostrou a Caixa de Entrada até `maxUid`: essas mensagens não viram aviso depois. */
    @PluginMethod
    public void markInboxSeen(PluginCall call) {
        String accountId = call.getString("accountId", "");
        long uidValidity = longOf(call.getData().opt("uidValidity"));
        long maxUid = longOf(call.getData().opt("maxUid"));
        if (!accountId.isEmpty() && uidValidity > 0 && maxUid > 0) {
            new NotifyStore(getContext()).markSeen(accountId, uidValidity, maxUid);
        }
        call.resolve();
    }

    /** Some com os avisos de uma conta (a pessoa está olhando a Caixa de Entrada dela). */
    @PluginMethod
    public void clearNotifications(PluginCall call) {
        String accountId = call.getString("accountId", "");
        if (!accountId.isEmpty()) Notifier.cancelAccount(getContext(), accountId);
        call.resolve();
    }

    /** Verificação agora (botão "Verificar agora" nas Configurações). */
    @PluginMethod
    public void checkNow(PluginCall call) {
        SyncWorker.runNow(getContext());
        call.resolve();
    }

    private void openSettings(PluginCall call, Intent intent) {
        try {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            try {
                Intent details = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()));
                details.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getActivity().startActivity(details);
                call.resolve();
            } catch (Exception again) {
                call.reject("Não foi possível abrir os ajustes do Android.", "UNEXPECTED");
            }
        }
    }

    /** Ajustes de bateria do Android (para liberar o app e os avisos chegarem no horário). */
    @PluginMethod
    public void openBatterySettings(PluginCall call) {
        openSettings(call, new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
    }

    /** Ajustes de notificação do app no Android (sons, canais, tela bloqueada). */
    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
        intent.putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
        openSettings(call, intent);
    }

    /** Mensagens da mesma conversa nas pastas indicadas (da mais antiga para a mais nova). */
    @PluginMethod
    public void fetchThread(PluginCall call) {
        runAsync(call, () -> {
            List<MailModels.MessageHeader> list = engine.fetchThread(
                    accountFrom(call),
                    stringList(call.getData().optJSONArray("folders")),
                    stringList(call.getData().optJSONArray("ids")),
                    call.getInt("limit", 40));
            JSArray msgs = new JSArray();
            for (MailModels.MessageHeader h : list) msgs.put(headerJson(h));
            JSObject r = new JSObject();
            r.put("messages", msgs);
            return r;
        });
    }

    /** Cabeçalho de uma mensagem pelo UID (ao tocar num aviso); `null` se ela não existe mais. */
    @PluginMethod
    public void fetchHeader(PluginCall call) {
        runAsync(call, () -> {
            MailModels.MessageHeader h = engine.fetchHeaderByUid(
                    accountFrom(call), call.getString("folder", "INBOX"), longOf(call.getData().opt("uid")));
            JSObject r = new JSObject();
            r.put("header", h == null ? null : headerJson(h));
            return r;
        });
    }

    // ------------------------------------------------------------------ conversões

    private static JSObject pageJson(MailModels.HeaderPage page) throws JSONException {
        JSArray msgs = new JSArray();
        for (MailModels.MessageHeader h : page.messages) msgs.put(headerJson(h));
        JSObject r = new JSObject();
        r.put("folder", page.folderPath);
        r.put("uidValidity", page.uidValidity);
        r.put("total", page.total);
        r.put("hasMore", page.hasMore);
        r.put("messages", msgs);
        return r;
    }

    private static JSObject headerJson(MailModels.MessageHeader h) throws JSONException {
        JSObject o = new JSObject();
        o.put("uid", h.uid);
        o.put("messageId", h.messageId);
        o.put("inReplyTo", h.inReplyTo);
        o.put("references", h.references);
        o.put("from", addressJson(h.from));
        JSArray to = new JSArray();
        for (MailModels.Address a : h.to) to.put(addressJson(a));
        o.put("to", to);
        JSArray cc = new JSArray();
        for (MailModels.Address a : h.cc) cc.put(addressJson(a));
        o.put("cc", cc);
        JSArray replyTo = new JSArray();
        for (MailModels.Address a : h.replyTo) replyTo.put(addressJson(a));
        o.put("replyTo", replyTo);
        o.put("subject", h.subject);
        o.put("date", h.dateMillis);
        o.put("seen", h.seen);
        o.put("flagged", h.flagged);
        o.put("answered", h.answered);
        o.put("hasAttachments", h.hasAttachments);
        o.put("size", h.size);
        if (h.folder != null && !h.folder.isEmpty()) o.put("folder", h.folder);
        return o;
    }

    private static JSObject addressJson(MailModels.Address a) {
        JSObject o = new JSObject();
        o.put("name", a.name);
        o.put("email", a.email);
        return o;
    }

    private static long longOf(Object v) {
        if (v instanceof Number) return ((Number) v).longValue();
        if (v instanceof String) {
            try {
                return Long.parseLong(((String) v).trim());
            } catch (NumberFormatException ignored) {
            }
        }
        return 0L;
    }

    private static long[] uidsOf(PluginCall call) throws MailException {
        JSONArray arr = call.getData().optJSONArray("uids");
        if (arr == null || arr.length() == 0) throw new MailException("Nenhuma mensagem informada.");
        long[] out = new long[arr.length()];
        for (int i = 0; i < arr.length(); i++) out[i] = longOf(arr.opt(i));
        return out;
    }

    private static List<String> stringList(JSONArray arr) {
        List<String> out = new ArrayList<>();
        if (arr == null) return out;
        for (int i = 0; i < arr.length(); i++) {
            String s = arr.optString(i, "").trim();
            if (!s.isEmpty()) out.add(s);
        }
        return out;
    }
}
