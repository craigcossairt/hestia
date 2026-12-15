"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { Body, Btn, Card, Label } from "@/components/ds";
import { updateHouseholdPreferences } from "@/app/(app)/me/actions";

export function HouseholdPreferences({ timeZone, nutritionTracking }: { timeZone: string; nutritionTracking: boolean }) {
  const [zone, setZone] = useState(timeZone);
  const [tracking, setTracking] = useState(nutritionTracking);
  const [status, setStatus] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return <Card className="p-6 flex flex-col gap-4">
    <Label accent>Household preferences</Label>
    <label className="flex flex-col gap-2 text-sm">Timezone for plans and meal logs
      <input value={zone} onChange={(event) => setZone(event.target.value)} placeholder="America/Denver"
        className="border border-ink-l rounded-thumb p-3 bg-card text-ink" />
    </label>
    <Btn type="button" variant="ghost" onClick={() => setZone(Intl.DateTimeFormat().resolvedOptions().timeZone)}>Use this device&apos;s timezone</Btn>
    <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={tracking} onChange={(event) => setTracking(event.target.checked)} />Show nutrition targets and trends</label>
    <Body size="sm" dim>Meal planning works without body measurements. To compute targets, fill in your profile below and choose Recompute.</Body>
    {!tracking && <Link href="/onboard" className="text-sm text-accent underline">Resume guided nutrition setup</Link>}
    <Btn disabled={pending} onClick={() => start(async () => {
      setStatus(null);
      try { const result = await updateHouseholdPreferences({ timezone: zone, nutrition_tracking: tracking }); setStatus(result.error ?? "Saved."); }
      catch { setStatus("Could not save. Please retry."); }
    })}>{pending ? "Saving..." : "Save preferences"}</Btn>
    {status && <Body role="status" size="sm">{status}</Body>}
  </Card>;
}
