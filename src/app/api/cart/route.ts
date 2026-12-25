import { cookingNote } from "@/lib/cooking-note";
import { z } from "zod";
import { addToCart, clearCart, getCart, MAX_QUANTITY, updateCartItem } from "@/lib/cart";
import { handle, readJson, requireUser } from "@/lib/http";

const addInput = z.object({
  dish_id: z.string(),
  quantity: z.number().int().min(1).max(MAX_QUANTITY).default(1),
  cooking_note: cookingNote.optional(),
  replace_cart: z.boolean().default(false),
});
const updateInput = z.object({ dish_id: z.string(), quantity: z.number().int().min(0).max(MAX_QUANTITY).optional(), cooking_note: cookingNote.optional() });

export const GET = handle(async (request) => getCart(await requireUser(request)));

export const POST = handle(async (request) => {
  const user = await requireUser(request);
  const { dish_id, quantity, cooking_note, replace_cart } = await readJson(request, addInput);
  return addToCart(user, dish_id, quantity, { replaceCart: replace_cart, cookingNote: cooking_note });
});

export const PATCH = handle(async (request) => {
  const user = await requireUser(request);
  const { dish_id, ...changes } = await readJson(request, updateInput);
  return updateCartItem(user, dish_id, changes);
});

export const DELETE = handle(async (request) => clearCart(await requireUser(request)));
