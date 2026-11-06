import { z } from "zod";

export const onboardingSchema = z.object({
  name: z.string().trim().min(1).max(100),
  nutrition_tracking: z.boolean(),
  timezone: z.string().max(100).refine((value) => {
    try { new Intl.DateTimeFormat("en", { timeZone: value }); return true; } catch { return false; }
  }, "Choose a valid time zone."),
  sex: z.enum(["male", "female", "other"]).nullable(),
  age: z.number().int().min(13).max(100).nullable(),
  height_cm: z.number().min(100).max(250).nullable(),
  weight_kg: z.number().min(25).max(300).nullable(),
  activity: z.enum(["sedentary", "light", "moderate", "active", "very_active"]).nullable(),
  goal: z.enum(["lose", "maintain", "build", "energy"]).nullable(),
  dietary_restrictions: z.array(z.string().trim().min(1).max(100)).max(30),
  allergies: z.array(z.string().trim().min(1).max(100)).max(30),
  schedule: z.object({ breakfast: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), lunch: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), dinner: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) }),
}).superRefine((value, context) => {
  if (!value.nutrition_tracking) return;
  for (const field of ["sex", "age", "height_cm", "weight_kg", "activity", "goal"] as const) {
    if (value[field] == null) context.addIssue({ code: "custom", path: [field], message: "Complete your nutrition details or choose planning only." });
  }
});

export type OnboardSubmission = z.infer<typeof onboardingSchema>;

const draftNumber = z.union([z.number().finite(), z.literal("")]);
export const onboardingDraftSchema = z.object({
  timezone: z.string().max(100).default(""),
  name: z.string().max(100), nutrition_tracking: z.boolean(), units: z.enum(["us", "metric"]),
  height_cm: draftNumber, weight_kg: draftNumber, height_ft: draftNumber, height_in: draftNumber, weight_lb: draftNumber, age: draftNumber,
  goal: z.enum(["lose", "maintain", "build", "energy"]).nullable(),
  sex: z.enum(["male", "female", "other"]).nullable(),
  activity: z.enum(["sedentary", "light", "moderate", "active", "very_active"]).nullable(),
  allergies: z.string().max(3000), dietary_restrictions: z.array(z.string().max(100)).max(30),
  schedule: z.object({ breakfast: z.string().max(5), lunch: z.string().max(5), dinner: z.string().max(5) }),
});
