"use client";
import Image from "next/image";
import { useState } from "react";
import { canOptimizeFoodImage } from "@/lib/recipes/image-source";
import { cn } from "@/lib/utils";

interface FoodImageProps {
  name?: string;
  src?: string;
  height?: number;
  className?: string;
  rounded?: boolean;
  showLabel?: boolean;
  alt?: string;
}

// Use a few reusable cookbook illustrations while photos are unavailable.
function illustration(name: string) {
  if (/\b(lemon|lime|orange|citrus|juice|fruit|salad|mango|lemonade|smoothie)\w*\b/i.test(name))
    return "citrus";
  if (/\b(bread|loaf|bun|toast|sandwich|muffin|bagel|biscuit|roll|cake|cookie)\w*\b/i.test(name))
    return "loaf";
  if (/\b(soup|chili|curry|stew|sauce|broth|rag[uù]|lentils|pasta)\b/i.test(name)) return "pot";
  if (/\b(stir|skillet|fried|omelet|egg|scrambl|saut|fry|sear|chicken|steak|salmon|roast)\w*\b/i.test(name))
    return "skillet";
  return "bowl";
}

export function FoodImage({
  name,
  src,
  height = 120,
  className,
  rounded = true,
  showLabel = true,
  alt,
}: FoodImageProps) {
  const [failedSource, setFailedSource] = useState<string | null>(null);
  if (src && src !== failedSource) {
    return (
      <div
        style={{ height }}
        className={cn("w-full overflow-hidden relative bg-paper-2", rounded && "rounded-thumb", className)}
      >
        {canOptimizeFoodImage(src) ? (
          <Image
            src={src}
            alt={alt ?? name ?? ""}
            fill
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 400px"
            className="object-cover"
            onError={() => setFailedSource(src)}
          />
        ) : (
          // External recipe hosts are fetched by the browser, never an unrestricted proxy.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={src}
            alt={alt ?? name ?? ""}
            className="w-full h-full object-cover"
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setFailedSource(src)}
          />
        )}
      </div>
    );
  }

  const art = illustration(name ?? "");
  return (
    <div
      data-illustration={art}
      style={{ height }}
      className={cn(
        "food-cover w-full overflow-hidden relative flex items-end justify-center",
        rounded && "rounded-thumb",
        className,
      )}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 224 128"
        className="absolute h-full max-w-full p-1"
        fill="var(--color-action)"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <use href={"/kitchen-art.svg#" + art} />
      </svg>
      {showLabel && name && (
        <div className="relative px-2.5 py-1 bg-card/95 rounded-thumb font-sans font-medium text-xs text-ink">
          {name}
        </div>
      )}
    </div>
  );
}
