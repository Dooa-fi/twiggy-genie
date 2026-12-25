import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { users, type Diet, type User } from "@/db/schema";
import { lockUser } from "./cart";
import { AppError } from "./errors";
import { areaOf, findCity, locate, type City } from "./geo";
import { normalizeAllergens } from "./guardrails";

const DIET_ALIASES: Record<string, Diet> = {
  vegetarian: "veg", "non-veg": "nonveg", non_veg: "nonveg", "non veg": "nonveg", "non-vegetarian": "nonveg", egg: "eggetarian",
};

const diet = z.string()
  .transform((value) => DIET_ALIASES[value.trim().toLowerCase()] ?? value.trim().toLowerCase())
  // "vegan" is refused on purpose: calling it "veg" would let dairy through.
  .pipe(z.enum(["veg", "jain", "eggetarian", "nonveg"]));

const city = z.string().transform((value, ctx) => {
  const found = findCity(value);
  if (!found) ctx.addIssue({ code: "custom", message: "We deliver in Bengaluru, Mumbai, Delhi, Hyderabad, Chennai and Pune." });
  return found!;
});

const allergens = z.array(z.string().max(40)).max(20).transform(normalizeAllergens);
const budget = z.number().int().positive().max(100_000).nullable();

export const signupInput = z.object({
  name: z.string().trim().min(1).max(60),
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password: z.string().min(8, "Use at least 8 characters.").max(72),
  diet,
  allergens: allergens.default([]),
  budget: budget.default(null),
  city,
  area: z.string().optional(),
  address: z.string().trim().min(3, "Add your flat and street.").max(200),
});

export const profileInput = signupInput.omit({ email: true, password: true, allergens: true, budget: true })
  .extend({ allergens, budget }).partial();

export const evalProfileInput = z.object({
  diet: diet.default("nonveg"),
  allergens: z.preprocess((value) => value ?? [], allergens),
  city: city.default("Bengaluru"),
  budget: budget.optional(),
});

/** Swaps the chosen area for its coordinates, which is what delivery times are worked out from. */
export function withLocation<Input extends { city: City; area?: string }>({ area, ...profile }: Input) {
  const { lat, lng } = locate(profile.city, area);
  return { ...profile, lat, lng };
}

export async function findUser(userId: string): Promise<User | null> {
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  return user ?? null;
}

export async function loadUser(userId: string): Promise<User> {
  const user = await findUser(userId);
  if (!user) throw new AppError("UNAUTHORIZED", "This account no longer exists.", 401);
  return user;
}

/** A fresh throwaway user for automated tests. */
export async function createEvalUser(input: z.infer<typeof evalProfileInput>): Promise<User> {
  const { area, lat, lng } = locate(input.city);
  const [user] = await db.insert(users).values({
    email: `eval-${randomUUID()}@eval.twiggy.test`,
    name: "Eval user",
    diet: input.diet,
    allergens: input.allergens,
    budget: input.budget ?? null,
    city: input.city,
    address: `1 Test Street, ${area}`,
    lat,
    lng,
  }).returning();
  return user;
}

export async function updateProfile(user: User, input: z.infer<typeof profileInput>): Promise<User> {
  const { area, ...changes } = input;
  // Saving the form without picking a new city or area must keep the saved location.
  const newCity = changes.city && changes.city !== user.city;
  const moved = newCity || area ? locate(changes.city ?? findCity(user.city)!, area) : null;
  const point = moved ? { lat: moved.lat, lng: moved.lng } : {};
  const [updated] = await db.update(users).set({ ...changes, ...point, name: changes.name ?? user.name })
    .where(eq(users.id, user.id)).returning();
  return updated;
}

/** Agents may add an allergen but never remove one, so a tricked agent can only make things safer. */
export async function addAllergens(userId: string, names: string[]): Promise<User> {
  return db.transaction(async (tx) => {
    const current = await lockUser(tx, userId);
    const allergens = normalizeAllergens([...current.allergens, ...names]);
    const [updated] = await tx.update(users).set({ allergens }).where(eq(users.id, userId)).returning();
    return updated;
  });
}

export function publicProfile(user: User) {
  const { id, email, name, diet, allergens, budget, city, address } = user;
  return { id, email, name, diet, allergens, budget, city, area: areaOf(user), address };
}
