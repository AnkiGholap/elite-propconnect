import { describe, expect, it } from "vitest";
import { answerChallenge, extractMetaEvents, isFreshEvent, signHubBody, verifyHubSignature } from "@/server/integrations/meta/webhook";
import { isOptOutText } from "@/features/marketing/whatsapp-links";
import { hasConsentEvidence, personFromFields } from "@/features/marketing/lead-form";

const SECRET = "unit-test-app-secret";
const body = JSON.stringify({ object: "page", entry: [{ id: "1", time: 1_700_000_000, changes: [{ field: "leadgen", value: { leadgen_id: "99", page_id: "1" } }] }] });

describe("Meta webhook signature", () => {
  it("accepts a correct signature", () => {
    expect(verifyHubSignature(body, signHubBody(body, SECRET), SECRET)).toBe(true);
  });
  it("rejects a wrong secret, a modified body, malformed or missing headers", () => {
    expect(verifyHubSignature(body, signHubBody(body, "other"), SECRET)).toBe(false);
    expect(verifyHubSignature(body + " ", signHubBody(body, SECRET), SECRET)).toBe(false);
    expect(verifyHubSignature(body, "sha256=abc", SECRET)).toBe(false);
    expect(verifyHubSignature(body, "sha1=" + "a".repeat(40), SECRET)).toBe(false);
    expect(verifyHubSignature(body, null, SECRET)).toBe(false);
    expect(verifyHubSignature(body, signHubBody(body, SECRET), "")).toBe(false);
  });
  it("answers the subscription challenge only for the right mode and token", () => {
    const q = (o: Record<string, string>) => new URLSearchParams(o);
    expect(answerChallenge(q({ "hub.mode": "subscribe", "hub.verify_token": "tok", "hub.challenge": "123" }), "tok")).toBe("123");
    expect(answerChallenge(q({ "hub.mode": "subscribe", "hub.verify_token": "bad", "hub.challenge": "123" }), "tok")).toBeNull();
    expect(answerChallenge(q({ "hub.mode": "unsubscribe", "hub.verify_token": "tok", "hub.challenge": "123" }), "tok")).toBeNull();
    expect(answerChallenge(q({ "hub.mode": "subscribe", "hub.verify_token": "tok", "hub.challenge": "123" }), undefined)).toBeNull();
  });
});

describe("replay window and event extraction", () => {
  const now = new Date("2026-12-26T10:00:00Z");
  const sec = now.getTime() / 1000;
  it("accepts recent events and rejects old or far-future ones", () => {
    expect(isFreshEvent(sec - 60, now)).toBe(true);
    expect(isFreshEvent(sec - 4 * 86_400, now)).toBe(false);
    expect(isFreshEvent(sec + 3600, now)).toBe(false);
    expect(isFreshEvent(null, now)).toBe(true);
  });
  it("derives a stable event id from the lead id", () => {
    const events = extractMetaEvents(JSON.parse(body))!;
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ kind: "leadgen", eventId: "leadgen:99" });
  });
  it("rejects payloads with an unknown object or no entries", () => {
    expect(extractMetaEvents({ object: "unknown", entry: [{ id: "1" }] })).toBeNull();
    expect(extractMetaEvents({ object: "page", entry: [] })).toBeNull();
    expect(extractMetaEvents("nope")).toBeNull();
  });
});

describe("lead form consent and opt-out helpers", () => {
  it("treats only explicit evidence as consent", () => {
    expect(hasConsentEvidence({ full_name: "A", phone_number: "+919999999999" }, [])).toBe(false);
    expect(hasConsentEvidence({ i_consent_to_be_contacted: "Yes" }, [])).toBe(true);
    expect(hasConsentEvidence({}, [{ key: "k", checked: true }])).toBe(true);
    expect(hasConsentEvidence({}, [{ key: "k", checked: false }])).toBe(false);
  });
  it("builds a person from standard fields", () => {
    expect(personFromFields({ first_name: "Asha", last_name: "Rao", phone_number: "+91 98765 43210" })).toMatchObject({ name: "Asha Rao", phone: "+91 98765 43210" });
  });
  it("recognises stop keywords exactly, not as substrings", () => {
    expect(isOptOutText("STOP")).toBe(true);
    expect(isOptOutText(" Unsubscribe. ")).toBe(true);
    expect(isOptOutText("please do not stop")).toBe(false);
  });
});
