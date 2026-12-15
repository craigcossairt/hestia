import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Hestia",
    short_name: "Hestia",
    description: "A family recipe book, flexible meal planner and shopping list.",
    start_url: "/",
    display: "standalone",
    background_color: "#fff8f2",
    theme_color: "#242226",
    shortcuts: [
      { name: "Saved recipes", url: "/offline-cook.html" },
      { name: "Saved list", url: "/offline-shopping.html" },
    ],
    categories: ["food", "health", "lifestyle", "productivity"],
    icons: [
      // Auto-served from app/icon.png and app/apple-icon.png
      { src: "/icon.png", sizes: "500x500", type: "image/png", purpose: "any" },
      { src: "/apple-icon.png", sizes: "500x500", type: "image/png", purpose: "any" },
    ],
  };
}
