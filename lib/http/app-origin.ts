type OriginRequest = {
  headers: Headers;
  nextUrl: Pick<URL, "hostname" | "port" | "origin" | "protocol">;
};

// NextURL turns loopback addresses into "localhost". The browser keeps the
// literal address in Origin, including when an offline shopping list syncs.
export function appOrigin({ headers, nextUrl }: OriginRequest): string {
  const host = headers.get("host")?.toLowerCase();
  const appUrl = URL.parse(process.env.NEXT_PUBLIC_APP_URL ?? "");
  if (appUrl && appUrl.host === host && ["http:", "https:"].includes(appUrl.protocol)) {
    return appUrl.origin;
  }

  if (nextUrl.hostname === "localhost") {
    const port = nextUrl.port ? ":" + nextUrl.port : "";
    if (host === "127.0.0.1" + port || host === "[::1]" + port) {
      return nextUrl.protocol + "//" + host;
    }
  }
  return nextUrl.origin;
}
