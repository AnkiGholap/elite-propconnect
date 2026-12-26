import { describe, expect, it } from "vitest";
import { MAX_ATTEMPTS, backoffMs } from "@/server/jobs/backoff";
import { jobSecretConfigured, jobSecretValid } from "@/server/jobs/auth";
import { registerJobHandler, registerScheduledJob, getJobHandler } from "@/server/jobs/registry";
import { redactMeta } from "@/server/services/audit-redact";

describe("backoff", () => {
  it("doubles from 30 seconds and caps at one hour", () => {
    expect(backoffMs(1)).toBe(30_000);
    expect(backoffMs(2)).toBe(60_000);
    expect(backoffMs(3)).toBe(120_000);
    expect(backoffMs(20)).toBe(3_600_000);
    expect(MAX_ATTEMPTS).toBeGreaterThan(2);
  });
});

describe("job secret check", () => {
  const secret = "a".repeat(32);
  it("accepts only the exact bearer secret", () => {
    expect(jobSecretValid(`Bearer ${secret}`, [secret])).toBe(true);
    expect(jobSecretValid(`Bearer ${secret}x`, [secret])).toBe(false);
    expect(jobSecretValid(`bearer ${secret}`, [secret])).toBe(false);
    expect(jobSecretValid(secret, [secret])).toBe(false);
    expect(jobSecretValid(null, [secret])).toBe(false);
    expect(jobSecretValid("Bearer ", [secret])).toBe(false);
  });
  it("rejects everything when no (or a too short) secret is configured", () => {
    expect(jobSecretValid("Bearer ", [undefined, ""])).toBe(false);
    expect(jobSecretValid("Bearer short", ["short"])).toBe(false);
    expect(jobSecretConfigured([undefined, "short"])).toBe(false);
    expect(jobSecretConfigured([undefined, secret])).toBe(true);
  });
  it("accepts any of several configured secrets", () => {
    const other = "b".repeat(32);
    expect(jobSecretValid(`Bearer ${other}`, [secret, other])).toBe(true);
  });
});

describe("registry", () => {
  it("validates job types and intervals", () => {
    expect(() => registerJobHandler("Bad Type", async () => {})).toThrow();
    expect(() => registerScheduledJob({ type: "itest-unit.sched", everySeconds: 5 })).toThrow();
    registerJobHandler("itest-unit.ok", async () => {});
    expect(getJobHandler("itest-unit.ok")).toBeTypeOf("function");
  });
});

describe("audit redaction", () => {
  it("hides secret-looking keys at any depth and truncates long strings", () => {
    const out = redactMeta({ reason: "ok", password: "x", nested: { apiKey: "k", token: "t", keep: 1 }, list: [{ authorization: "Bearer z" }], long: "a".repeat(400) }) as Record<string, unknown>;
    expect(out.password).toBe("[redacted]");
    expect((out.nested as Record<string, unknown>).apiKey).toBe("[redacted]");
    expect((out.nested as Record<string, unknown>).token).toBe("[redacted]");
    expect((out.nested as Record<string, unknown>).keep).toBe(1);
    expect(((out.list as Record<string, unknown>[])[0]!).authorization).toBe("[redacted]");
    expect(out.reason).toBe("ok");
    expect((out.long as string).length).toBeLessThan(310);
  });
});
