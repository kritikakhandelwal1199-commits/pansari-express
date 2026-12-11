/**
 * WhatsApp Business (Meta Cloud API) — order updates and khata reminders as approved template messages.
 * Templates must be created and approved in WhatsApp Manager first (names/params below are what this app sends):
 *   order_update     body: "{{1}}: {{2}}"                     e.g. "Out for delivery: Order #AB12CD …"
 *   khata_reminder   body: "Namaste {{1}}, {{2}} is due at {{3}}. Please pay at the counter or by UPI."
 * Docs: developers.facebook.com/docs/whatsapp/cloud-api/guides/send-message-templates
 * Off until WHATSAPP_MODE=cloud with a permanent token and the phone number id.
 */
import { callJson, type FetchLike } from './http.js';

export interface WhatsAppConfig {
  token: string;
  phoneNumberId: string;
  /** Template language code as approved, e.g. "en" or "hi". */
  language?: string;
  apiVersion?: string;
  fetch?: FetchLike;
}

export const WA_TEMPLATES = {
  orderUpdate: 'order_update',
  khataReminder: 'khata_reminder',
} as const;

export class WhatsAppClient {
  readonly provider = 'whatsapp';
  private f: FetchLike;
  constructor(private cfg: WhatsAppConfig) {
    if (!cfg.token || !/^\d{6,20}$/.test(cfg.phoneNumberId)) throw new Error('WhatsApp token or phone number id is missing');
    this.f = cfg.fetch ?? (globalThis.fetch as unknown as FetchLike);
  }

  /** Sends an approved template. `to` is an Indian mobile (+91…); params fill {{1}}, {{2}} … in order. */
  sendTemplate(to: string, template: string, params: string[]): Promise<{ messages: { id: string }[] }> {
    const digits = to.replace(/\D/g, '');
    const msisdn = digits.length === 10 ? `91${digits}` : digits;
    if (!/^91[6-9]\d{9}$/.test(msisdn)) throw new Error('WhatsApp needs an Indian mobile number');
    return callJson(this.provider, this.f, `https://graph.facebook.com/${this.cfg.apiVersion ?? 'v21.0'}/${this.cfg.phoneNumberId}/messages`, {
      headers: { authorization: `Bearer ${this.cfg.token}` },
      body: {
        messaging_product: 'whatsapp',
        to: msisdn,
        type: 'template',
        template: { name: template, language: { code: this.cfg.language ?? 'en' }, components: [{ type: 'body', parameters: params.map((p) => ({ type: 'text', text: p.replace(/\s+/g, ' ').slice(0, 1000) })) }] },
      },
    });
  }
}
