import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PREFIX, loadDb } from "./helpers/partner-fixtures";

vi.mock("@/server/services/jobs", () => ({ runTick: async () => ({ enqueued: 0, claimed: 0, succeeded: 0, failed: 0, dead: 0, durationMs: 1 }) }));

type Db = Awaited<ReturnType<typeof loadDb>>;
let db: Db;
let drainer: typeof import("@/server/jobs/drainer");
let registry: typeof import("@/server/jobs/registry");
const T = (n: string) => `${PREFIX}.${n}`;
const SECRET = "s".repeat(40);

const make = (type: string, extra: Record<string, unknown> = {}) => db.outboxEvent.create({ data: { type, payload: {}, ...extra } });

beforeAll(async () => {
  db = await loadDb();
  drainer = await import("@/server/jobs/drainer");
  registry = await import("@/server/jobs/registry");
});

afterAll(async () => {
  await db.outboxEvent.deleteMany({ where: { type: { startsWith: PREFIX } } });
  await db.$disconnect();
});

describe("job drainer", () => {
  it("runs a due event once and marks it succeeded; a second drain does not rerun it", async () => {
    const calls: string[] = [];
    registry.registerJobHandler(T("ok"), async (e) => void calls.push(e.id));
    const ev = await make(T("ok"));
    await drainer.drain({ types: [T("ok")] });
    await drainer.drain({ types: [T("ok")], now: new Date(Date.now() + 3_600_000) });
    expect(calls).toEqual([ev.id]);
    const row = await db.outboxEvent.findUniqueOrThrow({ where: { id: ev.id } });
    expect(row).toMatchObject({ status: "SUCCEEDED", attempts: 1, lockedAt: null, lastError: null });
  });

  it("does not run events scheduled for the future", async () => {
    const calls: string[] = [];
    registry.registerJobHandler(T("ok"), async (e) => void calls.push(e.id));
    const ev = await make(T("ok"), { nextRunAt: new Date(Date.now() + 600_000) });
    await drainer.drain({ types: [T("ok")] });
    expect(calls).not.toContain(ev.id);
    expect((await db.outboxEvent.findUniqueOrThrow({ where: { id: ev.id } })).status).toBe("PENDING");
  });

  it("retries with exponential backoff and recovers", async () => {
    let n = 0;
    registry.registerJobHandler(T("flaky"), async () => {
      if (++n < 3) throw new Error("boom");
    });
    const ev = await make(T("flaky"));
    const before = Date.now();
    await drainer.drain({ types: [T("flaky")] });
    let row = await db.outboxEvent.findUniqueOrThrow({ where: { id: ev.id } });
    expect(row.status).toBe("FAILED");
    expect(row.attempts).toBe(1);
    expect(row.lastError).toBe("boom");
    expect(row.nextRunAt.getTime() - before).toBeGreaterThanOrEqual(29_000);

    await drainer.drain({ types: [T("flaky")] });
    expect((await db.outboxEvent.findUniqueOrThrow({ where: { id: ev.id } })).attempts).toBe(1);

    await drainer.drain({ types: [T("flaky")], now: new Date(Date.now() + 120_000) });
    row = await db.outboxEvent.findUniqueOrThrow({ where: { id: ev.id } });
    expect(row.attempts).toBe(2);
    expect(row.nextRunAt.getTime() - Date.now()).toBeGreaterThan(55_000);

    await drainer.drain({ types: [T("flaky")], now: new Date(Date.now() + 3_600_000) });
    row = await db.outboxEvent.findUniqueOrThrow({ where: { id: ev.id } });
    expect(row).toMatchObject({ status: "SUCCEEDED", attempts: 3 });
  });

  it("moves an event to the dead-letter state after the maximum attempts", async () => {
    registry.registerJobHandler(T("always"), async () => {
      throw new Error("permanent");
    });
    const ev = await make(T("always"));
    for (let i = 0; i < drainer.MAX_ATTEMPTS + 2; i++) await drainer.drain({ types: [T("always")], now: new Date(Date.now() + 2 * 3_600_000 * (i + 1)) });
    const row = await db.outboxEvent.findUniqueOrThrow({ where: { id: ev.id } });
    expect(row).toMatchObject({ status: "DEAD", attempts: drainer.MAX_ATTEMPTS, lastError: "permanent" });
  });

  it("two concurrent drainers never process the same event", async () => {
    const seen = new Map<string, number>();
    registry.registerJobHandler(T("conc"), async (e) => {
      seen.set(e.id, (seen.get(e.id) ?? 0) + 1);
      await new Promise((r) => setTimeout(r, 15));
    });
    const created = await Promise.all(Array.from({ length: 40 }, () => make(T("conc"))));
    const [a, b] = await Promise.all([
      drainer.drain({ types: [T("conc")], batchSize: 5, concurrency: 3 }),
      drainer.drain({ types: [T("conc")], batchSize: 5, concurrency: 3 }),
    ]);
    expect(a.claimed + b.claimed).toBe(40);
    expect(seen.size).toBe(40);
    expect([...seen.values()].every((c) => c === 1)).toBe(true);
    expect(created.every((c) => seen.has(c.id))).toBe(true);
    expect(await db.outboxEvent.count({ where: { type: T("conc"), status: "SUCCEEDED" } })).toBe(40);
  });

  it("reclaims an event whose worker died, and buries one that exhausted its attempts", async () => {
    const calls: string[] = [];
    registry.registerJobHandler(T("stale"), async (e) => void calls.push(e.id));
    const old = new Date(Date.now() - 20 * 60_000);
    const recoverable = await make(T("stale"), { status: "RUNNING", lockedAt: old, attempts: 1 });
    const exhausted = await make(T("stale"), { status: "RUNNING", lockedAt: old, attempts: drainer.MAX_ATTEMPTS });
    await drainer.drain({ types: [T("stale")] });
    expect(calls).toEqual([recoverable.id]);
    expect((await db.outboxEvent.findUniqueOrThrow({ where: { id: recoverable.id } })).status).toBe("SUCCEEDED");
    expect((await db.outboxEvent.findUniqueOrThrow({ where: { id: exhausted.id } })).status).toBe("DEAD");
  });

  it("enqueues each scheduled job once per interval bucket", async () => {
    registry.registerScheduledJob({ type: T("sched"), everySeconds: 60 });
    const t0 = new Date(Math.floor(Date.now() / 60_000) * 60_000 + 1000);
    await Promise.all([drainer.enqueueScheduled(t0), drainer.enqueueScheduled(t0), drainer.enqueueScheduled(new Date(t0.getTime() + 5000))]);
    expect(await db.outboxEvent.count({ where: { type: T("sched") } })).toBe(1);
    await drainer.enqueueScheduled(new Date(t0.getTime() + 61_000));
    expect(await db.outboxEvent.count({ where: { type: T("sched") } })).toBe(2);
    registry.registerJobHandler(T("sched"), async () => {});
  });
});

describe("tick endpoint", () => {
  const call = async (headers: Record<string, string>, method: "GET" | "POST" = "POST") => {
    const mod = await import("@/app/api/internal/jobs/tick/route");
    return (method === "GET" ? mod.GET : mod.POST)(new Request("http://localhost/api/internal/jobs/tick", { method, headers }), { params: Promise.resolve({}) });
  };

  it("is unavailable when no secret is configured", async () => {
    vi.stubEnv("JOB_SECRET", "");
    vi.stubEnv("CRON_SECRET", "");
    expect((await call({ authorization: `Bearer ${SECRET}` })).status).toBe(503);
    vi.unstubAllEnvs();
  });

  it("rejects a missing or wrong secret", async () => {
    vi.stubEnv("JOB_SECRET", SECRET);
    vi.stubEnv("CRON_SECRET", "");
    expect((await call({})).status).toBe(401);
    expect((await call({ authorization: "Bearer wrong" })).status).toBe(401);
    expect((await call({ authorization: `Bearer ${SECRET}x` })).status).toBe(401);
    expect((await call({ authorization: SECRET })).status).toBe(401);
    vi.unstubAllEnvs();
  });

  it("runs with the right secret on POST and GET and returns counts", async () => {
    vi.stubEnv("JOB_SECRET", SECRET);
    vi.stubEnv("CRON_SECRET", "");
    for (const m of ["POST", "GET"] as const) {
      const res = await call({ authorization: `Bearer ${SECRET}` }, m);
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ ok: true, claimed: 0, succeeded: 0, dead: 0 });
    }
    vi.unstubAllEnvs();
  });
});
