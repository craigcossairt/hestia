"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { H, Body, Btn, Card, Chip } from "@/components/ds";
import { OptionCard } from "@/components/onboarding/option-card";
import { StepDots } from "@/components/onboarding/step-dots";
import { submitOnboarding, type OnboardSubmission } from "./actions";
import type { Activity, Goal, Sex } from "@/lib/types/database";
import { ftInToCm, lbToKg, cmToFtIn, kgToLb } from "@/lib/units";
import { onboardingDraftSchema } from "@/lib/onboarding";

const GOALS: { id: Goal; label: string; description: string }[] = [
  { id: "lose", label: "Lose weight", description: "Sustainable deficit, ~1 lb / week." },
  { id: "build", label: "Build muscle", description: "Modest surplus, high protein." },
  { id: "maintain", label: "Maintain", description: "Hold steady, eat consciously." },
  { id: "energy", label: "Improve energy", description: "Same kcal, smarter timing." },
];

const ACTIVITIES: { id: Activity; label: string; description: string }[] = [
  { id: "sedentary", label: "Sedentary", description: "Desk work, little exercise." },
  { id: "light", label: "Light", description: "1–3 light sessions / week." },
  { id: "moderate", label: "Moderate", description: "3–5 sessions / week." },
  { id: "active", label: "Active", description: "6–7 sessions / week." },
  { id: "very_active", label: "Very active", description: "Twice-daily training." },
];

const DIET_TAGS = [
  "vegetarian",
  "vegan",
  "pescatarian",
  "gluten-free",
  "dairy-free",
  "low-carb",
  "high-protein",
  "no pork",
  "no beef",
  "halal",
  "kosher",
];

interface FormState {
  timezone: string;
  nutrition_tracking: boolean;
  units: "us" | "metric";
  height_cm: number | "";
  weight_kg: number | "";
  allergies: string;
  name: string;
  goal: Goal | null;
  sex: Sex | null;
  age: number | "";
  height_ft: number | "";
  height_in: number | "";
  weight_lb: number | "";
  activity: Activity | null;
  dietary_restrictions: string[];
  schedule: { breakfast: string; lunch: string; dinner: string };
}

const initial: FormState = {
  timezone: "",
  nutrition_tracking: false,
  units: "us",
  height_cm: "",
  weight_kg: "",
  allergies: "",
  name: "",
  goal: null,
  sex: null,
  age: "",
  height_ft: "",
  height_in: 0,
  weight_lb: "",
  activity: null,
  dietary_restrictions: [],
  schedule: { breakfast: "08:00", lunch: "12:30", dinner: "19:00" },
};

export default function OnboardPage() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [form, setForm] = useState<FormState>(initial);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [draftKey, setDraftKey] = useState<string | null>(null);
  const [restored, setRestored] = useState(false);
  const [initializing, setInitializing] = useState(true);
  const tracking = form.nutrition_tracking;
  const visibleSteps = tracking ? [0, 1, 2, 3, 4, 5] : [0, 4, 5];

  useEffect(() => {
    let active = true;
    const supabase = createClient();
    supabase.auth.getUser().then(async ({ data }) => {
      if (!active) return;
      if (!data.user) { setError("Sign in again to continue setup."); return; }
      const key = `hestia:onboarding:${data.user.id}`;
      let hasDraft = false;
      try {
        const stored = sessionStorage.getItem(key);
        if (stored) {
          const draft = JSON.parse(stored);
          const parsed = onboardingDraftSchema.safeParse(draft.form);
          if (draft.version === 1 && parsed.success) {
            setForm(parsed.data);
            const validSteps = parsed.data.nutrition_tracking ? [0, 1, 2, 3, 4, 5] : [0, 4, 5];
            setStep(validSteps.includes(draft.step) ? draft.step : 0);
            setRestored(true);
            hasDraft = true;
          }
        }
      } catch { /* Draft storage is optional. */ }
      if (!hasDraft) {
        const { data: profile, error: profileError } = await supabase.from("profiles").select("name,sex,age,height_cm,weight_kg,activity,goal,nutrition_tracking,timezone,allergies,dietary_restrictions,schedule_json,onboarded_at").eq("id", data.user.id).maybeSingle();
        if (!active) return;
        if (profileError) { setError("Your saved preferences could not be loaded. Reload before continuing."); return; }
        if (profile) {
          const height = profile.height_cm ? cmToFtIn(profile.height_cm) : null;
          setForm({
            ...initial,
            timezone: profile.onboarded_at && profile.timezone ? profile.timezone : Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
            name: profile.name ?? "", sex: profile.sex ?? null, age: profile.age ?? "",
            height_cm: profile.height_cm ?? "", weight_kg: profile.weight_kg ?? "",
            height_ft: height?.ft ?? "", height_in: height?.in ?? 0,
            weight_lb: profile.weight_kg ? kgToLb(profile.weight_kg) : "",
            activity: profile.activity ?? null, goal: profile.goal ?? null,
            nutrition_tracking: profile.onboarded_at ? profile.nutrition_tracking !== false : false,
            allergies: (profile.allergies ?? []).join(", "),
            dietary_restrictions: profile.dietary_restrictions ?? [],
            schedule: { ...initial.schedule, ...(profile.schedule_json ?? {}) },
          });
        }
      }
      setDraftKey(key);
      setInitializing(false);
    }).catch(() => { if (active) setError("Your setup could not be loaded. Reload to try again."); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!draftKey) return;
    try { sessionStorage.setItem(draftKey, JSON.stringify({ version: 1, step, form })); } catch { /* Optional. */ }
  }, [draftKey, step, form]);

  useEffect(() => {
    document.getElementById("onboard-step-title")?.focus();
  }, [step, initializing]);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const canAdvance = (() => {
    switch (step) {
      case 0:
        return form.name.trim().length > 0 && (!tracking || !!form.goal);
      case 1:
        return !!form.sex && Number.isInteger(Number(form.age)) && Number(form.age) >= 13 && Number(form.age) <= 100;
      case 2:
        return form.units === "metric"
          ? Number(form.height_cm) >= 100 && Number(form.height_cm) <= 250 && Number(form.weight_kg) >= 25 && Number(form.weight_kg) <= 300
          : Number(form.height_ft) >= 3 && Number(form.height_ft) <= 8 && Number(form.height_in) >= 0 && Number(form.height_in) <= 11 && Number(form.weight_lb) >= 60 && Number(form.weight_lb) <= 550;
      case 3:
        return !!form.activity;
      case 4:
        return true;
      case 5:
        return true;
      default:
        return false;
    }
  })();

  const submit = () => {
    setError(null);
    if (tracking && (!form.goal || !form.sex || !form.activity || !form.age)) {
      setError("Please complete every step.");
      return;
    }
    const payload: OnboardSubmission = {
      name: form.name.trim(),
      nutrition_tracking: tracking,
      timezone: form.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      goal: tracking ? form.goal : null,
      sex: tracking ? form.sex : null,
      age: tracking ? Number(form.age) : null,
      height_cm: tracking ? (form.units === "metric" ? Number(form.height_cm) : ftInToCm(Number(form.height_ft), Number(form.height_in))) : null,
      weight_kg: tracking ? (form.units === "metric" ? Number(form.weight_kg) : lbToKg(Number(form.weight_lb))) : null,
      activity: tracking ? form.activity : null,
      dietary_restrictions: form.dietary_restrictions,
      allergies: form.allergies.split(",").map((value) => value.trim()).filter(Boolean),
      schedule: form.schedule,
    };
    start(async () => {
      const result = await submitOnboarding(payload);
      if (result?.error) setError(result.error);
      else if (result.next) {
        try { if (draftKey) sessionStorage.removeItem(draftKey); } catch { /* Optional. */ }
        router.push(result.next);
      }
    });
  };

  if (initializing) return <main className="min-h-screen flex items-center justify-center px-6"><p role={error ? "alert" : "status"}>{error ?? "Loading your setup..."}</p></main>;

  return (
    <main className="min-h-screen flex items-center justify-center px-6 py-12">
      <Card className="w-full max-w-md p-8 flex flex-col gap-7">
        <StepDots total={visibleSteps.length} current={visibleSteps.indexOf(step)} />
        {restored ? <Body size="xs" dim>Your setup was restored in this tab.</Body> : null}

        {step === 0 && (
          <Step
            eyebrow="step 1 — your goal"
            title="What brings you to Hestia?"
          >
            <input
              type="text"
              aria-label="Your first name"
              autoComplete="given-name"
              value={form.name}
              onChange={(e) => set("name", e.target.value)}
              placeholder="Your first name"
              className="px-4 py-3 rounded-thumb border border-ink-l bg-card text-ink font-sans text-[14px] outline-none focus:border-accent"
            />
            <div className="flex flex-col gap-2">
              <OptionCard label="Plan meals for my household" description="Start with meals and preferences. Nutrition targets are optional." selected={!tracking} onSelect={() => set("nutrition_tracking", false)} />
              <OptionCard label="Plan meals and track nutrition" description="Add personal details to calculate daily targets." selected={tracking} onSelect={() => set("nutrition_tracking", true)} />
              {tracking && GOALS.map((g) => (
                <OptionCard
                  key={g.id}
                  label={g.label}
                  description={g.description}
                  selected={form.goal === g.id}
                  onSelect={() => set("goal", g.id)}
                />
              ))}
            </div>
          </Step>
        )}

        {step === 1 && (
          <Step eyebrow="step 2 — biology" title="A few basics.">
            <div className="grid grid-cols-2 gap-2">
              {(["male", "female", "other"] as const).map((s) => (
                <OptionCard
                  key={s}
                  label={s[0].toUpperCase() + s.slice(1)}
                  selected={form.sex === s}
                  onSelect={() => set("sex", s)}
                />
              ))}
            </div>
            <NumberField
              label="age"
              value={form.age}
              onChange={(v) => set("age", v)}
              min={13}
              max={100}
              suffix="yrs"
            />
          </Step>
        )}

        {step === 2 && (
          <Step eyebrow="step 3 — body" title="Your starting point.">
            <div className="flex gap-2" role="group" aria-label="Measurement units">
              <Chip interactive variant={form.units === "us" ? "fill" : "default"} onClick={() => set("units", "us")}>US units</Chip>
              <Chip interactive variant={form.units === "metric" ? "fill" : "default"} onClick={() => set("units", "metric")}>Metric</Chip>
            </div>
            {form.units === "metric" ? <>
              <NumberField label="height" value={form.height_cm} onChange={(v) => set("height_cm", v)} min={100} max={250} suffix="cm" />
              <NumberField label="weight" value={form.weight_kg} onChange={(v) => set("weight_kg", v)} min={25} max={300} suffix="kg" />
            </> : <>
            <HeightField
              ft={form.height_ft}
              inches={form.height_in}
              onChange={(ft, inches) => {
                set("height_ft", ft);
                set("height_in", inches);
              }}
            />
            <NumberField
              label="weight"
              value={form.weight_lb}
              onChange={(v) => set("weight_lb", v)}
              min={60}
              max={550}
              suffix="lb"
            />
            </>}
          </Step>
        )}

        {step === 3 && (
          <Step eyebrow="step 4 — activity" title="A typical week of movement?">
            <div className="flex flex-col gap-2">
              {ACTIVITIES.map((a) => (
                <OptionCard
                  key={a.id}
                  label={a.label}
                  description={a.description}
                  selected={form.activity === a.id}
                  onSelect={() => set("activity", a.id)}
                />
              ))}
            </div>
          </Step>
        )}

        {step === 4 && (
          <Step
            eyebrow="your preferences"
            title="Anything Hestia should plan around?"
          >
            <Body size="sm" dim>
              Tap any that apply. Skip if none do.
            </Body>
            <div className="flex flex-wrap gap-2">
              {DIET_TAGS.map((tag) => {
                const on = form.dietary_restrictions.includes(tag);
                return (
                  <Chip
                    key={tag}
                    variant={on ? "fill" : "default"}
                    interactive
                    onClick={() =>
                      set(
                        "dietary_restrictions",
                        on
                          ? form.dietary_restrictions.filter((t) => t !== tag)
                          : [...form.dietary_restrictions, tag],
                      )
                    }
                  >
                    {tag}
                  </Chip>
                );
              })}
            </div>
            <label className="flex flex-col gap-2 text-sm">
              Food allergies (separate with commas)
              <input value={form.allergies} onChange={(event) => set("allergies", event.target.value)} placeholder="Peanuts, shellfish" className="border border-ink-l bg-card rounded-thumb p-3 text-ink" />
            </label>
          </Step>
        )}

        {step === 5 && (
          <Step eyebrow="your schedule" title="When do you usually eat?">
            <TimeField
              label="breakfast"
              value={form.schedule.breakfast}
              onChange={(v) => set("schedule", { ...form.schedule, breakfast: v })}
            />
            <TimeField
              label="lunch"
              value={form.schedule.lunch}
              onChange={(v) => set("schedule", { ...form.schedule, lunch: v })}
            />
            <TimeField
              label="dinner"
              value={form.schedule.dinner}
              onChange={(v) => set("schedule", { ...form.schedule, dinner: v })}
            />
          </Step>
        )}

        {error ? (
          <p role="alert" className="text-sm text-danger">{error}</p>
        ) : null}

        <div className="flex justify-between items-center">
          <Btn
            variant="ghost"
            onClick={() => setStep(visibleSteps[Math.max(0, visibleSteps.indexOf(step) - 1)])}
            disabled={step === 0 || pending}
          >
            ← back
          </Btn>
          {step < 5 ? (
            <Btn
              variant="primary"
              onClick={() => setStep(visibleSteps[visibleSteps.indexOf(step) + 1])}
              disabled={!canAdvance}
            >
              next →
            </Btn>
          ) : (
            <Btn variant="primary" onClick={submit} disabled={!canAdvance || pending}>
              {pending ? "Saving..." : tracking ? "See my target" : "Start planning"}
            </Btn>
          )}
        </div>
      </Card>
    </main>
  );
}

function Step({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <div className="font-mono text-[10.5px] tracking-[1.4px] uppercase font-medium text-ink-3">
          {eyebrow}
        </div>
        <H size="md" as="h1" id="onboard-step-title" tabIndex={-1}>
          {title}
        </H>
      </div>
      {children}
    </div>
  );
}

function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  suffix,
}: {
  label: string;
  value: number | "";
  onChange: (v: number | "") => void;
  min: number;
  max: number;
  suffix?: string;
}) {
  return (
    <label className="flex items-center justify-between gap-3 px-4 py-3 rounded-thumb border border-ink-l bg-card focus-within:border-accent transition-colors">
      <span className="font-mono text-[10.5px] uppercase tracking-[1.4px] text-ink-3">
        {label}
      </span>
      <div className="flex items-baseline gap-2">
        <input
          type="number"
          inputMode="decimal"
          min={min}
          max={max}
          value={value}
          onChange={(e) => {
            const v = e.target.value;
            onChange(v === "" ? "" : Number(v));
          }}
          className="bg-transparent text-ink font-mono text-[18px] outline-none w-24 text-right [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
        />
        {suffix ? (
          <span className="font-mono text-[12px] text-ink-3">{suffix}</span>
        ) : null}
      </div>
    </label>
  );
}

function HeightField({
  ft,
  inches,
  onChange,
}: {
  ft: number | "";
  inches: number | "";
  onChange: (ft: number | "", inches: number | "") => void;
}) {
  return (
    <label className="flex items-center justify-between gap-3 px-4 py-3 rounded-thumb border border-ink-l bg-card focus-within:border-accent transition-colors">
      <span className="font-mono text-[10.5px] uppercase tracking-[1.4px] text-ink-3">
        height
      </span>
      <div className="flex items-baseline gap-2">
        <input
          type="number"
          inputMode="numeric"
          aria-label="Height in feet"
          min={3}
          max={8}
          value={ft}
          onChange={(e) => {
            const v = e.target.value;
            onChange(v === "" ? "" : Number(v), inches);
          }}
          className="bg-transparent text-ink font-mono text-[18px] outline-none w-10 text-right [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
        />
        <span className="font-mono text-[12px] text-ink-3">ft</span>
        <input
          type="number"
          inputMode="numeric"
          aria-label="Additional height in inches"
          min={0}
          max={11}
          value={inches}
          onChange={(e) => {
            const v = e.target.value;
            onChange(ft, v === "" ? "" : Number(v));
          }}
          className="bg-transparent text-ink font-mono text-[18px] outline-none w-10 text-right [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
        />
        <span className="font-mono text-[12px] text-ink-3">in</span>
      </div>
    </label>
  );
}

function TimeField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-3 px-4 py-3 rounded-thumb border border-ink-l bg-card focus-within:border-accent transition-colors">
      <span className="font-mono text-[10.5px] uppercase tracking-[1.4px] text-ink-3">
        {label}
      </span>
      <input
        type="time"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="bg-transparent text-ink font-mono text-[18px] outline-none w-28 text-right"
      />
    </label>
  );
}
