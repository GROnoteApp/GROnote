import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { isCronBearerAuthorized } from "../_shared/cron-auth.js";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";

const RESEND_FETCH_TIMEOUT_MS = 15_000;
const jsonNoStore = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    "Content-Type": "application/json",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
    "Pragma": "no-cache",
  },
});

// Keep user-controlled plant names and editable template text out of email headers.
const sanitizeEmailSubject = (value: string) =>
  value.replace(/[\x00-\x1F\x7F]/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);

function safeErrorCode(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = String((error as { code?: unknown }).code || "");
    return /^[A-Z0-9_]{1,32}$/.test(code) ? code : "unknown";
  }
  return error instanceof Error ? error.name : "unknown";
}

Deno.serve(async (req: Request) => {
  // This endpoint is scheduled server-to-server only; reject browser-originated calls.
  if (req.headers.has("Origin")) return jsonNoStore({ error: "Forbidden" }, 403);
  if (req.method !== "POST") return jsonNoStore({ error: "Method not allowed" }, 405);
  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const cronSecret = Deno.env.get("FEED_REMINDERS_CRON_SECRET") || "";
  const resendKey = Deno.env.get("RESEND_API_KEY") || "";
  // Gateway JWT verification is disabled; only the dedicated cron secret is accepted.
  // The service-role key below is used exclusively for server-side database access.
  if (!supabaseUrl || !serviceKey || !cronSecret || cronSecret.length < 32) return jsonNoStore({ error: "Server configuration is incomplete" }, 503);
  if (!(await isCronBearerAuthorized(req, cronSecret))) return jsonNoStore({ error: "Unauthorized" }, 401);
  if (!resendKey) return jsonNoStore({ error: "Email delivery is not configured" }, 503);

  const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: reminders, error } = await supabase.from("feed_reminders")
    .select("id, user_id, plant_id, log_id, plant_name, feed_details, notification_email, scheduled_at, scheduled_date, repeat_interval, repeat_unit")
    .is("sent_at", null).lte("scheduled_at", new Date().toISOString())
    .order("scheduled_at", { ascending: true }).limit(100);
  if (error) {
    console.error("Could not load feed reminders. Error code:", safeErrorCode(error));
    return jsonNoStore({ error: "Could not load reminders" }, 500);
  }

  const results = [];
  const { data: emailTemplate, error: templateError } = await supabase.from("feed_email_templates")
    .select("subject_template, html_template, text_template")
    .eq("template_key", "feed_reminder").maybeSingle();
  if (templateError || !emailTemplate) {
    console.error("Could not load editable feed email template. Error code:", safeErrorCode(templateError));
    return jsonNoStore({ error: "Feed reminder email template is not configured" }, 500);
  }
  for (const reminder of reminders || []) {
    // Resolve the reminder against its source journal entry at send time.
    // This prevents a stale/mismatched reminder row from emailing a Weather log.
    const { data: feedLog, error: feedLogError } = await supabase.from("plant_logs")
      .select("type, text").eq("id", reminder.log_id).eq("plant_id", reminder.plant_id)
      .eq("user_id", reminder.user_id).maybeSingle();
    if (feedLogError || !feedLog || feedLog.type !== "Feed") {
      console.error("Skipping reminder without a matching Feed journal entry. Error code:", feedLogError ? safeErrorCode(feedLogError) : "not_found");
      results.push({ id: reminder.id, sent: false, skipped: true, reason: "Feed journal entry not found" });
      continue;
    }
    const feedDetails = String(feedLog.text || reminder.feed_details || "").trim();
    const { data: userResult, error: userError } = await supabase.auth.admin.getUserById(reminder.user_id);
    const to = String(userResult?.user?.email || "").trim().toLowerCase();
    if (userError || !to || !to.includes("@")) {
      console.error("Skipping feed reminder because the account email could not be resolved. Error code:", userError ? safeErrorCode(userError) : "missing_email");
      results.push({ id: reminder.id, sent: false, skipped: true, reason: "Account email unavailable" });
      continue;
    }
    const date = reminder.scheduled_date || new Date(reminder.scheduled_at).toLocaleDateString("en-GB", {
      weekday: "long", year: "numeric", month: "long", day: "numeric", timeZone: "UTC"
    });
    const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char] || char);
    const safePlantName = escapeHtml(String(reminder.plant_name || "your plant"));
    const safeFeedDetails = escapeHtml(feedDetails || "See your Growth Journal for the recorded nutrient feed.").replace(/\r?\n/g, "<br>");
    const safeDate = escapeHtml(date);
    const plainText = emailTemplate.text_template
      .replaceAll("{{plant_name}}", String(reminder.plant_name || "your plant"))
      .replaceAll("{{feed_details}}", feedDetails || "See your Growth Journal for the recorded nutrient feed.")
      .replaceAll("{{scheduled_date}}", date);

    const emailContentHtml = emailTemplate.html_template
      .replaceAll("{{plant_name}}", safePlantName)
      .replaceAll("{{feed_details}}", safeFeedDetails)
      .replaceAll("{{scheduled_date}}", safeDate);

    // Use the same GROnote email identity as the welcome email: cream canvas,
    // warm off-white card, dark-green typography and branded logo/sign-off.
    // The editable template remains the source of the reminder-specific content.
    const html = `<!doctype html><html><body style="margin:0;padding:30px 15px;background:#F7F6F0;font-family:Arial,Helvetica,sans-serif;color:#294b34;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;">
        <tr><td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#FFFEF9;border:1px solid #E4E7DE;border-radius:16px;padding:38px 28px;">
            <tr><td align="center" style="padding-bottom:24px;">
              <img src="https://gronote.pages.dev/GROnote%20Leaf%20Stamp%20Logo.png" alt="GROnote" width="220" style="display:block;width:220px;max-width:100%;height:auto;border:0;">
              <p style="margin:12px 0 0;color:#294b34;font-size:10px;font-weight:700;letter-spacing:3px;">GROW. RECORD. REMEMBER.</p>
            </td></tr>
            <tr><td style="color:#294b34;font-size:15px;line-height:1.7;">${emailContentHtml}</td></tr>
            <tr><td align="center" style="padding-top:28px;border-top:1px solid #E4E7DE;">
              <p style="margin:22px 0 7px;color:#294b34;font-size:15px;font-weight:600;">Happy growing!</p>
              <p style="margin:0;color:#657365;font-size:13px;">The GROnote team</p>
            </td></tr>
          </table>
          <p style="margin:20px 10px 0;color:#7b8178;font-size:11px;line-height:1.5;text-align:center;">Plant reminders from GROnote</p>
        </td></tr>
      </table>
    </body></html>`;

    // Atomically claim this occurrence before contacting Resend. Overlapping cron
    // invocations can read the same due row, but only one can acquire the lease.
    // A five-minute lease recovers automatically if an invocation is terminated.
    const claimTime = new Date().toISOString();
    const staleClaimBefore = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    const { data: claimedReminder, error: claimError } = await supabase.from("feed_reminders")
      .update({ delivery_claimed_at: claimTime })
      .eq("id", reminder.id).is("sent_at", null)
      .or("delivery_claimed_at.is.null,delivery_claimed_at.lt." + staleClaimBefore)
      .select("id").maybeSingle();
    if (claimError || !claimedReminder) {
      if (claimError) {
        console.error("Could not claim a feed reminder. Error code:", safeErrorCode(claimError));
      }
      results.push({ id: reminder.id, sent: false, skipped: true, reason: "Reminder already claimed" });
      continue;
    }

    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(RESEND_FETCH_TIMEOUT_MS),
      headers: {
        Authorization: `Bearer ${resendKey}`,
        "Content-Type": "application/json",
        // The scheduled timestamp distinguishes recurring occurrences while
        // keeping retries of the same reminder delivery idempotent.
        "Idempotency-Key": `feed-reminder/${reminder.id}/${reminder.scheduled_at}`,
      },
      body: JSON.stringify({
        from: "GROnote Feed Reminders <feedback@mail.gronote.co.uk>",
        to: [to],
        subject: sanitizeEmailSubject(emailTemplate.subject_template.replaceAll("{{plant_name}}", String(reminder.plant_name || "your plant"))) || "GROnote feed reminder",
        text: plainText,
        html
      })
    });
    if (!response.ok) {
      console.error("Resend failed for a feed reminder. HTTP status:", response.status);
      const { error: releaseError } = await supabase.from("feed_reminders")
        .update({ delivery_claimed_at: null })
        .eq("id", reminder.id).eq("delivery_claimed_at", claimTime).is("sent_at", null);
      if (releaseError) {
        console.error("Could not release a failed feed reminder claim. Error code:", safeErrorCode(releaseError));
      }
      results.push({ id: reminder.id, sent: false });
      continue;
    }
    if (Number.isInteger(reminder.repeat_interval) && reminder.repeat_interval > 0) {
      const next = new Date((reminder.scheduled_date || new Date(reminder.scheduled_at).toISOString().slice(0, 10)) + "T00:00:00.000Z");
      next.setUTCDate(next.getUTCDate() + reminder.repeat_interval * (reminder.repeat_unit === "weeks" ? 7 : 1));
      const nextDate = next.toISOString().slice(0, 10);
      const nextScheduledAt = new Date(nextDate + "T08:00:00.000Z").toISOString();
      const { error: updateError } = await supabase.from("feed_reminders")
        .update({ scheduled_date: nextDate, scheduled_at: nextScheduledAt, sent_at: null, delivery_claimed_at: null })
        .eq("id", reminder.id).eq("delivery_claimed_at", claimTime).is("sent_at", null);
      if (updateError) {
        console.error("Email sent but recurring reminder could not be rescheduled. Error code:", safeErrorCode(updateError));
        results.push({ id: reminder.id, sent: true, rescheduled: false });
      } else results.push({ id: reminder.id, sent: true, rescheduled: true, next_date: nextDate });
    } else {
      const { error: updateError } = await supabase.from("feed_reminders")
        .update({ sent_at: new Date().toISOString(), delivery_claimed_at: null })
        .eq("id", reminder.id).eq("delivery_claimed_at", claimTime).is("sent_at", null);
      if (updateError) {
        console.error("Email sent but reminder status update failed. Error code:", safeErrorCode(updateError));
        results.push({ id: reminder.id, sent: true, marked: false });
      } else results.push({ id: reminder.id, sent: true });
    }
  }
  return jsonNoStore({ processed: results.length, results });
});