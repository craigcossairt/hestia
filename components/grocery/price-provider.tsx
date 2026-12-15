"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { getGroceryPrices } from "@/app/(app)/shop/actions";
import { reviewCart,type Line } from "@/lib/kroger/package-size";
import type { KrogerProductMatch } from "@/lib/kroger/products";

type PriceState = { matches: Record<string, KrogerProductMatch | null>; loading: boolean; error: string | null; retry: () => void; lines: Line[] };
const Prices = createContext<PriceState>({ matches: {}, loading: false, error: null, retry: () => {}, lines: [] });
export function useGroceryPrices() { return useContext(Prices); }
export function GroceryPriceProvider({ lines, enabled, bypassCache, children }: { lines: Line[]; enabled: boolean; bypassCache: boolean; children: React.ReactNode }) {
  const key = JSON.stringify(lines.map((line) => line.name));
  const [state, setState] = useState<{ key: string; matches: PriceState["matches"]; error: string | null; loading: boolean }>({ key, matches: {}, error: null, loading: enabled });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void getGroceryPrices(JSON.parse(key) as string[], bypassCache || attempt > 0).then((result) => {
      if (!cancelled) setState({ key, matches: result.prices ?? {}, error: result.error ?? null, loading: false });
    }).catch(() => { if (!cancelled) setState({ key, matches: {}, error: "Prices could not load. Retry when connected.", loading: false }); });
    return () => { cancelled = true; };
  }, [key, enabled, bypassCache, attempt]);
  const value = useMemo(() => ({ matches: state.key === key ? state.matches : {}, loading: enabled && (state.loading || state.key !== key), error: state.error, retry, lines }), [state, key, enabled, retry, lines]);
  return <Prices.Provider value={value}>{children}</Prices.Provider>;
}
export function GroceryPriceSummary() {
  const { matches, lines, loading, error, retry } = useGroceryPrices();
  if (loading) return <span role="status"> · Finding prices…</span>;
  const remaining=lines.filter(l=>!l.checked);
  const priced=reviewCart(remaining,matches).filter(row=>row.price!=null&&row.packs!=null);
  const cents=priced.reduce((sum,row)=>sum+row.price!*row.packs!,0);
  if(!remaining.length)return null;
  return <span role="status"> · {priced.length?"Est. "+(cents/100).toLocaleString("en-US",{style:"currency",currency:"USD"})+" for "+priced.length+" of "+remaining.length+" remaining":"No reliable estimate yet"}
    {error&&<span> · {error}</span>}
    {(error||priced.length<remaining.length)&&<button type="button" className="underline ml-2 text-sm min-h-11" onClick={retry}>Retry prices</button>}
  </span>;
}
