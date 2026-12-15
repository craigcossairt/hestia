"use server";

import { createClient } from "@/lib/supabase/server";
import { computeTargets } from "@/lib/ai/targets";
import { onboardingSchema, type OnboardSubmission } from "@/lib/onboarding";
import { revalidatePath } from "next/cache";
export type { OnboardSubmission } from "@/lib/onboarding";

export async function submitOnboarding(input: OnboardSubmission) {
  const parsed = onboardingSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check your details." };
  const submission = parsed.data;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Sign in again to finish setup." };

  const targets = submission.nutrition_tracking ? computeTargets({
    sex: submission.sex!, age: submission.age!, height_cm: submission.height_cm!,
    weight_kg: submission.weight_kg!, activity: submission.activity!, goal: submission.goal!,
  }) : null;
  const { error } = await supabase.from("profiles").update({
    name: submission.name,
    nutrition_tracking: submission.nutrition_tracking,
    timezone: submission.timezone,
    sex: submission.sex, age: submission.age, height_cm: submission.height_cm,
    weight_kg: submission.weight_kg, activity: submission.activity, goal: submission.goal,
    kcal_target: targets?.kcal ?? null, protein_target: targets?.protein_g ?? null,
    carbs_target: targets?.carbs_g ?? null, fat_target: targets?.fat_g ?? null,
    dietary_restrictions: submission.dietary_restrictions,
    allergies: submission.allergies,
    schedule_json: submission.schedule,
    onboarded_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  }).eq("id", user.id).select("id").single();
  if (error) return { error: "Your setup could not be saved. Please try again." };
  revalidatePath("/today");
  revalidatePath("/me");
  return { next: targets ? "/result" : "/today" };
}
