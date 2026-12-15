"use client";

import { useState, useEffect, useTransition } from "react";
import { ShoppingCart, ExternalLink } from "lucide-react";
import { useGroceryPrices } from "./price-provider";
import { sendToKrogerCart } from "@/app/(app)/shop/actions";
import { bannerCartUrl, bannerDisplayHost } from "@/lib/kroger/banners";
import { amount } from "@/lib/recipes/amount";
import { reviewCart, subtotal, type Line, type Selection } from "@/lib/kroger/package-size";

type Props = {
  lines: Line[];
  from: string;
  store: string;
  isConnected: boolean;
  chain: string | null;
  oauthStatus?: string;
  oauthReason?: string;
};
const money = (cents: number) =>
  (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
export function SendToCart({ lines, isConnected, chain, from, store, oauthStatus, oauthReason }: Props) {
  const { loading, matches } = useGroceryPrices();
  const [message, setMessage] = useState(
    oauthStatus === "error"
      ? oauthReason === "access_denied"
        ? "Kroger connection declined."
        : "Connect to Kroger again to continue."
      : oauthStatus === "connected"
        ? "Connected. Review your products before sending."
        : "",
  );
  const [open, setOpen] = useState(false);
  const [reconnect, setReconnect] = useState(!isConnected);
  const [sent, setSent] = useState(false);
  const [busy, start] = useTransition();
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("kroger")) return;
    url.searchParams.delete("kroger");
    url.searchParams.delete("reason");
    window.history.replaceState(null, "", url.pathname + url.search);
  }, []);
  function connect() {
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- Kroger sign-in uses a full-page redirect.
    window.location.href =
      "/api/kroger/oauth/start?return=" +
      encodeURIComponent(window.location.pathname + window.location.search);
  }
  function send(selected: Selection[]) {
    setMessage("");
    start(async () => {
      try {
        const r = await sendToKrogerCart(selected, from, store);
        if ("ok" in r) {
          setOpen(false);
          setSent(true);
          setMessage(
            "Sent " +
              r.total +
              (r.total === 1 ? " product." : " products.") +
              " Confirm availability and final prices in your cart.",
          );
        } else if ("needsAuth" in r && r.needsAuth) {
          setReconnect(true);
          setMessage("Please reconnect before sending.");
        } else setMessage(r.error || "Couldn’t send the cart.");
      } catch {
        setMessage("Cart status unknown. Check the store’s cart before you try again.");
      }
    });
  }
  const rows = reviewCart(lines, matches);
  return (
    <div className="cart-preview text-sm min-w-0 grid grid-cols-1 gap-2 [overflow-wrap:anywhere]">
      <div className="flex items-center flex-wrap gap-3">
        <button
          className="kitchen-action"
          aria-expanded={open}
          disabled={busy || loading}
          onClick={() => setOpen(!open)}
        >
          <ShoppingCart size={17} />
          {loading
            ? "Finding products…"
            : open
              ? "Close preview"
              : sent
                ? "Review again"
                : "Review Kroger cart"}
        </button>
        {isConnected && (
          <a
            href={bannerCartUrl(chain)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 min-h-11 underline"
          >
            Open {bannerDisplayHost(chain)} cart <ExternalLink size={14} />
          </a>
        )}
      </div>
      {open && (
        <Preview
          key={JSON.stringify(rows)}
          rows={rows}
          reconnect={reconnect}
          busy={busy}
          connect={connect}
          send={send}
        />
      )}
      <p role="status">{message}</p>
    </div>
  );
}

function Preview({
  rows,
  busy,
  reconnect,
  send,
  connect,
}: {
  rows: ReturnType<typeof reviewCart>;
  busy: boolean;
  reconnect: boolean;
  send: (choices: Selection[]) => void;
  connect: () => void;
}) {
  const [include, setInclude] = useState(false);
  const [edits, setEdits] = useState<Record<string, { take: boolean; count: string }>>({});
  const visible = rows.filter((row) => include || !row.line.checked);
  const items = visible.map((row) => ({
    ...row,
    ...(edits[row.line.key] ?? {
      take: !!row.choice && row.packs != null && row.price != null,
      count: String(row.packs ?? 1),
    }),
  }));
  const selected = items.flatMap((r) =>
    r.choice && r.take ? [{ ...r.choice, quantity: Number(r.count) }] : [],
  );
  const invalid = selected.some((r) => !Number.isInteger(r.quantity) || r.quantity < 1 || r.quantity > 99);
  const total = subtotal(selected);
  return (
    <fieldset disabled={busy} className="grid grid-cols-1 min-w-0 gap-3 border-y border-ink-l py-4">
      <p>Check each match, size and package count. Select an uncertain match only after reviewing it.</p>
      {rows.some((row) => row.line.checked) && (
        <label className="flex gap-2 items-center min-h-11">
          <input
            type="checkbox"
            className="size-5 shrink-0"
            checked={include}
            onChange={(e) => setInclude(e.target.checked)}
          />
          Include checked items
        </label>
      )}
      {items.length === 0 && <p>No remaining items.</p>}
      {items.map(({ line, packs, choice, price, take, count }) => (
        <div key={line.key} className="cart-line flex gap-2 items-center pb-3 border-b border-ink-l">
          <label className="flex gap-2 items-center flex-1 min-w-0 break-words min-h-11">
            <input
              type="checkbox"
              className="size-5 shrink-0"
              checked={take}
              disabled={!choice}
              onChange={(e) => setEdits({ ...edits, [line.key]: { take: e.target.checked, count } })}
            />
            <span>
              <strong>
                {amount(line)} {line.name} {line.checked ? "· Checked" : ""}
              </strong>
              <span className="block">
                {choice
                  ? choice.description +
                    " · " +
                    (choice.size ?? "Size unknown") +
                    " · " +
                    (price == null ? "Unpriced" : money(price) + " each")
                  : "No confirmed match · Shop separately"}
              </span>
              {choice && (packs == null || price == null) && (
                <span className="text-accent">
                  Confirm {packs == null ? "package count" : "price"} manually
                </span>
              )}
            </span>
          </label>
          {choice && (
            <label className="w-20 max-w-full shrink-0">
              Packs
              <input
                aria-label={line.name + " packages"}
                type="number"
                className="kitchen-field w-full"
                min={1}
                max={99}
                value={count}
                onChange={(e) => setEdits({ ...edits, [line.key]: { take, count: e.target.value } })}
              />
            </label>
          )}
        </div>
      ))}
      <p role="status">
        {invalid
          ? "Enter 1–99 whole packages per item."
          : total.packages +
            " packages · " +
            money(total.cents) +
            " estimated" +
            (total.missing ? " + " + total.missing + " unpriced" : "") +
            " · " +
            (items.length - selected.length) +
            " items omitted"}
      </p>
      {reconnect ? (
        <button className="kitchen-action" onClick={connect}>
          Connect Kroger to send
        </button>
      ) : (
        <button
          className="kitchen-action kitchen-primary"
          disabled={!selected.length || invalid}
          onClick={() => send(selected)}
        >
          {busy ? "Confirming products…" : "Send " + total.packages + " packages to cart"}
        </button>
      )}
    </fieldset>
  );
}
