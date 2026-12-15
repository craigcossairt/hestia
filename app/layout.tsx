import { Measurements } from "@/components/shell/measurements";
import type { Metadata, Viewport } from "next";
import { Fraunces, Inter, JetBrains_Mono } from "next/font/google";
import { ServiceWorkerRegister } from "@/components/sw-register";
import { getAppearance } from "@/lib/supabase/viewer";
import { isSupabaseConfigured } from "@/lib/supabase/server";
import "./globals.css";
import { OfflineIdentity } from "@/components/shell/offline-identity";

const fraunces = Fraunces({
  variable: "--font-fraunces",
  subsets: ["latin"],
  axes: ["opsz", "SOFT"],
  display: "swap",
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Hestia",
  description: "A family recipe book, flexible meal planner and shopping list.",
  applicationName: "Hestia",
  appleWebApp: {
    capable: true,
    title: "Hestia",
    statusBarStyle: "default",
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "32x32" },
      { url: "/icon.png", type: "image/png", sizes: "256x256" },
    ],
    apple: { url: "/apple-icon.png", sizes: "180x180" },
  },
  formatDetection: { telephone: false },
};

export async function generateViewport(): Promise<Viewport> {
  const mode = isSupabaseConfigured() ? (await getAppearance().catch(() => null))?.profile?.theme_mode : null;
  return {
    themeColor:
      mode === "light"
        ? "#fff8f2"
        : mode === "dark"
          ? "#242226"
          : [
              { media: "(prefers-color-scheme: light)", color: "#fff8f2" },
              { media: "(prefers-color-scheme: dark)", color: "#242226" },
            ],
    width: "device-width",
    initialScale: 1,
    viewportFit: "cover",
  };
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Read appearance preferences from the signed-in user's profile so the
  // theme is correct on the very first paint (no flash on page change).
  let userId: string | null | undefined;
  let theme = "system";
  let accent: string | null = null;
  if (isSupabaseConfigured()) {
    try {
      const { user, profile: data, knownIdentity } = await getAppearance();
      if (knownIdentity) userId = user?.id ?? null;
      if (user) {
        theme = data?.theme_mode ?? "system";
        accent = data?.accent_preset ?? "dusk";
      }
    } catch {
      // Pre-onboarding or unauthenticated — defaults are fine.
    }
  }

  return (
    <html
      lang="en"
      className={`${fraunces.variable} ${inter.variable} ${jetbrainsMono.variable}`}
      data-theme={theme}
      data-accent={accent ?? "dusk"}
    >
      <body className="bg-paper text-ink-2 min-h-full">
        {children}
        {userId !== undefined && <OfflineIdentity userId={userId} />}
        <ServiceWorkerRegister />
        {userId && <Measurements />}
      </body>
    </html>
  );
}
