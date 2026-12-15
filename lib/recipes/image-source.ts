/** Only known public image origins go through the server image optimizer. */
export function canOptimizeFoodImage(src: string, storageUrl = process.env.NEXT_PUBLIC_SUPABASE_URL): boolean {
  try {
    const url = new URL(src);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
    if (["images.unsplash.com", "images.openfoodfacts.org", "world.openfoodfacts.org"].includes(url.hostname)) return true;
    if (url.hostname === "images.pexels.com" && url.pathname.startsWith("/photos/")) return true;
    return !!storageUrl && url.origin === new URL(storageUrl).origin && url.pathname.startsWith("/storage/v1/object/public/recipe-photos/");
  } catch { return false; }
}
