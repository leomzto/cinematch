import type { NextConfig } from 'next';

const LAN_172_DEV_ORIGINS = Array.from({ length: 16 }, (_, i) => `172.${16 + i}.*.*`);

const EXTRA_DEV_ORIGINS = (process.env.ALLOWED_DEV_ORIGINS ?? '')
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean);

const nextConfig: NextConfig = {
  transpilePackages: ['@cinematch/shared'],
  allowedDevOrigins: [
    'localhost',
    '127.0.0.1',
    '::1',
    '*.local',
    '192.168.*.*',
    '10.*.*.*',
    ...LAN_172_DEV_ORIGINS,
    ...EXTRA_DEV_ORIGINS,
  ],
  async rewrites() {
    const backendInternalUrl = (
      process.env.BACKEND_INTERNAL_URL?.trim() || 'http://127.0.0.1:3001'
    ).replace(/\/+$/, '');

    return [
      {
        source: '/api/v1/:path*',
        destination: `${backendInternalUrl}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
