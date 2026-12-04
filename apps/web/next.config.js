//@ts-check

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Next.js options go here
  // See: https://nextjs.org/docs/app/api-reference/config/next-config-js
  // Playwright (web-e2e) hits the dev server via 127.0.0.1 while HMR expects
  // localhost, so allow it explicitly in development.
  allowedDevOrigins: ['127.0.0.1'],
};

module.exports = nextConfig;
