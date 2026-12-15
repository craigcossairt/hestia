import assert from "node:assert/strict";
import { test } from "node:test";
import { onboardingSchema } from "./onboarding.ts";
const planning = { name: "Alex", nutrition_tracking: false, timezone: "America/Denver", sex: null, age: null, height_cm: null, weight_kg: null, activity: null, goal: null, dietary_restrictions: [], allergies: [], schedule: { breakfast: "08:00", lunch: "12:00", dinner: "18:00" } };
test("planning-only setup does not require personal measurements", () => assert.equal(onboardingSchema.safeParse(planning).success, true));
test("nutrition requires complete valid measurements", () => {
  assert.equal(onboardingSchema.safeParse({ ...planning, nutrition_tracking: true }).success, false);
  assert.equal(onboardingSchema.safeParse({ ...planning, nutrition_tracking: true, sex: "female", age: 30, height_cm: 170, weight_kg: 65, activity: "light", goal: "maintain" }).success, true);
});
test("invalid times, zones and infinite numbers are rejected", () => {
  assert.equal(onboardingSchema.safeParse({ ...planning, timezone: "wrong" }).success, false);
  assert.equal(onboardingSchema.safeParse({ ...planning, weight_kg: Infinity }).success, false);
  assert.equal(onboardingSchema.safeParse({ ...planning, schedule: { ...planning.schedule, dinner: "25:00" } }).success, false);
});
