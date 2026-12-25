import { z } from "zod";

export const cookingNote = z.string().trim().max(200).transform((note) => note.replace(/\s+/gu, " "))
  .describe("Kitchen request for this dish, up to 200 characters. Empty string clears it. Never overrides safety restrictions.");
