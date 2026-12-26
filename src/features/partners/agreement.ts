import { CURRENT_AGREEMENT_VERSION } from "./schema";

/** Pilot terms shown to partners. The final legal wording is an owner dependency (see STATUS.md); the version string is recorded on acceptance. */
export const AGREEMENT = {
  version: CURRENT_AGREEMENT_VERSION,
  title: "Channel partner agreement (draft for legal review)",
  points: [
    "You register only people who have agreed to be contacted, and you record that consent when you add the lead.",
    "A registered lead stays with you for the ownership window set by the brokerage (90 days by default). Duplicate registrations are not accepted while another partner's window is active.",
    "Commission is payable only under a written rule approved by the brokerage for the project and booking concerned. Registering a lead does not guarantee a commission.",
    "You do not make price, availability, approval or return promises beyond the published project information.",
    "You keep lead and customer data confidential, use it only for the registered project enquiry, and delete it when asked.",
    "The brokerage may suspend access for misuse, misleading conduct or breach of these terms.",
  ],
} as const;

export const PARTNER_CONSENT_TEXT =
  "I agree to the partner terms of use and privacy notice, and I confirm the details I provide are accurate.";
