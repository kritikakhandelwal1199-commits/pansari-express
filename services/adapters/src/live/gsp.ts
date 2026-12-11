/**
 * E-invoice IRN through a GST Suvidha Provider (GSP) that accepts the plain NIC INV-01 JSON (most do — e.g.
 * Masters India, ClearTax, Cygnet, IRIS — each gives a base URL, client id/secret and the e-invoice user).
 * The payload is the same one MockGstProvider.buildEInvoice() makes; only `register` changes.
 * Needed only when the business turnover crosses the e-invoice limit (₹5 crore today). Off until IRN_MODE=gsp.
 */
import type { EInvoicePayload, IrpRegistration } from '../gst/GstAdapter.js';
import { callJson, type FetchLike } from './http.js';

export interface GspConfig {
  /** e.g. https://<gsp-host>/einvoice/v1 — paths below are appended. */
  baseUrl: string;
  clientId: string;
  clientSecret: string;
  /** The seller's GSTIN and its e-invoice API user (created on einvoice1.gst.gov.in → API registration). */
  gstin: string;
  username: string;
  password: string;
  fetch?: FetchLike;
  /** Override if your GSP names the endpoints differently. */
  paths?: { auth?: string; generate?: string; cancel?: string };
}

export class GspIrnClient {
  readonly provider = 'gsp';
  private f: FetchLike;
  private token: { value: string; expMs: number } | null = null;
  constructor(private cfg: GspConfig) {
    if (!/^https:\/\//.test(cfg.baseUrl)) throw new Error('GSP base URL must be https');
    if (!cfg.clientId || !cfg.clientSecret || !cfg.username || !cfg.password) throw new Error('GSP credentials are missing');
    this.f = cfg.fetch ?? (globalThis.fetch as unknown as FetchLike);
  }
  private headers(extra: Record<string, string> = {}) {
    return { client_id: this.cfg.clientId, client_secret: this.cfg.clientSecret, gstin: this.cfg.gstin, user_name: this.cfg.username, ...extra };
  }
  private async auth(): Promise<string> {
    if (this.token && this.token.expMs > Date.now() + 60_000) return this.token.value;
    const r = await callJson<{ Data?: { AuthToken: string; TokenExpiry?: string }; data?: { AuthToken: string } }>(this.provider, this.f, `${this.cfg.baseUrl}${this.cfg.paths?.auth ?? '/auth'}`, {
      headers: this.headers(),
      body: { UserName: this.cfg.username, Password: this.cfg.password, ForceRefreshAccessToken: false },
    });
    const tok = r.Data?.AuthToken ?? r.data?.AuthToken;
    if (!tok) throw new Error('GSP did not return an auth token');
    this.token = { value: tok, expMs: Date.now() + 5.5 * 3_600_000 };
    return tok;
  }

  async register(payload: EInvoicePayload): Promise<IrpRegistration> {
    const token = await this.auth();
    const r = await callJson<{ Status?: number | string; Data?: Partial<IrpRegistration>; data?: Partial<IrpRegistration>; ErrorDetails?: { ErrorMessage: string }[] }>(this.provider, this.f, `${this.cfg.baseUrl}${this.cfg.paths?.generate ?? '/invoice'}`, {
      headers: this.headers({ 'auth-token': token }),
      body: payload,
      timeoutMs: 30_000,
    });
    const d = r.Data ?? r.data;
    if (!d?.Irn) throw new Error(r.ErrorDetails?.map((e) => e.ErrorMessage).join('; ') || 'IRN was not generated');
    return { Irn: d.Irn, AckNo: String(d.AckNo ?? ''), AckDt: String(d.AckDt ?? ''), SignedInvoice: String(d.SignedInvoice ?? ''), SignedQRCode: String(d.SignedQRCode ?? ''), Status: 'ACT', isMock: false };
  }

  async cancel(irn: string, reasonCode: '1' | '2' | '3' | '4', remark: string): Promise<{ Irn: string; CancelDate: string; isMock: boolean }> {
    const token = await this.auth();
    const r = await callJson<{ Data?: { Irn: string; CancelDate: string } }>(this.provider, this.f, `${this.cfg.baseUrl}${this.cfg.paths?.cancel ?? '/invoice/cancel'}`, { headers: this.headers({ 'auth-token': token }), body: { Irn: irn, CnlRsn: reasonCode, CnlRem: remark.slice(0, 100) } });
    return { Irn: r.Data?.Irn ?? irn, CancelDate: r.Data?.CancelDate ?? '', isMock: false };
  }
}
