import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { HttpError } from "@/server/security/api";
import { rateLimit } from "@/server/security/rate-limit";
import { contactKeyOf, contactKeysOf, normalizeEmail, normalizePhone } from "@/features/public/contact-key";
import type { Attribution, EnquiryInput, SiteVisitInput } from "@/features/public/enquiry-schema";
import { PRIVACY_NOTICE_VERSION } from "@/features/public/privacy";
import { projectDraftSchema } from "@/features/projects/schema";

const CONFIRMATION_TTL_MS = 72 * 3600_000;
const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

export type SubmitContext = { ip: string; requestId?: string };
export type SubmitResult = { reference: string; expiresAt: string };

type ConfirmationPayload = { firstName: string; kind: "enquiry" | "site_visit"; projectName: string | null; expiresAt: string };

async function throttle(contactKey: string, ctx: SubmitContext, kind: string) {
  await rateLimit(`pub:${kind}:ip:${ctx.ip}`, 20, 3600);
  await rateLimit(`pub:${kind}:contact:${sha256(contactKey).slice(0, 32)}`, 5, 3600);
}

/** Returned for honeypot hits so bots cannot tell they were filtered. Nothing is stored. */
export function decoyResult(): SubmitResult {
  return { reference: randomBytes(24).toString("base64url"), expiresAt: new Date(Date.now() + CONFIRMATION_TTL_MS).toISOString() };
}

async function resolveProject(slug: string | undefined) {
  if (!slug) return null;
  const p = await db.project.findFirst({
    where: { slug, status: "PUBLISHED", deletedAt: null, publishedVersionId: { not: null } },
    select: { id: true, publishedVersion: { select: { snapshot: true } } },
  });
  if (!p) throw new HttpError(422, "validation_error", "Invalid input", { projectSlug: "This project is not available" });
  const parsed = projectDraftSchema.safeParse(p.publishedVersion?.snapshot);
  return { id: p.id, name: parsed.success ? parsed.data.name : slug };
}

async function resolveReferral(ref: string | undefined) {
  if (!ref) return null;
  const link = await db.referralLink.findFirst({ where: { token: ref, revokedAt: null }, select: { id: true, partnerId: true } });
  return link;
}

function cleanAttribution(a: Attribution) {
  return Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined && v !== ""));
}

type Tx = Prisma.TransactionClient;

type CaptureInput = {
  name: string;
  phone?: string;
  email?: string;
  message?: string;
  preferredBedrooms?: number;
  budgetMaxPaise?: number;
  attribution: Attribution;
};

/** Creates a lead, or attaches the enquiry to an existing open lead for the same contact. Runs inside the caller's transaction. */
async function captureLead(
  tx: Tx,
  input: CaptureInput,
  project: { id: string; name: string } | null,
  referral: { id: string; partnerId: string } | null,
  ctx: SubmitContext,
  activity: { kind: string; body: string },
) {
  const contactKey = contactKeyOf(input)!;
  const phone = normalizePhone(input.phone);
  const email = normalizeEmail(input.email);

  // Serialises concurrent submissions for the same person so dedupe cannot race.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`lead:${contactKey}`}))`;

  const existing = await tx.lead.findFirst({
    where: { contactKey: { in: contactKeysOf(input) }, deletedAt: null, status: { notIn: ["LOST", "BOOKED"] } },
    orderBy: { createdAt: "asc" },
    select: { id: true, email: true, phone: true },
  });

  const attribution = cleanAttribution(input.attribution);
  const preferences = {
    ...(input.preferredBedrooms !== undefined ? { bedrooms: input.preferredBedrooms } : {}),
    ...(input.budgetMaxPaise !== undefined ? { budgetMaxPaise: input.budgetMaxPaise } : {}),
  };

  let leadId: string;
  let created = false;
  if (existing) {
    leadId = existing.id;
    await tx.lead.update({
      where: { id: leadId },
      data: { ...(!existing.email && email ? { email } : {}), ...(!existing.phone && phone ? { phone } : {}) },
    });
  } else {
    const lead = await tx.lead.create({
      data: {
        name: input.name,
        email,
        phone,
        contactKey,
        source: referral ? "REFERRAL_LINK" : "WEBSITE",
        preferences: Object.keys(preferences).length ? (preferences as Prisma.InputJsonValue) : undefined,
        attribution: { ...attribution, ...(referral ? { referralLinkId: referral.id, referralPartnerId: referral.partnerId } : {}) } as Prisma.InputJsonValue,
      },
      select: { id: true },
    });
    leadId = lead.id;
    created = true;
    await tx.marketingAttribution.create({
      data: {
        leadId,
        utmSource: attribution.utm_source as string | undefined,
        utmMedium: attribution.utm_medium as string | undefined,
        utmCampaign: attribution.utm_campaign as string | undefined,
        clickId: (attribution.gclid ?? attribution.fbclid) as string | undefined,
        referrer: attribution.referrer as string | undefined,
      },
    });
    await tx.leadStatusHistory.create({ data: { leadId, fromStatus: null, toStatus: "NEW", reason: "Website submission" } });
  }

  await tx.consentRecord.create({
    data: { leadId, subjectKey: contactKey, type: "CONTACT", granted: true, textVersion: PRIVACY_NOTICE_VERSION, source: "website", ipAddress: ctx.ip === "unknown" ? null : ctx.ip },
  });

  if (project) {
    await tx.leadProjectInterest.upsert({
      where: { leadId_projectId: { leadId, projectId: project.id } },
      create: { leadId, projectId: project.id },
      update: {},
    });
  }

  await tx.leadActivity.create({
    data: { leadId, kind: activity.kind, body: [activity.body, project ? `Project: ${project.name}` : null, input.message ? `Message: ${input.message}` : null].filter(Boolean).join("\n") },
  });

  await tx.outboxEvent.create({
    data: {
      type: created ? "LeadCreated" : "LeadInterestAdded",
      resourceId: leadId,
      correlationId: ctx.requestId,
      payload: { leadId, projectId: project?.id ?? null, source: referral ? "REFERRAL_LINK" : "WEBSITE" },
    },
  });

  return { leadId, created };
}

async function issueConfirmation(tx: Tx, payload: Omit<ConfirmationPayload, "expiresAt">): Promise<SubmitResult> {
  const token = randomBytes(24).toString("base64url");
  const expiresAt = new Date(Date.now() + CONFIRMATION_TTL_MS).toISOString();
  await tx.idempotencyKey.create({ data: { key: `confirm:${sha256(token)}`, response: { ...payload, expiresAt } } });
  return { reference: token, expiresAt };
}

export async function submitEnquiry(input: EnquiryInput, ctx: SubmitContext): Promise<SubmitResult> {
  if (input.website) return decoyResult();
  await throttle(contactKeyOf(input)!, ctx, "enquiry");
  const project = await resolveProject(input.projectSlug);
  const referral = await resolveReferral(input.attribution.ref);
  return db.$transaction(async (tx) => {
    await captureLead(tx, input, project, referral, ctx, { kind: "website_enquiry", body: "Enquiry submitted on the website" });
    return issueConfirmation(tx, { firstName: input.name.split(/\s+/)[0]!, kind: "enquiry", projectName: project?.name ?? null });
  });
}

const SLOT_LABELS = { MORNING: "morning (9am–12pm)", AFTERNOON: "afternoon (12pm–4pm)", EVENING: "evening (4pm–7pm)" } as const;

export async function submitSiteVisitRequest(input: SiteVisitInput, ctx: SubmitContext): Promise<SubmitResult> {
  if (input.website) return decoyResult();
  await throttle(contactKeyOf(input)!, ctx, "visit");
  const project = (await resolveProject(input.projectSlug))!;
  const referral = await resolveReferral(input.attribution.ref);
  return db.$transaction(async (tx) => {
    const { leadId } = await captureLead(tx, input, project, referral, ctx, {
      kind: "site_visit_requested",
      body: `Site visit requested for ${input.preferredDate}, ${SLOT_LABELS[input.preferredSlot]}`,
    });
    const visit = await tx.siteVisit.create({ data: { leadId, projectId: project.id, status: "REQUESTED" }, select: { id: true } });
    await tx.visitEvent.create({ data: { visitId: visit.id, kind: "requested", note: `Preferred ${input.preferredDate}, ${SLOT_LABELS[input.preferredSlot]}` } });
    await tx.outboxEvent.create({
      data: { type: "SiteVisitRequested", resourceId: visit.id, correlationId: ctx.requestId, payload: { visitId: visit.id, leadId, projectId: project.id } },
    });
    return issueConfirmation(tx, { firstName: input.name.split(/\s+/)[0]!, kind: "site_visit", projectName: project.name });
  });
}

/** Resolves a confirmation reference to the minimum needed to render a thank-you message. */
export async function getConfirmation(token: string): Promise<{ firstName: string; kind: string; projectName: string | null; expiresAt: string } | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const row = await db.idempotencyKey.findUnique({ where: { key: `confirm:${sha256(token)}` } });
  const payload = row?.response as ConfirmationPayload | null | undefined;
  if (!payload || Date.parse(payload.expiresAt) < Date.now()) return null;
  return payload;
}
