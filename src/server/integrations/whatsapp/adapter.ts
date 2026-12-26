import "server-only";
import type { Capability, StateReader, WhatsAppAdapter, WhatsAppTemplate } from "../provider";
import { missingEnv, summariseStatus, ProviderApiError } from "../provider";
import { dbStateReader } from "../provider-store";
import { graph } from "../meta/graph";

type Env = NodeJS.ProcessEnv;

export const WHATSAPP_ENV = ["WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_ACCESS_TOKEN", "WHATSAPP_BUSINESS_ACCOUNT_ID"];

/** Official WhatsApp Business Platform (Cloud API). Only approved templates to opted-in contacts are ever sent; that gate lives in the service. */
export class WhatsAppCloudAdapter implements WhatsAppAdapter {
  readonly key = "whatsapp" as const;

  constructor(private env: Env = process.env, private reader: StateReader = dbStateReader) {}

  async status() {
    const health = await this.reader.health("whatsapp");
    return summariseStatus({ provider: "whatsapp", missingEnv: missingEnv(WHATSAPP_ENV, this.env), health, connections: [], needsAccount: false });
  }

  capabilities(): Capability[] {
    return ["whatsapp.click_to_chat", ...(missingEnv(WHATSAPP_ENV, this.env).length === 0 ? (["whatsapp.template.send"] as Capability[]) : [])];
  }

  private get token() {
    return this.env.WHATSAPP_ACCESS_TOKEN ?? "";
  }

  async checkConnection() {
    try {
      const r = await graph<{ display_phone_number?: string; verified_name?: string; quality_rating?: string }>(this.env.WHATSAPP_PHONE_NUMBER_ID ?? "", {
        query: { fields: "display_phone_number,verified_name,quality_rating" },
        token: this.token,
      });
      return { ok: true, detail: `Connected as ${r.verified_name ?? "business"} (${r.display_phone_number ?? "number hidden"}), quality ${r.quality_rating ?? "unknown"}` };
    } catch (e) {
      return { ok: false, detail: e instanceof Error ? e.message : "Check failed" };
    }
  }

  async listTemplates(): Promise<WhatsAppTemplate[]> {
    const r = await graph<{ data: { name: string; language: string; status: string; category: string }[] }>(`${this.env.WHATSAPP_BUSINESS_ACCOUNT_ID}/message_templates`, {
      query: { fields: "name,language,status,category", limit: 100 },
      token: this.token,
    });
    return r.data.map((t) => ({ name: t.name, language: t.language, status: t.status, category: t.category }));
  }

  async sendTemplate(req: { toPhoneDigits: string; templateName: string; language: string; bodyParams: string[]; idempotencyKey: string }) {
    if (!/^\d{8,15}$/.test(req.toPhoneDigits)) throw new ProviderApiError("The recipient number is not a valid international number.", 422, null, false);
    const r = await graph<{ messages?: { id: string }[] }>(`${this.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: "POST",
      token: this.token,
      json: {
        messaging_product: "whatsapp",
        to: req.toPhoneDigits,
        type: "template",
        template: {
          name: req.templateName,
          language: { code: req.language },
          ...(req.bodyParams.length ? { components: [{ type: "body", parameters: req.bodyParams.map((text) => ({ type: "text", text })) }] } : {}),
        },
      },
    });
    const id = r.messages?.[0]?.id;
    if (!id) throw new ProviderApiError("WhatsApp accepted the request but returned no message id.", 502, null, false);
    return { remoteId: id };
  }
}
