import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  // Pin the Turbopack project root to this folder. Without it, Next walks up
  // and infers the parent directory as the workspace root (a stray, empty
  // package-lock.json sits there with no matching package.json), which
  // breaks next/font/google module resolution under Turbopack.
  turbopack: {
    root: path.resolve(__dirname),
  },

  serverExternalPackages: ['ffmpeg-static', 'ffprobe-static', 'firebase-admin'],

  poweredByHeader: false,

  images: {
    // AVIF/WebP are far smaller than the JPEG/PNG originals in /public.
    formats: ['image/avif', 'image/webp'],
    minimumCacheTTL: 60 * 60 * 24 * 7,
  },

  experimental: {
    serverActions: {
      bodySizeLimit: '150mb',
    },
    // Import only the icons/components actually used from these barrels,
    // instead of pulling whole libraries into each page's bundle.
    optimizePackageImports: ['lucide-react', 'radix-ui', 'recharts', 'framer-motion'],
  },

  async headers() {
    // CORS for /api/* is handled per-request in middleware.ts, which reflects
    // Origin only when it's in the ALLOWED_ORIGINS allow-list (a static header
    // here can only ever emit one fixed value, not a real allow-list check).
    return [
      // Images, icons, the mascot animation JSON etc. in /public: let the
      // browser reuse them instead of re-checking each one on every page
      // (Next's default for /public is max-age=0). File names aren't hashed,
      // so keep it short and revalidate in the background.
      {
        source: '/:file((?!_next/|api/|uploads/).*\\.(?:jpe?g|png|webp|gif|svg|ico|json|pdf|woff2?))',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=3600, stale-while-revalidate=86400' },
        ],
      },
      // Allow video files in /uploads to be streamed cross-origin (needed by the mobile app)
      {
        source: "/uploads/:path*",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
        ]
      }
    ];
  }
};

export default nextConfig;
