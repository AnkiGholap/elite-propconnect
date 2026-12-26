import "server-only";
import { registerJobHandler, registerScheduledJob } from "@/server/jobs/registry";
import { syncAllCampaignMetrics } from "./marketing-campaigns";
import { refreshStalePosts } from "./marketing-posts";
import { runDuePublishing } from "./marketing-publish";
import { retryFailedWebhookEvents } from "./marketing-webhooks";

export const MARKETING_JOB_TYPES = {
  publishDue: "marketing.publish_due",
  staleScan: "marketing.stale_scan",
  syncMetrics: "marketing.sync_metrics",
  webhookRetry: "marketing.webhook_retry",
} as const;

/** Registers marketing handlers and their schedules. Idempotent; call once from the job bootstrap. */
export function registerMarketingJobs() {
  registerJobHandler(MARKETING_JOB_TYPES.publishDue, (_e, { now }) => runDuePublishing(now));
  registerScheduledJob({ type: MARKETING_JOB_TYPES.publishDue, everySeconds: 60 });

  registerJobHandler(MARKETING_JOB_TYPES.staleScan, () => refreshStalePosts());
  registerScheduledJob({ type: MARKETING_JOB_TYPES.staleScan, everySeconds: 300 });

  registerJobHandler(MARKETING_JOB_TYPES.syncMetrics, (_e, { now }) => syncAllCampaignMetrics(now));
  registerScheduledJob({ type: MARKETING_JOB_TYPES.syncMetrics, everySeconds: 3600 });

  registerJobHandler(MARKETING_JOB_TYPES.webhookRetry, (_e, { now }) => retryFailedWebhookEvents(now));
  registerScheduledJob({ type: MARKETING_JOB_TYPES.webhookRetry, everySeconds: 300 });
}
