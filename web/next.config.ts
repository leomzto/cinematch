import type { NextConfig } from 'next';

const LAN_172_DEV_ORIGINS = Array.from({ length: 16 }, (_, i) => `172.${16 + i}.*.*`);

const EXTRA_DEV_ORIGINS = (process.env.ALLOWED_DEV_ORIGINS ?? '')
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean);

const nextConfig: NextConfig = {
  transpilePackages: ['@claquet/shared', '@claquet/tv-addon-types'],
  skipTrailingSlashRedirect: true,
  allowedDevOrigins: [
    'localhost',
    '*.localhost',
    'cinematch.localhost',
    '127.0.0.1',
    '::1',
    '*.local',
    '192.168.*.*',
    '10.*.*.*',
    '*.ngrok-free.app',
    '*.ngrok-free.dev',
    '*.ngrok.app',
    '*.ngrok.io',
    ...LAN_172_DEV_ORIGINS,
    ...EXTRA_DEV_ORIGINS,
  ],
  async headers() {
    return [
      {
        source: '/tv/trailer',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
        ],
      },
      {
        source: '/((?!tv/trailer$).*)',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
        ],
      },
    ];
  },
  async rewrites() {
    if (process.env.VERCEL === '1') {
      return [];
    }
    const backendInternalUrl = (
      process.env.BACKEND_INTERNAL_URL?.trim() || 'http://127.0.0.1:3001'
    ).replace(/\/+$/, '');

    return [
      {
        source: '/api/v1/:path*',
        destination: `${backendInternalUrl}/api/v1/:path*`,
      },
      {
        source: '/socket.io',
        destination: `${backendInternalUrl}/socket.io/`,
      },
      {
        source: '/socket.io/',
        destination: `${backendInternalUrl}/socket.io/`,
      },
      {
        source: '/socket.io/:path*',
        destination: `${backendInternalUrl}/socket.io/:path*`,
      },
    ];
  },
};

export default nextConfig;
