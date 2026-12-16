import { NextResponse, type NextRequest } from 'next/server';
import versionManifest from '../../../../public/tv/version.json';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store, no-cache, must-revalidate',
};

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

  return NextResponse.json(
    {
      version: target.version,
      versionCode: target.versionCode,
      apkUrl: target.apkUrl,
      mandatory: target.mandatory,
      changelog: versionManifest.changelog,
      tv: versionManifest.tv,
      mobile: versionManifest.mobile,
    },
    {
      status: 200,
      headers: CORS_HEADERS,
    },
  );
}
