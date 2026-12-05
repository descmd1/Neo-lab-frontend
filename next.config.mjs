/** @type {import('next').NextConfig} */
const nextConfig = {
  // Static export: the PWA is a pure client that talks to the Nest.js API.
  // It can be served from any CDN and fully precached by the service worker.
  output: 'export',
  trailingSlash: true,
  images: { unoptimized: true },
  reactStrictMode: true,
  poweredByHeader: false,
};
export default nextConfig;
