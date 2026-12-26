export type JobEvent = {
  id: string;
  type: string;
  resourceId: string | null;
  actorId: string | null;
  payload: unknown;
  attempts: number;
  occurredAt: Date;
};

export type JobContext = { now: Date };

/** At-least-once delivery: a handler can run more than once for the same event and must be idempotent. */
export type JobHandler = (event: JobEvent, ctx: JobContext) => Promise<unknown>;

export type ScheduledJob = { type: string; everySeconds: number };

/** Implemented by the bookings module and registered with registerHoldExpiry. */
export interface HoldExpiry {
  expireHolds(now: Date): Promise<{ expired: number }>;
}

type State = { handlers: Map<string, JobHandler>; scheduled: Map<string, ScheduledJob>; holds: HoldExpiry | null };

const KEY = Symbol.for("epc.jobs.registry");
const g = globalThis as unknown as Record<symbol, State | undefined>;
const state: State = (g[KEY] ??= { handlers: new Map(), scheduled: new Map(), holds: null });

const TYPE_RE = /^[a-z][a-z0-9_.:-]{1,79}$/;

/** Registers (or replaces) the handler for an outbox event type. Safe to call again on module reload. */
export function registerJobHandler(type: string, handler: JobHandler) {
  if (!TYPE_RE.test(type)) throw new Error(`Invalid job type: ${type}`);
  state.handlers.set(type, handler);
}

/** Declares a recurring job: the tick enqueues one event of this type per interval bucket. */
export function registerScheduledJob(job: ScheduledJob) {
  if (!TYPE_RE.test(job.type)) throw new Error(`Invalid job type: ${job.type}`);
  if (!Number.isInteger(job.everySeconds) || job.everySeconds < 60) throw new Error("everySeconds must be an integer of at least 60");
  state.scheduled.set(job.type, job);
}

export function registerHoldExpiry(impl: HoldExpiry) {
  state.holds = impl;
}

export const getHoldExpiry = () => state.holds;
export const getJobHandler = (type: string) => state.handlers.get(type);
export const handledTypes = () => [...state.handlers.keys()];
export const scheduledJobs = () => [...state.scheduled.values()];
