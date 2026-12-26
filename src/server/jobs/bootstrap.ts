import "server-only";

// Side-effect imports: each module registers its handlers with registerJobHandler / registerScheduledJob / registerHoldExpiry.
import "./handlers";
import { registerJobHandler } from "./registry";
import { registerPrivacyJobs } from "@/server/services/privacy";
import { registerMarketingJobs } from "@/server/services/marketing-jobs";
import { registerBookingJobs } from "@/server/services/bookings";

registerBookingJobs();
registerPrivacyJobs(registerJobHandler);
registerMarketingJobs();
