import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";

export function isPublicAddress(address: string): boolean {
  if (isIP(address) === 4) {
    const [a, b, c] = address.split(".").map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || b === 0 || (b === 2))) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113));
  }
  // Permit native global unicast only: excludes mapped IPv4, ULA, link-local,
  // loopback, multicast, transition tunnels and documentation networks.
  if (isIP(address) === 6) {
    const lower = address.toLowerCase();
    const first = parseInt(lower.split(":")[0], 16);
    return first >= 0x2000 && first <= 0x3fff &&
      !/^2001:(?:0:|db8:|10:|20:)/.test(lower) && !lower.startsWith("2002:");
  }
  return false;
}

export function validatePublicUrl(input: string): URL {
  const url = new URL(input);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
      (url.port && !["80", "443"].includes(url.port))) throw new Error("Only public HTTP(S) recipe URLs are supported.");
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase().replace(/\.$/, "");
  if (!host.includes(".") && !isIP(host) || /(?:^|\.)(?:localhost|local|internal|home|test|invalid)$/.test(host) ||
      (isIP(host) && !isPublicAddress(host))) throw new Error("Private network URLs are not supported.");
  return url;
}

/** Resolves each redirect, rejects private addresses, and pins the checked IP
 * for the connection (preventing a second DNS lookup / rebinding). */
export async function safeFetchUrl(input: string, options: {
  method?: "GET" | "HEAD"; timeoutMs?: number; maxBytes?: number;
  contentTypes?: string[]; headers?: Record<string, string>;
} = {}): Promise<{ ok: boolean; status: number; headers: Headers; url: string; bytes: () => Buffer; text: () => Promise<string> }> {
  const deadline = Date.now() + (options.timeoutMs ?? 10_000);
  const maxBytes = options.maxBytes ?? 2_000_000;
  let current = input;
  for (let redirect = 0; redirect <= 4; redirect++) {
    const url = validatePublicUrl(current);
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error("Recipe URL timed out.");
    let dnsTimer: ReturnType<typeof setTimeout> | undefined;
    const addresses = await Promise.race([
      lookup(host, { all: true }),
      new Promise<never>((_, reject) => { dnsTimer = setTimeout(() => reject(new Error("Recipe URL timed out.")), remaining); }),
    ]).finally(() => clearTimeout(dnsTimer));
    if (!addresses.length || addresses.some(({ address }) => !isPublicAddress(address))) throw new Error("Private network URLs are not supported.");
    const result = await new Promise<{ status: number; headers: Headers; body: Buffer }>((resolve, reject) => {
      const request = url.protocol === "https:" ? httpsRequest : httpRequest;
      const req = request({
        protocol: url.protocol, hostname: addresses[0].address, family: addresses[0].family,
        port: url.port || undefined, servername: isIP(host) ? undefined : host,
        path: url.pathname + url.search, method: options.method ?? "GET",
        headers: { "User-Agent": "HestiaBot/1.0", "Accept-Encoding": "identity", ...options.headers, Host: url.host },
      }, (res) => {
        const headers = new Headers();
        for (const [key, value] of Object.entries(res.headers)) if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(", ") : value);
        const status = res.statusCode ?? 502;
        if ([301, 302, 303, 307, 308].includes(status) || options.method === "HEAD") {
          res.destroy(); resolve({ status, headers, body: Buffer.alloc(0) }); return;
        }
        if (Number(headers.get("content-length") ?? 0) > maxBytes) { res.destroy(); reject(new Error("Recipe page is too large.")); return; }
        if (status >= 200 && status < 300 && options.contentTypes && !options.contentTypes.some((type) => (headers.get("content-type") ?? "").toLowerCase().startsWith(type))) {
          res.destroy(); reject(new Error("The URL did not return a supported content type.")); return;
        }
        const chunks: Buffer[] = []; let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBytes) { res.destroy(new Error("Recipe page is too large.")); return; }
          chunks.push(chunk);
        });
        res.on("error", reject);
        res.on("end", () => resolve({ status, headers, body: Buffer.concat(chunks) }));
      });
      const timer = setTimeout(() => req.destroy(new Error("Recipe URL timed out.")), Math.max(1, deadline - Date.now()));
      req.on("close", () => clearTimeout(timer));
      req.on("error", reject); req.end();
    });
    if ([301, 302, 303, 307, 308].includes(result.status)) {
      const location = result.headers.get("location");
      if (!location || redirect === 4) throw new Error("Too many recipe URL redirects.");
      current = new URL(location, url).toString(); continue;
    }
    return { ok: result.status >= 200 && result.status < 300, status: result.status, headers: result.headers, url: url.toString(), bytes:()=>result.body, text: async () => result.body.toString("utf8") };
  }
  throw new Error("Too many recipe URL redirects.");
}
