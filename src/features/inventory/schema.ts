import { z } from "zod";
import { UNIT_STATUSES } from "./csv";

const paise = z.number().int().nonnegative().max(10_000_000_000_000);

export const towerSchema = z.object({
  projectId: z.string().min(1),
  name: z.string().trim().min(1, "Name is required").max(60),
  floorsCount: z.number().int().min(1).max(300).nullable().default(null),
});

export const floorSchema = z.object({
  towerId: z.string().min(1),
  number: z.number().int().min(-5).max(300),
});

export const unitCreateSchema = z.object({
  projectId: z.string().min(1),
  code: z
    .string()
    .trim()
    .min(1, "Unit code is required")
    .max(40)
    .regex(/^[A-Za-z0-9][A-Za-z0-9\-_/. ]*$/, "Unit code has invalid characters"),
  towerId: z.string().min(1).nullable().default(null),
  floorId: z.string().min(1).nullable().default(null),
  configurationId: z.string().min(1).nullable().default(null),
  pricePaise: paise.nullable().default(null),
});

export const unitUpdateSchema = z.object({
  expectedVersion: z.number().int().nonnegative(),
  towerId: z.string().min(1).nullable(),
  floorId: z.string().min(1).nullable(),
  configurationId: z.string().min(1).nullable(),
  pricePaise: paise.nullable(),
});

export const statusChangeSchema = z.object({
  status: z.enum(UNIT_STATUSES),
  expectedVersion: z.number().int().nonnegative(),
  reason: z.string().trim().max(300).nullable().default(null),
});

export const importSchema = z.object({
  projectId: z.string().min(1),
  csv: z.string().max(1_000_000),
  dryRun: z.boolean().default(true),
});
