package com.anectta.mail.notify;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import com.anectta.mail.engine.MailModels.Address;
import com.anectta.mail.engine.MailModels.MessageHeader;

import org.junit.Test;

import java.util.Arrays;
import java.util.HashSet;
import java.util.List;

/** Regras dos avisos de e-mail novo (sem Android). */
public class NotificationPlannerTest {

    private static MessageHeader msg(long uid, String from, boolean seen) {
        MessageHeader h = new MessageHeader();
        h.uid = uid;
        h.from = new Address("", from);
        h.subject = "Assunto " + uid;
        h.seen = seen;
        return h;
    }

    private static NotificationPlanner.Rules rules() {
        NotificationPlanner.Rules r = new NotificationPlanner.Rules();
        r.ownEmail = "eu@exemplo.com.br";
        r.important = new HashSet<>(Arrays.asList("chefe@empresa.com.br", "@cliente.com.br"));
        return r;
    }

    @Test
    public void avisaSoNaoLidasDeOutrasPessoas() {
        List<NotificationPlanner.Alert> alerts = NotificationPlanner.plan(Arrays.asList(
                msg(1, "ana@x.com", false),
                msg(2, "bia@x.com", true),           // já lida em outro aparelho
                msg(3, "EU@exemplo.com.br", false)), // enviada por você
                rules(), 10 * 60);
        assertEquals(1, alerts.size());
        assertEquals(1, alerts.get(0).header.uid);
        assertFalse(alerts.get(0).important);
        assertFalse(alerts.get(0).silent);
    }

    @Test
    public void importantesPorEmailOuDominio() {
        assertTrue(NotificationPlanner.isImportant("Chefe@Empresa.com.br", rules().important));
        assertTrue(NotificationPlanner.isImportant("qualquer@cliente.com.br", rules().important));
        assertFalse(NotificationPlanner.isImportant("outro@empresa.com.br", rules().important));

        NotificationPlanner.Rules r = rules();
        r.onlyImportant = true;
        List<NotificationPlanner.Alert> alerts = NotificationPlanner.plan(Arrays.asList(
                msg(1, "ana@x.com", false), msg(2, "joao@cliente.com.br", false)), r, 600);
        assertEquals(1, alerts.size());
        assertTrue(alerts.get(0).important);
    }

    @Test
    public void horarioDeSilencioPassandoDaMeiaNoite() {
        assertTrue(NotificationPlanner.inQuietHours(23 * 60, 22 * 60, 7 * 60));
        assertTrue(NotificationPlanner.inQuietHours(6 * 60 + 59, 22 * 60, 7 * 60));
        assertFalse(NotificationPlanner.inQuietHours(7 * 60, 22 * 60, 7 * 60));
        assertTrue(NotificationPlanner.inQuietHours(13 * 60, 12 * 60, 14 * 60));
        assertFalse(NotificationPlanner.inQuietHours(13 * 60, 9 * 60, 9 * 60));

        NotificationPlanner.Rules r = rules();
        r.quietEnabled = true;
        assertTrue(NotificationPlanner.plan(Arrays.asList(msg(1, "ana@x.com", false)), r, 23 * 60).get(0).silent);
        assertFalse(NotificationPlanner.plan(Arrays.asList(msg(1, "ana@x.com", false)), r, 12 * 60).get(0).silent);
        assertEquals(22 * 60 + 30, NotificationPlanner.parseTime("22:30", 0));
        assertEquals(5, NotificationPlanner.parseTime("25:00", 5));
    }

    @Test
    public void respostaPeloAviso() {
        assertEquals("Re: Pedido 123", NotificationPlanner.replySubject("Pedido 123"));
        assertEquals("RES: Pedido", NotificationPlanner.replySubject("RES: Pedido"));
        assertEquals("Ok!\n\n-- \nEnviado do meu celular", NotificationPlanner.replyText(" Ok! ", "Enviado do meu celular"));
        assertEquals("Ok!", NotificationPlanner.replyText("Ok!", ""));
        String html = NotificationPlanner.replyHtml("Oi <b>\n\n-- \nAna");
        assertTrue(html, html.contains("<div>Oi &lt;b&gt;</div>"));
        assertTrue(html, html.contains("<div style=\"color:#64748b\">Ana</div>"));
        assertEquals("<a@x> <b@x>", NotificationPlanner.replyReferences("<a@x>", "<b@x>"));
        assertEquals("<b@x>", NotificationPlanner.replyReferences("", "<b@x>"));
    }
}
