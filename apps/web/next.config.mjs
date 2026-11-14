/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@finora/shared'],
  async redirects() {
    return [
      {
        source: '/todo',
        destination: '/grocery-list',
        permanent: false,
      },
      {
        source: '/todo/:path*',
        destination: '/grocery-list',
        permanent: false,
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: '/api/v1/:path*',
        destination: `${process.env.INTERNAL_API_URL || 'http://localhost:5000'}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
