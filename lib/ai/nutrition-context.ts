interface NutritionProfile {
  nutrition_tracking?: boolean | null;
  goal?: string | null;
  kcal_target?: number | null;
  protein_target?: number | null;
  carbs_target?: number | null;
  fat_target?: number | null;
}

/** Turning tracking off must also remove retained targets from AI context. */
export function nutritionContext(profile: NutritionProfile | null | undefined) {
  const enabled = profile?.nutrition_tracking !== false;
  return {
    nutrition_tracking: enabled,
    goal: enabled ? profile?.goal ?? null : null,
    kcal_target: enabled ? profile?.kcal_target ?? null : null,
    protein_target: enabled ? profile?.protein_target ?? null : null,
    carbs_target: enabled ? profile?.carbs_target ?? null : null,
    fat_target: enabled ? profile?.fat_target ?? null : null,
  };
}
