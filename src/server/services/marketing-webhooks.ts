import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { authorize, type Actor } from "@/server/permissions";
import { HttpError, notFound } from "@/server/security/api";
import { contactKeys, normaliseEmail, normalisePhone } from "@/features/crm/contact-key";
import { hasConsentEvidence, personFromFields } from "@/features/marketing/lead-form";
import { campaignUtmKey } from "@/features/marketing/utm";
import { isOptOutText } from "@/features/marketing/whatsapp-links";
import { extractMetaEvents, isFreshEvent, verifyHubSignature, type LeadgenValue } from "@/server/integrations/meta/webhook";
import { getProvider } from "@/server/integrations/provider-registry";
import type { MetaLeadDetails } from "@/server/integrations/provider";
import { getCredential } from "@/server/integrations/provider-store";
import type { Ctx } from "./marketing-shared";

type Tx = Prisma.TransactionClient;
export type WebhookResponse = { status: number; body: Record<string, unknown> };

const OPT_OUT_SOURCE = "whatsapp_inbound_stop";

async function storeEvent(provider: string, eventId: string, payload: Prisma.InputJsonValue, stale: boolean) {
  const created = await db.providerWebhookEvent.createMany({
    data: [{ provider, eventId, payload, ...(stale ? { processedAt: new Date(), error: "stale_event: outside the accepted time window" } : {}) }],
    skipDuplicates: true,
  });
  const row = await db.providerWebhookEvent.findUniqueOrThrow({ where: { provider_eventId: { provider, eventId } } });
  return { row, isNew: created.count === 1 };
}

/** Records the failure on the event so staff can replay it; never throws. */
async function runSafely(rowId: string): Promise<"processed" | "failed" | "duplicate"> {
  try {
    return await processStoredEvent(rowId);
  } catch (e) {
    const message = (e instanceof Error ? e.message : "processing failed").slice(0, 500);
    await db.providerWebhookEvent.update({ where: { id: rowId }, data: { error: message } }).catch(() => undefined);
    return "failed";
  }
}

export async function handleMetaWebhook(rawBody: string, signature: string | null, now = new Date()): Promise<WebhookResponse> {
  const secret = process.env.META_APP_SECRET;
  if (!secret) return { status: 503, body: { error: "not_configured" } };
  if (!verifyHubSignature(rawBody, signature, secret)) return { status: 401, body: { error: "invalid_signature" } };
  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return { status: 400, body: { error: "malformed_json" } };
  }
  const events = extractMetaEvents(payload);
  if (!events) return { status: 400, body: { error: "unsupported_payload" } };
  const result = { received: events.length, processed: 0, duplicates: 0, failed: 0, ignored: 0 };
  for (const ev of events) {
    const fresh = isFreshEvent(ev.timeSec, now);
    const stored = ev.kind === "leadgen" ? { kind: "leadgen", value: ev.value, timeSec: ev.timeSec } : { kind: "other", field: ev.field, timeSec: ev.timeSec };
    const { row, isNew } = await storeEvent("meta", ev.eventId, stored as Prisma.InputJsonValue, !fresh);
    if (!fresh) {
      result.ignored++;
      continue;
    }
    if (!isNew && row.processedAt) {
      result.duplicates++;
      continue;
    }
    const outcome = await runSafely(row.id);
    if (outcome === "processed") result.processed++;
    else if (outcome === "duplicate") result.duplicates++;
    else result.failed++;
  }
  return { status: 200, body: result };
}

type WaMessage = { id: string; from: string; timestamp?: string; type?: string; text?: { body?: string } };
type WaStatus = { id: string; status: string; timestamp?: string; recipient_id?: string; errors?: { code?: number; title?: string }[] };

export async function handleWhatsAppWebhook(rawBody: string, signature: string | null, now = new Date()): Promise<WebhookResponse> {
  const secret = process.env.WHATSAPP_APP_SECRET ?? process.env.META_APP_SECRET;
  if (!secret) return { status: 503, body: { error: "not_configured" } };
  if (!verifyHubSignature(rawBody, signature, secret)) return { status: 401, body: { error: "invalid_signature" } };
  let payload: { object?: string; entry?: { changes?: { field?: string; value?: { messages?: WaMessage[]; statuses?: WaStatus[] } }[] }[] };
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return { status: 400, body: { error: "malformed_json" } };
  }
  if (payload.object !== "whatsapp_business_account" || !Array.isArray(payload.entry)) return { status: 400, body: { error: "unsupported_payload" } };
  const result = { received: 0, processed: 0, duplicates: 0, failed: 0, ignored: 0 };
  for (const entry of payload.entry) {
    for (const change of entry.changes ?? []) {
      const items: { eventId: string; stored: Record<string, unknown>; ts: number | null }[] = [];
      for (const m of change.value?.messages ?? []) {
        if (!m?.id || !m.from) continue;
        const body = m.type === "text" ? (m.text?.body ?? "") : "";
        items.push({ eventId: `wamid:${m.id}`, ts: m.timestamp ? Number(m.timestamp) : null, stored: { kind: "message", from: m.from, type: m.type ?? null, optOut: isOptOutText(body), timestamp: m.timestamp ?? null } });
      }
      for (const s of change.value?.statuses ?? []) {
        if (!s?.id || !s.status) continue;
        items.push({ eventId: `status:${s.id}:${s.status}`, ts: s.timestamp ? Number(s.timestamp) : null, stored: { kind: "status", status: s.status, recipient: s.recipient_id ?? null, errors: s.errors ?? null, timestamp: s.timestamp ?? null } });
      }
      for (const it of items) {
        result.received++;
        const fresh = isFreshEvent(Number.isFinite(it.ts) ? it.ts : null, now);
        const { row, isNew } = await storeEvent("whatsapp", it.eventId, it.stored as Prisma.InputJsonValue, !fresh);
        if (!fresh) {
          result.ignored++;
          continue;
        }
        if (!isNew && row.processedAt) {
          result.duplicates++;
          continue;
        }
        const o = await runSafely(row.id);
        if (o === "processed") result.processed++;
        else if (o === "duplicate") result.duplicates++;
        else result.failed++;
      }
    }
  }
  return { status: 200, body: result };
}

/** Idempotent: the event row is locked and marked processed in the same transaction as its side effects. */
export async function processStoredEvent(rowId: string): Promise<"processed" | "duplicate"> {
  const row = await db.providerWebhookEvent.findUnique({ where: { id: rowId } });
  if (!row) throw new Error("Webhook event not found");
  if (row.processedAt) return "duplicate";
  const p = row.payload as Record<string, unknown>;

  if (row.provider === "meta" && p.kind === "leadgen") {
    const value = p.value as LeadgenValue;
    const cred = value.page_id ? await getCredential("FACEBOOK", { externalId: value.page_id }) : null;
    if (!cred) throw new Error(`No connected Facebook Page token for page ${value.page_id ?? "unknown"}; reconnect Meta, then replay this event.`);
    const details = await getProvider("meta").fetchLeadDetails(value.leadgen_id, cred.credential.accessToken);
    return db.$transaction((tx) => captureMetaLead(tx, rowId, value, details));
  }
  if (row.provider === "whatsapp" && p.kind === "message") {
    return db.$transaction(async (tx) => {
      const done = await lockEvent(tx, rowId);
      if (done) return "duplicate";
      if (p.optOut === true) await recordWhatsAppOptOut(tx, String(p.from));
      await tx.providerWebhookEvent.update({ where: { id: rowId }, data: { processedAt: new Date(), error: null } });
      return "processed";
    });
  }
  await db.providerWebhookEvent.update({ where: { id: rowId }, data: { processedAt: new Date(), error: null } });
  return "processed";
}

async function lockEvent(tx: Tx, rowId: string): Promise<boolean> {
  await tx.$queryRaw`SELECT id FROM provider_webhook_events WHERE id = ${rowId} FOR UPDATE`;
  const ev = await tx.providerWebhookEvent.findUnique({ where: { id: rowId }, select: { processedAt: true } });
  return !!ev?.processedAt;
}

async function recordWhatsAppOptOut(tx: Tx, fromDigits: string) {
  const key = normalisePhone(fromDigits);
  if (!key) return;
  const lead = await tx.lead.findFirst({ where: { contactKey: key, deletedAt: null }, select: { id: true } });
  await tx.consentRecord.create({ data: { leadId: lead?.id ?? null, subjectKey: key, type: "MARKETING_WHATSAPP", granted: false, textVersion: "opt-out-keyword", source: OPT_OUT_SOURCE } });
  if (lead) await tx.leadActivity.create({ data: { leadId: lead.id, kind: "consent_opt_out", body: "The contact opted out of WhatsApp messages by replying with a stop keyword." } });
}

async function captureMetaLead(tx: Tx, rowId: string, value: LeadgenValue, d: MetaLeadDetails): Promise<"processed" | "duplicate"> {
  const person = personFromFields(d.fields);
  const phone = normalisePhone(person.phone);
  const email = normaliseEmail(person.email);
  const keys = contactKeys({ phone, email });

  if (await lockEvent(tx, rowId)) return "duplicate";
  if (keys.length === 0) {
    await tx.providerWebhookEvent.update({ where: { id: rowId }, data: { processedAt: new Date(), error: "no_contact_details: the lead has no usable phone or email" } });
    return "processed";
  }
  for (const k of [...keys].sort()) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`lead:${k}`}, 0))`;

  const consentVerified = hasConsentEvidence(d.fields, d.disclaimerResponses);
  const campaign = d.campaignId ? await tx.campaign.findFirst({ where: { remoteId: d.campaignId }, select: { id: true, projectId: true } }) : null;
  const existing = await tx.lead.findFirst({ where: { contactKey: { in: keys }, deletedAt: null, status: { notIn: ["LOST", "BOOKED"] } }, orderBy: { createdAt: "asc" }, select: { id: true } });
  const contactKey = keys[0]!;

  let leadId: string;
  let created = false;
  if (existing) {
    leadId = existing.id;
    await tx.lead.update({ where: { id: leadId }, data: { ...(email ? { email } : {}), ...(phone ? { phone } : {}) } });
  } else {
    const lead = await tx.lead.create({
      data: {
        name: person.name,
        email,
        phone,
        contactKey,
        source: "META_LEAD_FORM",
        attribution: {
          source: "meta_lead_form",
          leadgenId: value.leadgen_id,
          formId: d.formId,
          adId: d.adId,
          adsetId: d.adsetId,
          metaCampaignId: d.campaignId,
          consentUnverified: !consentVerified,
        } as Prisma.InputJsonValue,
      },
      select: { id: true },
    });
    leadId = lead.id;
    created = true;
    await tx.leadStatusHistory.create({ data: { leadId, fromStatus: null, toStatus: "NEW", reason: "Meta lead form" } });
    await tx.marketingAttribution.create({
      data: { leadId, utmSource: "meta", utmMedium: "paid_social", utmCampaign: campaign ? campaignUtmKey(campaign.id) : null, clickId: value.leadgen_id, campaignId: campaign?.id ?? null },
    });
  }

  if (consentVerified) {
    await tx.consentRecord.create({ data: { leadId, subjectKey: contactKey, type: "CONTACT", granted: true, textVersion: `meta-lead-form:${d.formId ?? "unknown"}`, source: "meta_lead_form" } });
  } else {
    await tx.leadActivity.create({
      data: { leadId, kind: "consent_unverified", body: "Meta lead form did not include consent evidence. Do not contact this person until consent is confirmed." },
    });
  }
  if (campaign?.projectId) {
    await tx.leadProjectInterest.upsert({ where: { leadId_projectId: { leadId, projectId: campaign.projectId } }, create: { leadId, projectId: campaign.projectId }, update: {} });
  }
  await tx.leadActivity.create({ data: { leadId, kind: "meta_lead_form", body: `Lead received from a Meta lead form${campaign ? " (campaign linked)" : ""}.` } });
  await tx.outboxEvent.create({
    data: { type: created ? "LeadCreated" : "LeadInterestAdded", resourceId: leadId, payload: { leadId, projectId: campaign?.projectId ?? null, source: "META_LEAD_FORM", consentUnverified: !consentVerified } },
  });
  await tx.providerWebhookEvent.update({ where: { id: rowId }, data: { processedAt: new Date(), error: null } });
  return "processed";
}

export async function listWebhookEvents(actor: Actor | null, opts: { failedOnly?: boolean } = {}) {
  authorize(actor, "marketing:connect");
  const rows = await db.providerWebhookEvent.findMany({
    where: opts.failedOnly ? { processedAt: null, error: { not: null } } : {},
    orderBy: { receivedAt: "desc" },
    take: 100,
    select: { id: true, provider: true, eventId: true, processedAt: true, error: true, receivedAt: true },
  });
  return rows.map((r) => ({ ...r, processedAt: r.processedAt?.toISOString() ?? null, receivedAt: r.receivedAt.toISOString() }));
}

export async function replayWebhookEvent(actor: Actor | null, id: string, ctx: Ctx = {}) {
  authorize(actor, "marketing:connect");
  const row = await db.providerWebhookEvent.findUnique({ where: { id }, select: { id: true, processedAt: true, provider: true, eventId: true } });
  if (!row) throw notFound("Webhook event");
  if (row.processedAt) throw new HttpError(409, "conflict", "This event was already processed.");
  let outcome: "processed" | "duplicate";
  try {
    outcome = await processStoredEvent(id);
    await db.providerWebhookEvent.update({ where: { id }, data: { error: null } });
  } catch (e) {
    const message = (e instanceof Error ? e.message : "processing failed").slice(0, 500);
    await db.providerWebhookEvent.update({ where: { id }, data: { error: message } });
    throw new HttpError(502, "replay_failed", message);
  }
  await audit({ actorId: actor.userId, action: "marketing.webhook.replay", resource: "provider_webhook_event", resourceId: id, meta: { provider: row.provider, eventId: row.eventId, outcome }, requestId: ctx.requestId, ip: ctx.ip });
  return { outcome };
}

/** Job body: retries events that failed within the last day, oldest first. */
export async function retryFailedWebhookEvents(now = new Date(), limit = 50) {
  const rows = await db.providerWebhookEvent.findMany({
    where: { processedAt: null, error: { not: null }, receivedAt: { gte: new Date(now.getTime() - 86_400_000) } },
    orderBy: { receivedAt: "asc" },
    take: limit,
    select: { id: true },
  });
  let processed = 0;
  for (const r of rows) if ((await runSafely(r.id)) === "processed") processed++;
  return { attempted: rows.length, processed };
}
