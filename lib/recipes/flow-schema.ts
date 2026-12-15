import { z } from "zod";

const reference = z.string().trim().min(1).max(90);
export const flowSchema = z.object({
  version: z.literal(1),
  reviewed: z.boolean(),
  nodes: z
    .array(
      z.object({
        id: reference,
        title: z.string().trim().max(100),
        result: z.string().trim().max(140),
        inputs: z.array(reference).max(150),
        after: z.array(reference).max(150),
        minutes: z.number().finite().positive().max(10080).optional(),
        equipment: z.string().trim().max(100).optional(),
        unattended: z.boolean().optional(),
        uses: z
          .array(
            z.object({
              ingredientId: reference,
              kind: z.enum(["all", "quantity", "fraction", "remaining", "phrase"]),
              value: z.number().finite().min(0).max(1000000).optional(),
              phrase: z.string().trim().max(200).optional(),
              literal: z.string().trim().max(160).optional(),
            }),
          )
          .max(300),
      }),
    )
    .max(150),
});
