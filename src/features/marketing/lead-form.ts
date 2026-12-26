const TRUE_VALUES = new Set(["yes", "true", "1", "y", "i agree", "agree", "agreed", "accepted", "opt in", "opt-in", "checked"]);
const CONSENT_FIELD = /(consent|agree|permission|opt[\s_-]?in|authori[sz])/i;

export type MetaLeadFields = Record<string, string>;
export type DisclaimerResponse = { key: string; checked: boolean };

export function personFromFields(fields: MetaLeadFields): { name: string; email: string | null; phone: string | null; city: string | null } {
  const first = fields.first_name?.trim();
  const last = fields.last_name?.trim();
  const name = fields.full_name?.trim() || [first, last].filter(Boolean).join(" ") || "Meta lead";
  return {
    name: name.slice(0, 120),
    email: fields.email?.trim() || null,
    phone: (fields.phone_number ?? fields.phone)?.trim() || null,
    city: fields.city?.trim() || null,
  };
}

/**
 * Consent counts only when the lead form carried explicit evidence: a ticked custom disclaimer checkbox,
 * or an answered consent question. A bare form submission is not treated as consent.
 */
export function hasConsentEvidence(fields: MetaLeadFields, disclaimers: DisclaimerResponse[]): boolean {
  if (disclaimers.some((d) => d.checked)) return true;
  return Object.entries(fields).some(([k, v]) => CONSENT_FIELD.test(k) && TRUE_VALUES.has(v.trim().toLowerCase()));
}
