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

export async function GET(request: NextRequest) {
  const platformParam = request.nextUrl.searchParams.get('platform');
  const platform = platformParam === 'mobile' ? 'mobile' : 'tv';
  const target = versionManifest[platform];

  const tv = {
    ...versionManifest.tv,
    apkUrl: pinReleaseUrl(versionManifest.tv.apkUrl, versionManifest.tv.version),
  };
  const mobile = {
    ...versionManifest.mobile,
    apkUrl: pinReleaseUrl(versionManifest.mobile.apkUrl, versionManifest.mobile.version),
  };

  return NextResponse.json(
    {
      version: target.version,
      versionCode: target.versionCode,
      apkUrl: pinReleaseUrl(target.apkUrl, target.version),
      sha256: target.sha256,
      mandatory: target.mandatory,
      changelog: versionManifest.changelog,
      tv,
      mobile,
    },
    {
      status: 200,
      headers: CORS_HEADERS,
    },
  );
}
