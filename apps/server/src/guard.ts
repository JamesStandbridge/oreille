/**
 * Loopback-only request guard (ADR 0003). Pure, so it is tested without sockets.
 */

export type GuardInput = {
  readonly host: string | undefined;
  readonly origin: string | undefined;
  readonly method: string;
  readonly contentType: string | undefined;
  readonly isUpgrade: boolean;
};

export type GuardVerdict = { readonly ok: true } | { readonly ok: false; readonly status: number; readonly reason: string };

export type GuardConfig = {
  readonly port: number;
  /** Extra origins allowed in dev (the Vite server). */
  readonly extraOrigins?: readonly string[];
};

const LOOPBACK_NAMES = ['127.0.0.1', 'localhost'] as const;

export function createGuard(config: GuardConfig): (input: GuardInput) => GuardVerdict {
  const hosts = new Set(LOOPBACK_NAMES.map((name) => `${name}:${config.port}`));
  const origins = new Set([...LOOPBACK_NAMES.map((name) => `http://${name}:${config.port}`), ...(config.extraOrigins ?? [])]);

  return (input) => {
    if (input.host === undefined || !hosts.has(input.host.toLowerCase())) {
      return { ok: false, status: 421, reason: 'Host refusé' };
    }
    if (input.origin !== undefined && !origins.has(input.origin)) {
      return { ok: false, status: 403, reason: 'Origin refusée' };
    }
    if (input.isUpgrade && input.origin === undefined) {
      return { ok: false, status: 403, reason: 'Origin requise pour le WebSocket' };
    }
    // Both types force a CORS preflight, which we never answer: no cross-site write.
    const mutating = input.method !== 'GET' && input.method !== 'HEAD';
    if (mutating && !isJson(input.contentType) && input.contentType !== 'image/jpeg') {
      return { ok: false, status: 415, reason: 'application/json ou image/jpeg requis' };
    }
    return { ok: true };
  };
}

function isJson(contentType: string | undefined): boolean {
  return contentType?.split(';')[0]?.trim().toLowerCase() === 'application/json';
}

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=()',
  'Cache-Control': 'no-store',
};
