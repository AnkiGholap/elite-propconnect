import "server-only";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { authorize, type Actor } from "@/server/permissions";
import { HttpError, notFound } from "@/server/security/api";
import { rateLimit } from "@/server/security/rate-limit";
import { contactKeys, normalisePhone } from "@/features/crm/contact-key";
import { whatsappSendSchema } from "@/features/marketing/schema";
import { ProviderApiError, TokenExpiredError } from "@/server/integrations/provider";
import { flagActionRequired } from "./marketing-connections";
import { requireProvider, type Ctx } from "./marketing-shared";

export type ConsentVerdict = { allowed: true } | { allowed: false; code: "consent_required" | "opted_out"; message: string };

/** Latest WhatsApp marketing consent decision across all identity keys of a contact. An opt-out after an opt-in wins. */
export async function whatsappMarketingConsent(keys: string[]): Promise<ConsentVerdict> {
  if (keys.length === 0) return { allowed: false, code: "consent_required", message: "The contact has no identifier to match consent against." };
  const latest = await db.consentRecord.findFirst({ where: { type: "MARKETING_WHATSAPP", subjectKey: { in: keys } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
  if (!latest) return { allowed: false, code: "consent_required", message: "No WhatsApp marketing opt-in is recorded for this contact." };
  if (!latest.granted) return { allowed: false, code: "opted_out", message: "The contact has opted out of WhatsApp messages." };
  return { allowed: true };
}

export async function listWhatsappTemplates(actor: Actor | null) {
  authorize(actor, "marketing:read");
  const adapter = await requireProvider("whatsapp");
  return (await adapter.listTemplates()).filter((t) => t.status === "APPROVED");
}

/** Sends one approved template to one consenting lead through the official API. */
export async function sendTemplateToLead(actor: Actor | null, raw: unknown, ctx: Ctx = {}) {
  authorize(actor, "marketing:approve");
  const input = whatsappSendSchema.parse(raw);
  await rateLimit(`marketing:wa-send:${actor.userId}`, 60, 600);

  const lead = await db.lead.findFirst({ where: { id: input.leadId, deletedAt: null }, select: { id: true, phone: true, email: true, contactKey: true } });
  if (!lead) throw notFound("Lead");
  const phone = normalisePhone(lead.phone);
  if (!phone) throw new HttpError(422, "validation_error", "The lead has no valid phone number.", { leadId: "No valid phone number" });

  const keys = [...new Set([...contactKeys({ phone: lead.phone, email: lead.email }), lead.contactKey])];
  const consent = await whatsappMarketingConsent(keys);
  if (!consent.allowed) throw new HttpError(409, consent.code, consent.message);

  const adapter = await requireProvider("whatsapp");
  const template = (await adapter.listTemplates()).find((t) => t.name === input.templateName && t.status === "APPROVED" && (t.language === input.language || t.language.startsWith(input.language)));
  if (!template) throw new HttpError(422, "validation_error", "Only templates approved by WhatsApp can be sent.", { templateName: "This template is not approved for the chosen language." });

  const key = `wa-send:${input.requestKey}`;
  const claim = await db.idempotencyKey.createMany({ data: [{ key }], skipDuplicates: true });
  if (claim.count === 0) {
    const prior = await db.idempotencyKey.findUnique({ where: { key } });
    return { deduplicated: true, remoteId: (prior?.response as { remoteId?: string } | null)?.remoteId ?? null };
  }

  // Re-check immediately before sending so an opt-out received meanwhile is honoured.
  const again = await whatsappMarketingConsent(keys);
  if (!again.allowed) {
    await db.idempotencyKey.deleteMany({ where: { key } });
    throw new HttpError(409, again.code, again.message);
  }
  try {
    const sent = await adapter.sendTemplate({ toPhoneDigits: phone, templateName: template.name, language: template.language, bodyParams: input.bodyParams, idempotencyKey: key });
    await db.idempotencyKey.update({ where: { key }, data: { response: { remoteId: sent.remoteId } } });
    await db.leadActivity.create({ data: { leadId: lead.id, kind: "whatsapp_template_sent", actorId: actor.userId, body: `WhatsApp template "${template.name}" sent (message ${sent.remoteId}).` } });
    await audit({ actorId: actor.userId, action: "marketing.whatsapp.send", resource: "lead", resourceId: lead.id, meta: { template: template.name, remoteId: sent.remoteId }, requestId: ctx.requestId, ip: ctx.ip });
    return { deduplicated: false, remoteId: sent.remoteId };
  } catch (e) {
    await db.idempotencyKey.deleteMany({ where: { key } });
    if (e instanceof TokenExpiredError) {
      await flagActionRequired("whatsapp", null, "WhatsApp rejected the access token. Replace WHATSAPP_ACCESS_TOKEN.");
      throw new HttpError(409, "provider_unavailable", "ACTION_REQUIRED: WhatsApp rejected the access token.");
    }
    if (e instanceof ProviderApiError) throw new HttpError(e.retryable ? 502 : 422, "provider_error", e.message);
    throw e;
  }
}
