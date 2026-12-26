import "server-only";
import { Prisma } from "@/generated/prisma/client";
import type { UnitStatus } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { authorize, type Actor } from "@/server/permissions";
import { HttpError, conflict, notFound } from "@/server/security/api";
import { CSV_HEADERS, importRowSchema, parseCsv, rupeesToPaiseString, toCsv, type ImportRow } from "@/features/inventory/csv";
import { floorSchema, statusChangeSchema, towerSchema, unitCreateSchema, unitUpdateSchema } from "@/features/inventory/schema";
import type { Ctx } from "./projects";

type Tx = Prisma.TransactionClient;

async function writableProject(tx: Tx | typeof db, projectId: string) {
  const p = await tx.project.findUnique({ where: { id: projectId }, select: { id: true, status: true, deletedAt: true } });
  if (!p || p.deletedAt) throw notFound("Project");
  if (p.status === "ARCHIVED") throw conflict("Archived projects have read-only inventory");
  return p;
}

function bad(field: string, message: string): never {
  throw new HttpError(422, "validation_error", message, { [field]: message });
}

export async function inventoryProjects(actor: Actor | null) {
  authorize(actor, "inventory:read");
  const projects = await db.project.findMany({
    where: { deletedAt: null, status: { not: "ARCHIVED" } },
    orderBy: { updatedAt: "desc" },
    take: 200,
    select: { id: true, draft: true, builder: { select: { name: true } }, _count: { select: { units: true } } },
  });
  const grouped = await db.unit.groupBy({ by: ["projectId", "status"], where: { projectId: { in: projects.map((p) => p.id) } }, _count: { _all: true } });
  return projects.map((p) => {
    const counts: Record<string, number> = { AVAILABLE: 0, HOLD: 0, BOOKED: 0, UNAVAILABLE: 0 };
    for (const g of grouped) if (g.projectId === p.id) counts[g.status] = g._count._all;
    return { id: p.id, name: (p.draft as { name?: string } | null)?.name ?? "Untitled", builder: p.builder.name, units: p._count.units, counts };
  });
}

export type InventoryQuery = { status?: UnitStatus; towerId?: string; q?: string; page?: number; pageSize?: number };

export async function listInventory(actor: Actor | null, projectId: string, query: InventoryQuery = {}) {
  authorize(actor, "inventory:read");
  const project = await db.project.findUnique({ where: { id: projectId }, select: { id: true, draft: true, status: true, deletedAt: true } });
  if (!project || project.deletedAt) throw notFound("Project");
  const pageSize = Math.min(Math.max(query.pageSize ?? 25, 1), 100);
  const page = Math.max(query.page ?? 1, 1);
  const where: Prisma.UnitWhereInput = {
    projectId,
    ...(query.status ? { status: query.status } : {}),
    ...(query.towerId ? { towerId: query.towerId } : {}),
    ...(query.q?.trim() ? { code: { contains: query.q.trim(), mode: "insensitive" } } : {}),
  };
  const [total, units, towers, configurations, grouped] = await Promise.all([
    db.unit.count({ where }),
    db.unit.findMany({
      where,
      orderBy: [{ code: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { tower: { select: { name: true } }, floor: { select: { number: true } }, configuration: { select: { label: true } } },
    }),
    db.tower.findMany({ where: { projectId }, orderBy: { name: "asc" }, include: { floors: { orderBy: { number: "asc" } }, _count: { select: { units: true } } } }),
    db.propertyConfiguration.findMany({ where: { projectId }, orderBy: { label: "asc" }, select: { id: true, label: true, type: true } }),
    db.unit.groupBy({ by: ["status"], where: { projectId }, _count: { _all: true } }),
  ]);
  const counts: Record<string, number> = { AVAILABLE: 0, HOLD: 0, BOOKED: 0, UNAVAILABLE: 0 };
  for (const g of grouped) counts[g.status] = g._count._all;
  return {
    project: { id: project.id, name: (project.draft as { name?: string }).name ?? "Untitled", archived: project.status === "ARCHIVED" },
    units: units.map((u) => ({
      id: u.id,
      code: u.code,
      status: u.status,
      version: u.version,
      pricePaise: u.pricePaise === null ? null : Number(u.pricePaise),
      towerId: u.towerId,
      floorId: u.floorId,
      configurationId: u.configurationId,
      tower: u.tower?.name ?? null,
      floor: u.floor?.number ?? null,
      configuration: u.configuration?.label ?? null,
      statusUpdatedAt: u.statusUpdatedAt.toISOString(),
    })),
    towers: towers.map((t) => ({ id: t.id, name: t.name, floorsCount: t.floorsCount, unitCount: t._count.units, floors: t.floors.map((f) => ({ id: f.id, number: f.number })) })),
    configurations,
    counts,
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function createTower(actor: Actor | null, raw: unknown, ctx: Ctx = {}) {
  authorize(actor, "inventory:write");
  const input = towerSchema.parse(raw);
  await writableProject(db, input.projectId);
  try {
    const t = await db.tower.create({ data: input });
    await audit({ actorId: actor.userId, action: "inventory.tower.create", resource: "project", resourceId: input.projectId, requestId: ctx.requestId, ip: ctx.ip });
    return t;
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") bad("name", "A tower with this name already exists");
    throw e;
  }
}

export async function deleteTower(actor: Actor | null, towerId: string, ctx: Ctx = {}) {
  authorize(actor, "inventory:write");
  const t = await db.tower.findUnique({ where: { id: towerId }, select: { id: true, projectId: true, _count: { select: { units: true } } } });
  if (!t) throw notFound("Tower");
  await writableProject(db, t.projectId);
  if (t._count.units > 0) throw conflict("Remove or move this tower's units first");
  await db.tower.delete({ where: { id: towerId } });
  await audit({ actorId: actor.userId, action: "inventory.tower.delete", resource: "project", resourceId: t.projectId, requestId: ctx.requestId, ip: ctx.ip });
}

export async function createFloor(actor: Actor | null, raw: unknown, ctx: Ctx = {}) {
  authorize(actor, "inventory:write");
  const input = floorSchema.parse(raw);
  const tower = await db.tower.findUnique({ where: { id: input.towerId }, select: { projectId: true } });
  if (!tower) throw notFound("Tower");
  await writableProject(db, tower.projectId);
  try {
    const f = await db.floor.create({ data: input });
    await audit({ actorId: actor.userId, action: "inventory.floor.create", resource: "project", resourceId: tower.projectId, requestId: ctx.requestId, ip: ctx.ip });
    return f;
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") bad("number", "This floor already exists in the tower");
    throw e;
  }
}

export async function deleteFloor(actor: Actor | null, floorId: string, ctx: Ctx = {}) {
  authorize(actor, "inventory:write");
  const f = await db.floor.findUnique({ where: { id: floorId }, select: { tower: { select: { projectId: true } }, _count: { select: { units: true } } } });
  if (!f) throw notFound("Floor");
  await writableProject(db, f.tower.projectId);
  if (f._count.units > 0) throw conflict("Remove or move this floor's units first");
  await db.floor.delete({ where: { id: floorId } });
  await audit({ actorId: actor.userId, action: "inventory.floor.delete", resource: "project", resourceId: f.tower.projectId, requestId: ctx.requestId, ip: ctx.ip });
}

async function assertPlacement(tx: Tx, projectId: string, p: { towerId: string | null; floorId: string | null; configurationId: string | null }) {
  if (p.towerId) {
    const t = await tx.tower.findFirst({ where: { id: p.towerId, projectId }, select: { id: true } });
    if (!t) bad("towerId", "Tower does not belong to this project");
  }
  if (p.floorId) {
    if (!p.towerId) bad("floorId", "Select a tower for this floor");
    const f = await tx.floor.findFirst({ where: { id: p.floorId, towerId: p.towerId }, select: { id: true } });
    if (!f) bad("floorId", "Floor does not belong to the selected tower");
  }
  if (p.configurationId) {
    const c = await tx.propertyConfiguration.findFirst({ where: { id: p.configurationId, projectId }, select: { id: true } });
    if (!c) bad("configurationId", "Configuration does not belong to this project");
  }
}

export async function createUnit(actor: Actor | null, raw: unknown, ctx: Ctx = {}) {
  authorize(actor, "inventory:write");
  const input = unitCreateSchema.parse(raw);
  try {
    return await db.$transaction(async (tx) => {
      await writableProject(tx, input.projectId);
      await assertPlacement(tx, input.projectId, input);
      const unit = await tx.unit.create({
        data: {
          projectId: input.projectId,
          code: input.code,
          towerId: input.towerId,
          floorId: input.floorId,
          configurationId: input.configurationId,
          pricePaise: input.pricePaise === null ? null : BigInt(input.pricePaise),
          statusSource: "admin",
        },
      });
      await tx.inventoryEvent.create({ data: { unitId: unit.id, fromStatus: null, toStatus: "AVAILABLE", actorId: actor.userId, source: "admin", reason: "Created" } });
      if (input.pricePaise !== null) await tx.priceHistory.create({ data: { unitId: unit.id, pricePaise: BigInt(input.pricePaise), actorId: actor.userId } });
      await audit({ actorId: actor.userId, action: "inventory.unit.create", resource: "unit", resourceId: unit.id, requestId: ctx.requestId, ip: ctx.ip }, tx);
      return { id: unit.id, version: unit.version };
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") bad("code", "A unit with this code already exists");
    throw e;
  }
}

export async function updateUnit(actor: Actor | null, unitId: string, raw: unknown, ctx: Ctx = {}) {
  authorize(actor, "inventory:write");
  const input = unitUpdateSchema.parse(raw);
  return db.$transaction(async (tx) => {
    const unit = await tx.unit.findUnique({ where: { id: unitId } });
    if (!unit) throw notFound("Unit");
    await writableProject(tx, unit.projectId);
    await assertPlacement(tx, unit.projectId, input);
    const price = input.pricePaise === null ? null : BigInt(input.pricePaise);
    const { count } = await tx.unit.updateMany({
      where: { id: unitId, version: input.expectedVersion },
      data: { towerId: input.towerId, floorId: input.floorId, configurationId: input.configurationId, pricePaise: price, version: { increment: 1 } },
    });
    if (count === 0) throw conflict("This unit was changed by someone else. Reload and try again.");
    if (price !== null && price !== unit.pricePaise) await tx.priceHistory.create({ data: { unitId, pricePaise: price, actorId: actor.userId } });
    await audit({ actorId: actor.userId, action: "inventory.unit.update", resource: "unit", resourceId: unitId, requestId: ctx.requestId, ip: ctx.ip }, tx);
    return { version: input.expectedVersion + 1 };
  });
}

export async function changeUnitStatus(actor: Actor | null, unitId: string, raw: unknown, ctx: Ctx = {}) {
  authorize(actor, "inventory:write");
  const input = statusChangeSchema.parse(raw);
  return db.$transaction(async (tx) => {
    const unit = await tx.unit.findUnique({ where: { id: unitId } });
    if (!unit) throw notFound("Unit");
    await writableProject(tx, unit.projectId);
    if (unit.version !== input.expectedVersion) throw conflict("This unit was changed by someone else. Reload and try again.");
    if (unit.status === input.status) bad("status", `Unit is already ${input.status.toLowerCase()}`);
    if (unit.status === "BOOKED" && !input.reason) bad("reason", "A reason is required to release a booked unit");
    const { count } = await tx.unit.updateMany({
      where: { id: unitId, version: input.expectedVersion },
      data: { status: input.status, statusUpdatedAt: new Date(), statusSource: "admin", version: { increment: 1 } },
    });
    if (count === 0) throw conflict("This unit was changed by someone else. Reload and try again.");
    await tx.inventoryEvent.create({
      data: { unitId, fromStatus: unit.status, toStatus: input.status, actorId: actor.userId, reason: input.reason, source: "admin" },
    });
    await audit({ actorId: actor.userId, action: "inventory.unit.status", resource: "unit", resourceId: unitId, meta: { from: unit.status, to: input.status }, requestId: ctx.requestId, ip: ctx.ip }, tx);
    return { version: input.expectedVersion + 1, status: input.status };
  });
}

export type ImportRowReport = { row: number; code: string; action: "create" | "update" | "unchanged" | "error"; errors: string[] };
export type ImportReport = {
  dryRun: boolean;
  applied: boolean;
  fatal?: string;
  summary: { create: number; update: number; unchanged: number; error: number; newTowers: number; newFloors: number };
  rows: ImportRowReport[];
};

const REPORT_ROW_CAP = 300;

export async function importUnits(actor: Actor | null, projectId: string, csv: string, dryRun: boolean, ctx: Ctx = {}): Promise<ImportReport> {
  authorize(actor, "inventory:write");
  const summary = { create: 0, update: 0, unchanged: 0, error: 0, newTowers: 0, newFloors: 0 };
  const parsed = parseCsv(csv);
  if (parsed.error) return { dryRun, applied: false, fatal: parsed.error, summary, rows: [] };
  await writableProject(db, projectId);

  const [units, towers, configs] = await Promise.all([
    db.unit.findMany({ where: { projectId }, include: { tower: { select: { name: true } }, floor: { select: { number: true } } } }),
    db.tower.findMany({ where: { projectId }, include: { floors: true } }),
    db.propertyConfiguration.findMany({ where: { projectId }, select: { id: true, label: true } }),
  ]);
  const unitByCode = new Map(units.map((u) => [u.code.toLowerCase(), u]));
  const towerByName = new Map(towers.map((t) => [t.name.toLowerCase(), t]));
  const configByLabel = new Map(configs.map((c) => [c.label.toLowerCase(), c]));

  type Plan = { row: ImportRow; line: number; existing: (typeof units)[number] | undefined };
  const plans: Plan[] = [];
  const reports: ImportRowReport[] = [];
  const seen = new Set<string>();
  const newTowerNames = new Set<string>();
  const newFloorKeys = new Set<string>();

  parsed.rows.forEach((raw, i) => {
    const line = i + 2;
    const res = importRowSchema.safeParse(raw);
    const errors: string[] = res.success ? [] : res.error.issues.map((x) => `${x.path.join(".")}: ${x.message}`);
    const code = (raw.code ?? "").trim();
    if (res.success) {
      const r = res.data;
      const key = r.code.toLowerCase();
      if (seen.has(key)) errors.push("code: duplicate of an earlier row");
      seen.add(key);
      if (r.floor !== "" && r.tower === "") errors.push("floor: a tower is required when a floor is given");
      if (r.configuration !== "" && !configByLabel.has(r.configuration.toLowerCase())) errors.push(`configuration: "${r.configuration}" is not defined for this project`);
      if (errors.length === 0) {
        const existing = unitByCode.get(key);
        const tower = r.tower ? towerByName.get(r.tower.toLowerCase()) : undefined;
        if (r.tower && !tower) newTowerNames.add(r.tower.toLowerCase());
        if (r.floor !== "" && (!tower || !tower.floors.some((f) => f.number === Number(r.floor)))) newFloorKeys.add(`${r.tower.toLowerCase()}#${Number(r.floor)}`);
        plans.push({ row: r, line, existing });
      }
    }
    reports.push({ row: line, code, action: errors.length ? "error" : "unchanged", errors });
  });

  const changed = (p: Plan) => {
    const { row, existing } = p;
    if (!existing) return true;
    if (row.status !== "" && row.status !== existing.status) return true;
    if (row.price_rupees !== "" && rupeesToPaiseString(row.price_rupees) !== existing.pricePaise) return true;
    if (row.tower !== "" && row.tower.toLowerCase() !== (existing.tower?.name ?? "").toLowerCase()) return true;
    if (row.floor !== "" && Number(row.floor) !== existing.floor?.number) return true;
    if (row.configuration !== "" && configByLabel.get(row.configuration.toLowerCase())?.id !== existing.configurationId) return true;
    return false;
  };
  for (const p of plans) {
    const rep = reports.find((r) => r.row === p.line)!;
    rep.action = !p.existing ? "create" : changed(p) ? "update" : "unchanged";
  }
  for (const r of reports) summary[r.action]++;
  summary.newTowers = newTowerNames.size;
  summary.newFloors = newFloorKeys.size;

  const trimmed = [...reports.filter((r) => r.action === "error"), ...reports.filter((r) => r.action !== "error")].slice(0, REPORT_ROW_CAP);
  if (summary.error > 0 || dryRun) return { dryRun, applied: false, summary, rows: trimmed.sort((a, b) => a.row - b.row) };

  await db.$transaction(
    async (tx) => {
      const towerIds = new Map<string, string>(towers.map((t) => [t.name.toLowerCase(), t.id]));
      const floorIds = new Map<string, string>(towers.flatMap((t) => t.floors.map((f): [string, string] => [`${t.name.toLowerCase()}#${f.number}`, f.id])));
      for (const { row, existing } of plans.filter(changed)) {
        let towerId = existing?.towerId ?? null;
        let floorId = existing?.floorId ?? null;
        if (row.tower !== "") {
          const tk = row.tower.toLowerCase();
          if (!towerIds.has(tk)) towerIds.set(tk, (await tx.tower.create({ data: { projectId, name: row.tower } })).id);
          towerId = towerIds.get(tk)!;
          if (row.floor !== "") {
            const fk = `${tk}#${Number(row.floor)}`;
            if (!floorIds.has(fk)) floorIds.set(fk, (await tx.floor.create({ data: { towerId, number: Number(row.floor) } })).id);
            floorId = floorIds.get(fk)!;
          } else if (existing && existing.towerId !== towerId) floorId = null;
        }
        const configurationId = row.configuration !== "" ? configByLabel.get(row.configuration.toLowerCase())!.id : (existing?.configurationId ?? null);
        const price = row.price_rupees !== "" ? rupeesToPaiseString(row.price_rupees) : (existing?.pricePaise ?? null);
        const status = (row.status || existing?.status || "AVAILABLE") as UnitStatus;

        if (!existing) {
          const u = await tx.unit.create({ data: { projectId, code: row.code, towerId, floorId, configurationId, pricePaise: price, status, statusSource: "import" } });
          await tx.inventoryEvent.create({ data: { unitId: u.id, fromStatus: null, toStatus: status, actorId: actor.userId, source: "import", reason: "CSV import" } });
          if (price !== null) await tx.priceHistory.create({ data: { unitId: u.id, pricePaise: price, actorId: actor.userId } });
          continue;
        }
        const statusChanged = status !== existing.status;
        const { count } = await tx.unit.updateMany({
          where: { id: existing.id, version: existing.version },
          data: { towerId, floorId, configurationId, pricePaise: price, version: { increment: 1 }, ...(statusChanged ? { status, statusUpdatedAt: new Date(), statusSource: "import" } : {}) },
        });
        if (count === 0) throw conflict(`Unit ${existing.code} changed while importing. Re-run the import.`);
        if (statusChanged) await tx.inventoryEvent.create({ data: { unitId: existing.id, fromStatus: existing.status, toStatus: status, actorId: actor.userId, source: "import", reason: "CSV import" } });
        if (price !== null && price !== existing.pricePaise) await tx.priceHistory.create({ data: { unitId: existing.id, pricePaise: price, actorId: actor.userId } });
      }
      await audit({ actorId: actor.userId, action: "inventory.import", resource: "project", resourceId: projectId, meta: { ...summary }, requestId: ctx.requestId, ip: ctx.ip }, tx);
    },
    { timeout: 60_000 },
  );
  return { dryRun: false, applied: true, summary, rows: trimmed.sort((a, b) => a.row - b.row) };
}

export async function exportUnitsCsv(actor: Actor | null, projectId: string, ctx: Ctx = {}) {
  authorize(actor, "inventory:read");
  const project = await db.project.findUnique({ where: { id: projectId }, select: { id: true, deletedAt: true } });
  if (!project || project.deletedAt) throw notFound("Project");
  const units = await db.unit.findMany({
    where: { projectId },
    orderBy: { code: "asc" },
    take: 20_000,
    include: { tower: { select: { name: true } }, floor: { select: { number: true } }, configuration: { select: { label: true } } },
  });
  await audit({ actorId: actor.userId, action: "inventory.export", resource: "project", resourceId: projectId, meta: { rows: units.length }, requestId: ctx.requestId, ip: ctx.ip });
  return toCsv(
    CSV_HEADERS,
    units.map((u) => [u.code, u.tower?.name ?? "", u.floor?.number ?? "", u.configuration?.label ?? "", u.pricePaise === null ? "" : (Number(u.pricePaise) / 100).toFixed(2), u.status]),
  );
}

export async function inventoryTotals(actor: Actor | null) {
  authorize(actor, "inventory:read");
  const rows = await db.unit.groupBy({ by: ["status"], where: { project: { deletedAt: null, status: { not: "ARCHIVED" } } }, _count: { _all: true } });
  const counts: Record<string, number> = { AVAILABLE: 0, HOLD: 0, BOOKED: 0, UNAVAILABLE: 0 };
  for (const r of rows) counts[r.status] = r._count._all;
  return { counts, total: Object.values(counts).reduce((a, b) => a + b, 0) };
}
