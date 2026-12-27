export type CorsOriginCallback = (err: Error | null, allow?: boolean) => void;

const IPV4_PATTERN = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const NGROK_HOST_PATTERN =
  /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.ngrok(?:-free)?\.(?:app|dev|io)$/i;
const VERCEL_HOST_PATTERN = /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.vercel\.app$/i;

export function isNgrokTunnelHost(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!normalized) return false;
  return NGROK_HOST_PATTERN.test(normalized);
}

export function isVercelHost(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!normalized) return false;
  return VERCEL_HOST_PATTERN.test(normalized);
}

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
    normalized.endsWith('.localhost') ||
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

  // Packaged Smart TV apps (Samsung Tizen / LG webOS) and Capacitor WebViews
  if (
    normalizedOrigin === 'null' ||
    normalizedOrigin.startsWith('file://') ||
    normalizedOrigin.startsWith('capacitor://') ||
    normalizedOrigin === 'https://localhost' ||
    normalizedOrigin === 'http://localhost'
  ) {
    return true;
  }

  if (allowedOrigins.has(normalizedOrigin)) {
    return true;
  }

  try {
    const parsed = new URL(normalizedOrigin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }

    if (
      parsed.protocol === 'https:' &&
      isVercelHost(parsed.hostname) &&
      (parsed.hostname === 'cinematch-azure.vercel.app' ||
        (!isProd &&
          (parsed.hostname.startsWith('cinematch-') ||
            parsed.hostname.startsWith('claquet-'))))
    ) {
      return true;
    }

    if (isProd) {
      return false;
    }

    return (
      isLocalOrLanHost(parsed.hostname) ||
      (parsed.protocol === 'https:' && isNgrokTunnelHost(parsed.hostname))
    );
  } catch {
    return false;
  }
}

/**
 * Cria validador de origem CORS para NestJS/Express.
 * Aceita origens explícitas de `CORS_ORIGIN`, `FRONTEND_URL`, `APP_URL`, `VERCEL_URL`
 * e previews HTTPS `*.vercel.app`; fora de produção aceita também localhost, LAN e ngrok.
 */
export function createCorsOriginValidator(
  corsOriginsRaw = '',
  isProd = process.env.NODE_ENV === 'production',
): (origin: string | undefined, callback: CorsOriginCallback) => void {
  const dynamicEnvOrigins = [
    process.env.FRONTEND_URL,
    process.env.APP_URL,
    process.env.APP_BASE_URL,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL.replace(/^https?:\/\//, '')}` : '',
    process.env.VERCEL_BRANCH_URL
      ? `https://${process.env.VERCEL_BRANCH_URL.replace(/^https?:\/\//, '')}`
      : '',
    process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL.replace(/^https?:\/\//, '')}`
      : '',
  ]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join(',');

  const allowedOrigins = parseCorsOrigins([corsOriginsRaw, dynamicEnvOrigins].filter(Boolean).join(','));

  return (origin, callback) => {
    if (!origin) {
      callback(null, true);
      return;
    }

    const allowed = isAllowedCorsOrigin(origin, allowedOrigins, isProd);
    callback(null, allowed);
  };
}
