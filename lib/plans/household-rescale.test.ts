import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  alreadyScaledFor,
  decideRecipeWrite,
  describeResize,
  notesWithoutMember,
  parseHouseholdChange,
  refineDiffWipesPlan,
  requestExplicitlyClearsPlan,
  rescaleRecipeBatch,
  scaledServings,
  tagsForScaledClone,
} from "./household-rescale.ts";

describe("parseHouseholdChange", () => {
  it("reads the remove-member prompt", () => {
    assert.deepEqual(
      parseHouseholdChange("Ariana was removed from the household"),
      { kind: "removed", name: "Ariana" },
    );
  });

  it("reads the add-member prompt", () => {
    assert.deepEqual(parseHouseholdChange("Sam was added to the household."), {
      kind: "added",
      name: "Sam",
    });
  });

  it("ignores ordinary refine requests", () => {
    assert.equal(
      parseHouseholdChange("Swap Tuesday dinner for something vegetarian"),
      null,
    );
  });
});

describe("rescaleRecipeBatch", () => {
  const ingredients = [
    { name: "chicken thigh", qty: 1, unit: "lb" },
    { name: "olive oil", qty: 2, unit: "tbsp" },
  ];

  it("halves a 2-person batch when one person leaves", () => {
    const batch = rescaleRecipeBatch({
      servings: 4,
      ingredients,
      familyNotes: [
        { member_name: "Ariana", notes: "No onions." },
        { member_name: "Craig", notes: "Extra rice." },
      ],
      previousSize: 2,
      nextSize: 1,
      removedMemberName: "Ariana",
    });
    assert.equal(batch.servings, 2);
    assert.equal(batch.changed, true);
    assert.deepEqual(
      batch.ingredients.map((item) => item.qty),
      [0.5, 1],
    );
    assert.deepEqual(batch.familyNotes, [
      { member_name: "Craig", notes: "Extra rice." },
    ]);
  });

  it("does not shrink a 1-serving recipe below one serving", () => {
    const batch = rescaleRecipeBatch({
      servings: 1,
      ingredients,
      familyNotes: [],
      previousSize: 2,
      nextSize: 1,
      removedMemberName: "Ariana",
    });
    assert.equal(batch.servings, 1);
    assert.equal(batch.changed, false);
    assert.equal(batch.ingredients[0].qty, 1);
  });

  it("doubles the batch when someone joins", () => {
    const batch = rescaleRecipeBatch({
      servings: 2,
      ingredients,
      familyNotes: [],
      previousSize: 1,
      nextSize: 2,
      removedMemberName: null,
    });
    assert.equal(batch.servings, 4);
    assert.deepEqual(
      batch.ingredients.map((item) => item.qty),
      [2, 4],
    );
  });

  it("rounds odd household ratios onto whole servings", () => {
    assert.equal(scaledServings(2, 2, 3), 3);
  });
});

describe("recipe write target", () => {
  it("updates an owned recipe that only the upcoming plan uses", () => {
    assert.equal(
      decideRecipeWrite({
        ownerId: "user",
        userId: "user",
        usedOutsideUpcoming: false,
      }),
      "update",
    );
  });

  it("clones a seed or a recipe a past meal still uses", () => {
    assert.equal(
      decideRecipeWrite({
        ownerId: null,
        userId: "user",
        usedOutsideUpcoming: false,
      }),
      "clone",
    );
    assert.equal(
      decideRecipeWrite({
        ownerId: "user",
        userId: "user",
        usedOutsideUpcoming: true,
      }),
      "clone",
    );
  });

  it("drops the auto-generated tag on a clone so the unique index allows it", () => {
    assert.deepEqual(
      tagsForScaledClone(["dinner", "auto-generated", "household-size:2"], 1),
      ["dinner", "household-size:1"],
    );
  });

  it("recognises a recipe already resized for this household", () => {
    assert.equal(alreadyScaledFor(["dinner", "household-size:1"], 1), true);
    assert.equal(alreadyScaledFor(["dinner", "household-size:2"], 1), false);
  });
});

describe("refine wipe guard", () => {
  it("refuses the diff that deleted the week", () => {
    const decision = refineDiffWipesPlan({
      userRequest: "Ariana was removed from the household",
      removeCount: 21,
      addCount: 0,
    });
    assert.equal(decision.refuse, true);
  });

  it("refuses a week-sized delete that the model did not replace", () => {
    const decision = refineDiffWipesPlan({
      userRequest: "make everything smaller",
      removeCount: 21,
      addCount: 0,
    });
    assert.equal(decision.refuse, true);
  });

  it("allows a real swap and an explicit clear", () => {
    assert.equal(
      refineDiffWipesPlan({
        userRequest: "Swap Tuesday dinner for soup",
        removeCount: 1,
        addCount: 1,
      }).refuse,
      false,
    );
    assert.equal(
      requestExplicitlyClearsPlan("Clear the whole week"),
      true,
    );
    assert.equal(
      refineDiffWipesPlan({
        userRequest: "Clear the whole week",
        removeCount: 21,
        addCount: 0,
      }).refuse,
      false,
    );
  });

  it("does not treat a household removal as a request to clear meals", () => {
    assert.equal(
      requestExplicitlyClearsPlan("Ariana was removed from the household"),
      false,
    );
  });
});

describe("notesWithoutMember", () => {
  it("matches the removed name case-insensitively", () => {
    assert.deepEqual(
      notesWithoutMember(
        [{ member_name: " ariana ", notes: "No onions." }],
        "Ariana",
      ),
      [],
    );
  });
});

describe("describeResize", () => {
  it("says the meals stayed", () => {
    assert.equal(
      describeResize({ mealsKept: 21, recipesScaled: 14, householdSize: 1 }),
      "Kept 21 meals. Resized 14 recipes for 1 person.",
    );
  });
});
