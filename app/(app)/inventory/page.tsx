import { Leftovers } from "@/components/pantry/leftovers";
import type { Leftover } from "@/lib/plans/leftovers";
import { canonicalize } from "@/lib/grocery/units";
import Link from "next/link";
import { dateInTimeZone, normalizeTimeZone } from "@/lib/dates";
import { H, Body, Label } from "@/components/ds";
import { getViewer } from "@/lib/supabase/viewer";
import { PantryTabs } from "@/components/pantry/pantry-tabs";
import { PantryItemCard } from "@/components/pantry/pantry-item-card";
import { AddPantryFab } from "@/components/pantry/add-pantry-fab";
import type { PantryLocation } from "@/lib/types/database";

const VALID_LOCATIONS: PantryLocation[] = ["pantry", "fridge", "freezer", "spices"];

interface PageProps {
  searchParams: Promise<{ loc?: string; item?: string }>;
}

export default async function InventoryPage({ searchParams }: PageProps) {
  const { supabase, user } = await getViewer();
  const { loc: rawLoc, item } = await searchParams;
  const loc = (VALID_LOCATIONS.includes(rawLoc as PantryLocation) ? rawLoc : "pantry") as PantryLocation;

  const filter = item ? canonicalize(item, "each", 1).name : "";
  let batches: Leftover[] = [];
  let timeZone = "UTC";
  let items: Array<{
    id: string;
    name: string;
    qty: number;
    unit: string;
    location: PantryLocation;
    package_size: string | null;
    expires_at: string | null;
    photo_url: string | null;
  }> = [];
  if (user) {
    const query = supabase
      .from("pantry_items")
      .select("id,name,qty,unit,package_size,location,expires_at,photo_url")
      .eq("user_id", user.id)
      .order("added_at", { ascending: false });
    const [profile, stock, cooked] = await Promise.all([
      supabase.from("profiles").select("timezone").eq("id", user.id).single(),
      filter ? query : query.eq("location", loc),
      supabase.rpc("available_batches"),
    ]);
    if (stock.error || profile.error || cooked.error)
      throw new Error("Could not load your inventory. Please retry.");
    timeZone = normalizeTimeZone(profile.data.timezone);
    batches = cooked.data ?? [];
    items = (stock.data ?? []).filter(
      (i) => !filter || canonicalize(i.name, i.unit, i.qty).name.includes(filter),
    );
  }

  return (
    <div className="px-4 md:px-10 py-6 md:py-9 max-w-6xl mx-auto flex flex-col gap-6 relative">
      <header className="flex flex-col gap-2">
        <Label>kitchen</Label>
        <H size="xl" as="h1">
          Inventory
        </H>
        <Body size="lg" dim>
          {items.length} {items.length === 1 ? "item" : "items"}{" "}
          {filter ? "matching “" + filter + "” across all locations" : "in " + loc}.
        </Body>
      </header>

      <form className="flex flex-wrap gap-2 items-center" method="get">
        <input
          type="search"
          defaultValue={item}
          aria-label="Search all inventory"
          name="item"
          className="kitchen-field min-w-0 flex-1"
          placeholder="Find in all locations"
        />
        <button className="kitchen-action">Find</button>
        <Link href="/me#staples" className="text-sm underline p-2">
          Edit staples
        </Link>
      </form>
      <PantryTabs />
      {!filter && (
        <Leftovers batches={batches} today={dateInTimeZone(new Date(), timeZone)} zone={timeZone} />
      )}

      {items.length === 0 ? (
        <div className="rounded-card border border-dashed border-ink-l p-10 text-center">
          <Body dim>
            Nothing here yet. Tap + to add manually, paste a list, scan a barcode, or upload a receipt.
          </Body>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {items.map((it) => (
            <PantryItemCard
              key={[it.id, it.qty, it.unit, it.package_size, it.expires_at].join("/")}
              location={it.location}
              pack={it.package_size}
              today={dateInTimeZone(new Date(), timeZone)}
              id={it.id}
              name={it.name}
              qty={it.qty}
              unit={it.unit}
              expiresAt={it.expires_at}
              photoUrl={it.photo_url}
              timeZone={timeZone}
            />
          ))}
        </div>
      )}

      <AddPantryFab defaultLocation={loc} />
    </div>
  );
}
