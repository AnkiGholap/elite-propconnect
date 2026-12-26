import "server-only";
import { generateTaskReminders } from "@/server/services/notifications";
import { cleanupExpired, notifyLeadSlaBreaches } from "./tasks";
import { getHoldExpiry, registerJobHandler, registerScheduledJob } from "./registry";

export const JOB_TYPES = {
  taskReminders: "job.task_reminders",
  expireHolds: "job.expire_holds",
  leadSla: "job.lead_sla",
  cleanup: "job.cleanup",
} as const;

registerJobHandler(JOB_TYPES.taskReminders, (_e, { now }) => generateTaskReminders(now));
registerScheduledJob({ type: JOB_TYPES.taskReminders, everySeconds: 300 });

registerJobHandler(JOB_TYPES.expireHolds, async (_e, { now }) => {
  const impl = getHoldExpiry();
  return impl ? impl.expireHolds(now) : { skipped: "no booking-hold module registered" };
});
registerScheduledJob({ type: JOB_TYPES.expireHolds, everySeconds: 300 });

registerJobHandler(JOB_TYPES.leadSla, (_e, { now }) => notifyLeadSlaBreaches(now));
registerScheduledJob({ type: JOB_TYPES.leadSla, everySeconds: 900 });

registerJobHandler(JOB_TYPES.cleanup, (_e, { now }) => cleanupExpired(now));
registerScheduledJob({ type: JOB_TYPES.cleanup, everySeconds: 3600 });
