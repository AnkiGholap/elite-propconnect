import "server-only";

export type Mail = { to: string; subject: string; text: string; html?: string };

/**
 * Transactional email. EMAIL_DRIVER=log prints to the server log (local/preview only);
 * EMAIL_DRIVER=resend sends via Resend. Unconfigured production sending fails loudly.
 */
export async function sendEmail(mail: Mail): Promise<{ delivered: boolean; driver: string }> {
  const driver = process.env.EMAIL_DRIVER ?? "log";
  if (driver === "resend") {
    const key = process.env.RESEND_API_KEY;
    const from = process.env.EMAIL_FROM;
    if (!key || !from) throw new Error("Email provider not configured (RESEND_API_KEY / EMAIL_FROM)");
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: mail.to, subject: mail.subject, text: mail.text, html: mail.html }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Email provider error ${res.status}`);
    return { delivered: true, driver };
  }
  if (process.env.APP_ENV === "production") throw new Error("EMAIL_DRIVER=log is not allowed in production");
  console.info(`[email:log] to=${mail.to} subject="${mail.subject}"\n${mail.text}`);
  return { delivered: false, driver: "log" };
}
