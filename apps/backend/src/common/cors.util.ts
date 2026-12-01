export type CorsOriginCallback = (err: Error | null, allow?: boolean) => void;

const IPV4_PATTERN = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function isPrivateLanIpv4(hostname: string): boolean {
  const match = IPV4_PATTERN.exec(hostname);
  if (!match) return false;

  const octets = match.slice(1, 5).map((part) => Number(part));
  if (octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) {
    return false;
  }

  const [a, b] = octets;
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

export function isLocalOrLanHost(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!normalized) return false;

  if (
    normalized === 'localhost' ||
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized.endsWith('.local')
  ) {
    return true;
  }

  return isPrivateLanIpv4(normalized);
}

export function parseCorsOrigins(corsOriginsRaw?: string): Set<string> {
  if (!corsOriginsRaw) return new Set();
  return new Set(
    corsOriginsRaw
      .split(',')
      .map((origin) => origin.trim().replace(/\/+$/, ''))
      .filter(Boolean),
  );
}

export function isAllowedCorsOrigin(
  origin: string,
  allowedOrigins: Set<string>,
  isProd: boolean,
): boolean {
  const normalizedOrigin = origin.trim().replace(/\/+$/, '');
  if (!normalizedOrigin) return false;

  if (allowedOrigins.has(normalizedOrigin)) {
    return true;
  }

  if (isProd) {
    return false;
  }

  try {
    const parsed = new URL(normalizedOrigin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    return isLocalOrLanHost(parsed.hostname);
  } catch {
    return false;
  }
}

/**
 * Cria validador de origem CORS para NestJS/Express.
 * Aceita origens explícitas de `CORS_ORIGIN` e, fora de produção,
 * permite origens HTTP/HTTPS de localhost, 127.0.0.1, *.local e IPs privados LAN em qualquer porta.
 */
export function createCorsOriginValidator(
  corsOriginsRaw = '',
  isProd = process.env.NODE_ENV === 'production',
): (origin: string | undefined, callback: CorsOriginCallback) => void {
  const allowedOrigins = parseCorsOrigins(corsOriginsRaw);

  return (origin, callback) => {
    if (!origin) {
      callback(null, true);
      return;
    }

    const allowed = isAllowedCorsOrigin(origin, allowedOrigins, isProd);
    callback(null, allowed);
  };
}
