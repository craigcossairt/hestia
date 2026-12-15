// Application types for the household and cookbook migrations.
// Regenerate with `supabase gen types typescript --project-id … > database.ts`
// when possible.

export type Sex = "male" | "female" | "other";
export type Activity = "sedentary" | "light" | "moderate" | "active" | "very_active";
export type Goal = "lose" | "maintain" | "build" | "energy";
export type PantryLocation = "pantry" | "fridge" | "freezer" | "spices";
export type PantrySource = "manual" | "scan" | "receipt" | "bulk";
export type Slot = "breakfast" | "lunch" | "dinner" | "dessert" | "snack" | "beverage";
export type PlanStatus = "planned" | "logged" | "skipped";
export type ThemeMode = "light" | "dark" | "system";
export type AccentPreset = "dusk" | "charcoal" | "terracotta" | "forest" | "ink";

export interface Profile {
  id: string;
  name: string | null;
  sex: Sex | null;
  age: number | null;
  height_cm: number | null;
  weight_kg: number | null;
  activity: Activity | null;
  goal: Goal | null;
  kcal_target: number | null;
  protein_target: number | null;
  carbs_target: number | null;
  fat_target: number | null;
  dietary_restrictions: string[];
  allergies: string[];
  disliked_foods: string[];
  medical_conditions: string[];
  active_programs: string[];
  // Stored as jsonb; shape is FamilyMember[] in lib/family (avoid circular import).
  family_json: unknown[];
  schedule_json: Record<string, unknown>;
  accent_preset: AccentPreset;
  theme_mode: ThemeMode;
  pin_inventory: boolean;
  onboarded_at: string | null;
  created_at: string;
  updated_at: string;
}

export type RecipeOrigin = "manual" | "family" | "paste" | "photo" | "url" | "ai" | "seed" | "import";
export type NutritionSource = "unknown" | "source" | "estimated" | "verified";

export interface Ingredient {
  id?: string;
  raw?: string;
  amount_kind?: "exact" | "range" | "to taste" | "as needed" | "unknown";
  qty_max?: number;
  package_size?: string;
  section?: string;
  name: string;
  qty: number;
  unit: string;
  aisle?: string;
  optional?: boolean;
}

export interface Step {
  id?: string;
  section?: string;
  timer_note?: string;
  text: string;
  timer_sec?: number;
  /** Optional display URL. New attachments are private, stored separately by step ID. */
  photo_url?: string | null;
}

export interface Recipe {
  revision: string;
  flow_json: import("@/lib/recipes/flow").Flow | null;
  origin: RecipeOrigin;
  source_text: string | null;
  recipe_notes: string | null;
  yield_confirmed: boolean;
  nutrition_source: NutritionSource | null;
  tips_json?: string[];
  family_notes_json?: { member_name: string; notes: string }[];
  id: string;
  owner_id: string | null;
  name: string;
  photo_url: string | null;
  source_url: string | null;
  source_image_url: string | null;
  ingredients_json: Ingredient[];
  steps_json: Step[];
  kcal: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  time_min: number | null;
  prep_min: number | null;
  cook_min: number | null;
  servings: number;
  tags: string[];
  created_at: string;
}

export interface PantryItem {
  id: string;
  user_id: string;
  name: string;
  location: PantryLocation;
  qty: number;
  unit: string;
  added_at: string;
  expires_at: string | null;
  photo_url: string | null;
  source: PantrySource;
}

export interface MealPlanEntry {
  id: string;
  user_id: string;
  date: string;
  slot: Slot;
  recipe_id: string | null;
  status: PlanStatus;
  is_leftover_of: string | null;
  batch_servings?: number | null;
  portions_today?: number | null;
  cook_label?: string | null;
  servings_used: number;
  created_at: string;
}

export interface MealLog {
  id: string;
  user_id: string;
  logged_at: string;
  recipe_id: string | null;
  custom_name: string | null;
  slot: Slot | null;
  family_member_id: string | null;
  kcal: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
}

export interface Insight {
  id: string;
  user_id: string;
  kind: string;
  body: string;
  created_at: string;
  dismissed_at: string | null;
}

export interface RecipeRating {
  user_id: string;
  recipe_id: string;
  rating: number;
  notes: string | null;
  updated_at: string;
}

export interface SavedRecipe {
  user_id: string;
  recipe_id: string;
  saved_at: string;
}

export interface GroceryOverride {
  user_id: string;
  item_key: string;
  checked: boolean;
  custom_qty: string | null;
  updated_at: string;
}
