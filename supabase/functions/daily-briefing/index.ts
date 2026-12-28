// ═════════════════════════════════════════════════════════════════════════════
// Edge Function : briefing du matin
//
// Appelée chaque jour à 7 h par pg_cron (voir supabase/cron.sql), avec l'en-tête
// x-cron-secret : secret aléatoire stocké chiffré dans Supabase Vault et vérifié
// en base par verify_cron_secret() — aucun secret à saisir à la main.
//   1. génère les alertes du jour (FEFO, réappro, impayés)
//   2. construit le briefing et l'envoie sur Telegram aux managers / CFO / admin
//      qui ont renseigné leur telegram_chat_id
//   3. l'enregistre comme alerte "info" (visible dans l'app)
//   4. sauvegarde toute la base dans l'espace privé « sauvegardes »
// Avec ?dry=1 : renvoie le texte sans rien envoyer.
// ═════════════════════════════════════════════════════════════════════════════
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { briefingText, json } from "../_shared/format.ts";

const TELEGRAM_BOT_TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";

async function sendTelegram(chatId: string, text: string): Promise<boolean> {
  if (!TELEGRAM_BOT_TOKEN) return false;
  const res = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
  });
  if (!res.ok) console.error("Telegram", chatId, res.status, await res.text());
  return res.ok;
}

/** Copie complète de la base, compressée, dans un espace privé. 14 jours gardés, plus le 1er de chaque mois. */
async function saveBackup(admin: SupabaseClient) {
  const { data, error } = await admin.rpc("backup_snapshot");
  if (error) throw new Error(error.message);
  const zipped = await new Response(new Blob([JSON.stringify(data)]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer();
  const day = new Date().toISOString().slice(0, 10);
  const up = await admin.storage.from("sauvegardes").upload(`${day}.json.gz`, zipped, { contentType: "application/gzip", upsert: true });
  if (up.error) throw new Error(up.error.message);
  await admin.from("app_settings").upsert({ key: "last_backup_at", value: new Date().toISOString(), updated_at: new Date().toISOString() });
  const { data: files } = await admin.storage.from("sauvegardes").list("", { limit: 200, sortBy: { column: "name", order: "desc" } });
  const old = (files ?? []).map((f) => f.name).filter((n) => /^\d{4}-\d{2}-\d{2}\.json\.gz$/.test(n) && !n.slice(8).startsWith("01")).slice(14);
  if (old.length) await admin.storage.from("sauvegardes").remove(old);
  return { bytes: zipped.byteLength, removed: old.length };
}

Deno.serve(async (req) => {
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  const secret = req.headers.get("x-cron-secret") ?? "";
  const { data: valid } = secret ? await admin.rpc("verify_cron_secret", { p: secret }) : { data: false };
  if (!valid) return json({ error: "Non autorisé" }, 401);
  const dry = new URL(req.url).searchParams.get("dry") === "1";

  const alerts = await admin.rpc("generate_alerts");
  if (alerts.error) return json({ error: alerts.error.message }, 500);

  const { data: briefing, error } = await admin.rpc("daily_briefing");
  if (error) return json({ error: error.message }, 500);
  const text = briefingText(briefing);
  if (dry) return json({ text, alerts_created: alerts.data });

  const { data: recipients } = await admin.from("profiles").select("id, telegram_chat_id")
    .eq("active", true).in("role", ["manager", "cfo", "admin"]).not("telegram_chat_id", "is", null);
  let sent = 0;
  for (const r of recipients ?? []) {
    // Chacun reçoit le briefing des sociétés où il travaille
    const { data: sien } = await admin.rpc("daily_briefing_for", { p_user: r.id });
    if (sien && await sendTelegram(r.telegram_chat_id, briefingText(sien))) sent++;
  }

  await admin.from("alerts").insert({
    level: "info", kind: "briefing", title: "Briefing du matin", body: text,
    dedupe_key: `briefing:${briefing.date}`,
  });
  const backup = await saveBackup(admin).catch((e) => ({ error: (e as Error).message }));
  return json({ ok: true, sent, alerts_created: alerts.data, backup });
});
