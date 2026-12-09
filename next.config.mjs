import { withSentryConfig } from "@sentry/nextjs/config";
import { env } from "./src/env.mjs";

/**
 * Run `build` or `dev` with `SKIP_ENV_VALIDATION` to skip env validation. This is especially useful
 * for Docker builds.
 */
await import("./src/env.mjs");

/** @type {import("next").NextConfig} */
const config = {
  reactStrictMode: true,

  // Self-contained server in .next/standalone, run by systemd on the EC2 box (see deploy/)
  output: "standalone",

  /**
   * If you have `experimental: { appDir: true }` set, then you must comment the below `i18n` config
   * out.
   *
   * @see https://github.com/vercel/next.js/issues/41980
   */
  i18n: {
    locales: ["sv-SE"],
    defaultLocale: "sv-SE"
  },
  turbopack: {},

  // Keep `next dev` from writing its own instructions into AGENTS.md
  agentRules: false,
  experimental: {
    agentUpgrade: false
  },
  images: {
    minimumCacheTTL: 60 * 60 * 24 * 365, // 1 year
    remotePatterns: [
      {
        hostname: "*.vastrasidan.se",
        protocol: "https"
      },
      {
        hostname: "*.vastrasidan.se",
        protocol: "http"
      },
      {
        hostname: "vastrasidan.se",
        protocol: "https"
      },
      {
        hostname: "vastrasidan.temp.citynetwork.se",
        protocol: "http"
      }
    ]
  },
  // The account page moved from /profil to /konto.
  redirects: async () => {
    return [{ source: "/profil", destination: "/konto", permanent: true }];
  },
  headers: async () => {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache" },
          { key: "Content-Type", value: "application/javascript; charset=utf-8" }
        ]
      },
      { source: "/manifest.webmanifest", headers: [{ key: "Content-Type", value: "application/manifest+json" }] }
    ];
  },
  rewrites: async () => {
    return [
      {
        source: "/_project/_media/_gfx/:path*",
        destination: `${env.NEXT_PUBLIC_WORDPRESS_URL}/wp-content/uploads/gamla_bilder/:path*`,
        basePath: false
      }
    ];
  }
};

export default withSentryConfig(config, {
  // For all available options, see:
  // https://github.com/getsentry/sentry-webpack-plugin#options

  org: "vastra-sidan",
  project: process.env.SENTRY_PROJECT_NAME,

  // Only print logs for uploading source maps in CI
  silent: !process.env.CI,

  // For all available options, see:
  // https://docs.sentry.io/platforms/javascript/guides/nextjs/manual-setup/

  // Upload a larger set of source maps for prettier stack traces (increases build time)
  widenClientFileUpload: true,

  // Automatically annotate React components to show their full name in breadcrumbs and session replay
  reactComponentAnnotation: {
    enabled: false
  },

  // Uncomment to route browser requests to Sentry through a Next.js rewrite to circumvent ad-blockers.
  // This can increase your server load as well as your hosting bill.
  // Note: Check that the configured route will not match with your Next.js middleware, otherwise reporting of client-
  // side errors will fail.
  // tunnelRoute: "/monitoring",

  // Source maps are deleted from the build output after upload (Sentry v9+ default)

  // Automatically tree-shake Sentry logger statements to reduce bundle size
  bundleSizeOptimizations: {
    excludeDebugStatements: true
  }
});
