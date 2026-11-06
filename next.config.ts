import type { NextConfig } from "next";
import path from "node:path";

const recipeStorage = (() => {
  try {
    const url = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
    return url.protocol === "https:" ? [{ protocol: "https" as const, hostname: url.hostname, pathname: "/storage/v1/object/public/recipe-photos/**" }] : [];
  } catch { return []; }
})();

const nextConfig: NextConfig = {
  turbopack: {
    root: path.resolve(__dirname),
  },
  images: {
    remotePatterns: [
      ...recipeStorage,
      { protocol: "https", hostname: "images.pexels.com", pathname: "/photos/**" },
      { protocol: "https", hostname: "images.unsplash.com" },
      { protocol: "https", hostname: "images.openfoodfacts.org" },
      { protocol: "https", hostname: "world.openfoodfacts.org" },
    ],
  },
};

export default nextConfig;
