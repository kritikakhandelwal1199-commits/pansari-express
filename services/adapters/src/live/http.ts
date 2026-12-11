/** Small helpers shared by the live providers: JSON over HTTPS with a timeout, HMAC-SHA256, constant-time compare. */
export type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export class LiveApiError extends Error {
  constructor(
    readonly provider: string,
    readonly status: number,
    message: string,
    readonly body?: unknown,
  ) {
    super(`${provider}: ${message}`);
    this.name = 'LiveApiError';
  }
  /** Worth retrying (network, rate limit, server side). */
  get retryable() {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }
}

export async function callJson<T>(provider: string, fetcher: FetchLike, url: string, init: { method?: string; headers?: Record<string, string>; body?: unknown; timeoutMs?: number } = {}): Promise<T> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), init.timeoutMs ?? 15_000);
  let res: Awaited<ReturnType<FetchLike>>;
  try {
    res = await fetcher(url, { method: init.method ?? (init.body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', ...(init.headers ?? {}) }, body: init.body === undefined ? undefined : JSON.stringify(init.body), signal: ctrl.signal });
  } catch (e) {
    throw new LiveApiError(provider, 0, e instanceof Error ? e.message : 'network error');
  } finally {
    clearTimeout(t);
  }
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  if (!res.ok) {
    const j = json as { error?: { description?: string; message?: string } | string; message?: string } | null;
    const msg = (typeof j?.error === 'object' ? j?.error?.description ?? j?.error?.message : j?.error) ?? j?.message ?? `HTTP ${res.status}`;
    throw new LiveApiError(provider, res.status, String(msg), json);
  }
  return json as T;
}

const enc = new TextEncoder();
export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
  return [...sig].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export const basicAuth = (user: string, pass: string) => `Basic ${btoa(`${user}:${pass}`)}`;
