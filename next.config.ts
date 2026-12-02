import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@prisma/client", "@prisma/adapter-neon", "@neondatabase/serverless"],
  // Disable the Next.js "N" indicator — it overlays the mobile primary nav
  // (Inquiries when bottom-left, More when bottom-right) and blocks Playwright taps.
  devIndicators: false,
  async headers() {
    return [
      {
        // Customer proposal links carry an access token in the path.
        source: "/proposal/:token",
        headers: [
          { key: "Cache-Control", value: "private, no-store, max-age=0" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
        ],
      },
    ];
  },
};

export default nextConfig;
