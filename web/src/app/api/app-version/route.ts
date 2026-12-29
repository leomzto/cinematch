import { NextResponse, type NextRequest } from 'next/server';
import versionManifest from '../../../../public/tv/version.json';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store, no-cache, must-revalidate',
};

function pinReleaseUrl(url: string, version: string): string {
  return url.replace('/releases/latest/download/', `/releases/download/v${version}/`);
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: CORS_HEADERS,
  });
}

const GITHUB_RAW_VERSION_URL =
  'https://raw.githubusercontent.com/leomzto/cinematch/main/web/public/tv/version.json';

function isValidSha256(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-fA-F]{64}$/.test(value.trim());
}

async function resolveLatestManifest(): Promise<typeof versionManifest> {
  try {
    const res = await fetch(GITHUB_RAW_VERSION_URL, {
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(2500),
    });
    if (res.ok) {
      const remote = (await res.json()) as Partial<typeof versionManifest>;
      if (
        remote &&
        typeof remote.version === 'string' &&
        remote.tv?.apkUrl &&
        typeof remote.tv?.version === 'string' &&
        Number(remote.tv?.versionCode ?? 0) >= Number(versionManifest.tv.versionCode) &&
        isValidSha256(remote.tv?.sha256) &&
        remote.mobile?.apkUrl &&
        typeof remote.mobile?.version === 'string' &&
        Number(remote.mobile?.versionCode ?? 0) >= Number(versionManifest.mobile.versionCode) &&
        isValidSha256(remote.mobile?.sha256)
      ) {
        return remote as typeof versionManifest;
      }
    }
  } catch {
    // Fallback to bundled manifest
  }
  return versionManifest;
}

export async function GET(request: NextRequest) {
  const manifest = await resolveLatestManifest();
  const platformParam = request.nextUrl.searchParams.get('platform');
  const platform = platformParam === 'mobile' ? 'mobile' : 'tv';
  const target = manifest[platform];

  const tv = {
    ...manifest.tv,
    apkUrl: pinReleaseUrl(manifest.tv.apkUrl, manifest.tv.version),
  };
  const mobile = {
    ...manifest.mobile,
    apkUrl: pinReleaseUrl(manifest.mobile.apkUrl, manifest.mobile.version),
  };

  return NextResponse.json(
    {
      version: target.version,
      versionCode: target.versionCode,
      apkUrl: pinReleaseUrl(target.apkUrl, target.version),
      sha256: target.sha256,
      mandatory: target.mandatory,
      changelog: manifest.changelog,
      tv,
      mobile,
    },
    {
      status: 200,
      headers: CORS_HEADERS,
    },
  );
}
