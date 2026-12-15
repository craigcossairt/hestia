import { z } from "zod";

export const sourcePhoto = z
  .string()
  .max(800000)
  .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/);
const label = z.string().max(300);
const reference = z.string().min(1).max(90).optional();
const text = z.string().max(10000);
export const webUrl = z
  .string()
  .max(5000)
  .url()
  .refine((s) => /^https?:\/\//i.test(s), "Use a web link.");
const nutrient = z.number().int().min(0).max(100000).nullable();
export const lineSchema = z.object({
  id: reference,
  name: z.string().max(1500),
  raw: z.string().max(2000).optional(),
  unit: label,
  qty: z.number().nonnegative().max(1e8),
  amount_kind: z.enum(["exact", "range", "to taste", "as needed", "unknown"]).optional(),
  qty_max: z.number().positive().max(1e8).optional(),
  package_size: label.optional(),
  section: label.optional(),
  optional: z.boolean().optional(),
  aisle: label.optional(),
});
export const instructionSchema = z.object({
  id: reference,
  text,
  section: label.optional(),
  timer_sec: z.number().int().min(0).max(604800).optional(),
  timer_note: label.optional(),
});
export const captureSchema = z.object({
  name: label,
  origin: z.enum(["manual", "family", "paste", "photo", "url", "ai", "seed", "import"]),
  source_url: z.string().max(5000),
  source_text: z.string().max(150000),
  original_photo: sourcePhoto.optional(),
  image_url: webUrl.nullable().optional(),
  yield_text: label.optional(),
  ingredients: z.array(lineSchema).max(300),
  steps: z.array(instructionSchema).max(150),
  tags: z.array(label).max(50),
  tips: z.array(text).max(100).optional(),
  servings: z.number().int().min(1).max(100).nullable(),
  time_min: nutrient,
  prep_min: nutrient,
  cook_min: nutrient,
  kcal: nutrient,
  protein: nutrient,
  carbs: nutrient,
  fat: nutrient,
  nutrition_source: z.enum(["unknown", "source", "estimated", "verified"]),
  family_modifications: z
    .array(z.object({ member_name: label, notes: text }))
    .max(100)
    .optional(),
});
