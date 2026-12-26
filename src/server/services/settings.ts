import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { z } from "zod";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { authorize, type Actor } from "@/server/permissions";
import { HttpError } from "@/server/security/api";
import type { RequestCtx } from "@/server/services/partners";

/**
 * Application settings (AppSetting). Staff access requires settings:manage; every change is audited with before/after values.
 * Readers used by other services (getSettingValue) need no actor.
 */

export const SETTING_SCHEMAS = {
  "lead.lockDays": z.number().int().min(1).max(730),
  "partner.kycRequired": z.boolean(),
  "lead.slaHours": z.number().int().min(1).max(720),
} as const;

export type SettingKey = keyof typeof SETTING_SCHEMAS;
export type SettingValues = { [K in SettingKey]: z.infer<(typeof SETTING_SCHEMAS)[K]> };

export const SETTING_DEFAULTS: SettingValues = { "lead.lockDays": 90, "partner.kycRequired": true, "lead.slaHours": 24 };

export const SETTING_META: Record<SettingKey, { label: string; help: string }> = {
  "lead.lockDays": { label: "Lead ownership window (days)", help: "How long a partner owns a lead they registered. Applies to new leads and new transfers." },
  "partner.kycRequired": { label: "Require verified KYC before partner approval", help: "When off, partners can be approved without a verified identity document." },
  "lead.slaHours": { label: "First-contact SLA (hours)", help: "A lead still in New with no contact after this many hours triggers a breach notification." },
};

function parseStored<K extends SettingKey>(key: K, raw: unknown): SettingValues[K] {
  const r = SETTING_SCHEMAS[key].safeParse(raw);
  return (r.success ? r.data : SETTING_DEFAULTS[key]) as SettingValues[K];
}

export async function getSettingValue<K extends SettingKey>(key: K): Promise<SettingValues[K]> {
  const row = await db.appSetting.findUnique({ where: { key } });
  return row ? parseStored(key, row.value) : SETTING_DEFAULTS[key];
}

export async function getSettings(actor: Actor | null) {
  authorize(actor, "settings:manage");
  const rows = await db.appSetting.findMany({ where: { key: { in: Object.keys(SETTING_SCHEMAS) } } });
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const values = {} as SettingValues;
  const updatedAt = {} as Record<SettingKey, Date | null>;
  for (const key of Object.keys(SETTING_SCHEMAS) as SettingKey[]) {
    const row = byKey.get(key);
    (values as Record<string, unknown>)[key] = row ? parseStored(key, row.value) : SETTING_DEFAULTS[key];
    updatedAt[key] = row?.updatedAt ?? null;
  }
  return { values, updatedAt };
}

const updateSchema = z
  .object({
    "lead.lockDays": SETTING_SCHEMAS["lead.lockDays"],
    "partner.kycRequired": SETTING_SCHEMAS["partner.kycRequired"],
    "lead.slaHours": SETTING_SCHEMAS["lead.slaHours"],
    confirmKycDisable: z.boolean().optional(),
  })
  .partial()
  .strict();

export async function updateSettings(actor: Actor | null, raw: unknown, ctx: RequestCtx = {}) {
  authorize(actor, "settings:manage");
  const { confirmKycDisable, ...input } = updateSchema.parse(raw);
  const keys = Object.keys(input) as SettingKey[];
  if (keys.length === 0) throw new HttpError(422, "validation_error", "Invalid input", { _: "Nothing to update" });
  if (input["partner.kycRequired"] === false && confirmKycDisable !== true && (await getSettingValue("partner.kycRequired")) === true) {
    throw new HttpError(422, "validation_error", "Invalid input", {
      "partner.kycRequired": "Confirm that partners may be approved without a verified identity document",
    });
  }

  return db.$transaction(async (tx) => {
    const changed: Record<string, { from: unknown; to: unknown }> = {};
    for (const key of keys) {
      const row = await tx.appSetting.findUnique({ where: { key } });
      const from = row ? parseStored(key, row.value) : SETTING_DEFAULTS[key];
      const to = input[key] as Prisma.InputJsonValue;
      if (from === to && row) continue;
      await tx.appSetting.upsert({ where: { key }, create: { key, value: to }, update: { value: to } });
      changed[key] = { from, to };
    }
    if (Object.keys(changed).length > 0) {
      await audit({ actorId: actor.userId, action: "settings.update", resource: "app_setting", resourceId: Object.keys(changed).join(","), meta: changed as Prisma.InputJsonValue, requestId: ctx.requestId, ip: ctx.ip }, tx);
    }
    return { changed: Object.keys(changed) };
  });
}
