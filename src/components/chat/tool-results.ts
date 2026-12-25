import type { DynamicToolUIPart } from "ai";
import { rupees } from "@/lib/money";

/* eslint-disable @typescript-eslint/no-explicit-any -- tool inputs and outputs are display-only JSON */

type ToolError = { code: string; message: string; total?: number };
type ToolResult = { data?: any; error?: ToolError };

/** MCP results carry JSON in `structuredContent`, or an error as text. */
export function readToolResult(part: DynamicToolUIPart): ToolResult {
  if (part.state === "output-error") return { error: { code: "FAILED", message: part.errorText } };
  if (part.state !== "output-available") return {};
  const output = part.output as { isError?: boolean; structuredContent?: any; content?: { text?: string }[] };
  if (!output.isError) return { data: output.structuredContent };
  const text = output.content?.[0]?.text ?? "";
  try {
    return { error: JSON.parse(text).error };
  } catch {
    return { error: { code: "FAILED", message: text } };
  }
}

function searchLimits(input: any): string {
  return [
    input.max_price && `under ${rupees(input.max_price)}`,
    input.max_eta_minutes && `within ${input.max_eta_minutes} min`,
    input.min_spice && "spicy",
    input.max_spice !== undefined && "mild",
    input.min_rating && `rated ${input.min_rating}+`,
    input.exclude_allergens?.length && `without ${input.exclude_allergens.join(", ")}`,
    input.sort_by && `${input.sort_by.replace("_", " ")} first`,
  ].filter(Boolean).map((limit) => `, ${limit}`).join("");
}

/** What a tool is doing while it runs, and what it did once it has finished. */
function describe(name: string, input: any, data: any): [doing: string, done: string] {
  switch (name) {
    case "search_restaurants": {
      const what = `${input.query || input.cuisine || "dishes"}${searchLimits(input)}`;
      const count = data?.total_restaurants ?? 0;
      return [`Looking for ${what}`, `Looked for ${what}. Found ${count === 0 ? "nothing" : `${count} ${count === 1 ? "restaurant" : "restaurants"}`}`];
    }
    case "get_menu": return ["Reading a menu", `Read the menu of ${data?.restaurant.name}`];
    case "add_to_cart": {
      const dish = data?.items.find((i: any) => i.dish_id === input.dish_id)?.name ?? "a dish";
      return ["Adding a dish to your cart", `Added ${input.quantity ?? 1} ${dish} to your cart`];
    }
    case "update_cart_item":
      if (input.cooking_note !== undefined && input.quantity !== 0) return ["Updating the cooking note", input.cooking_note ? "Saved the cooking note" : "Removed the cooking note"];
      return ["Updating your cart", input.quantity === 0 ? "Removed a dish from your cart" : `Set the quantity to ${input.quantity}`];
    case "view_cart": return ["Checking your cart", "Checked your cart"];
    case "preview_order": return ["Preparing your order preview", "Prepared your order preview"];
    case "place_order": return ["Placing your order", data?.other_orders?.length ? `Placed ${data.other_orders.length + 1} orders` : "Placed your order"];
    case "track_order": return ["Checking your order", "Checked your order"];
    case "cancel_order": return ["Cancelling your order", "Cancelled your order"];
    case "get_past_orders": return ["Looking at your past orders", "Looked at your past orders"];
    case "add_allergen": return ["Saving your allergy", `Saved your allergy: ${input.allergens?.join(", ")}`];
    default: return [name, name];
  }
}

/** Some error messages are written for the model, so people get their own wording. */
function describeError({ code, message }: ToolError): string {
  if (code === "ASK_AGAIN") return "Held the order until you say yes again";
  if (code === "WAIT_FOR_YES") return "Held the order until you say yes";
  if (code === "FAILED") return "That step didn't work, so your agent is trying another way"; // the details are one click away
  return `Stopped: ${message.split(" Ask the user")[0].replace("this user's", "your")}`;
}

/** One plain sentence for a tool call, used on screen and, in voice mode, out loud. */
export function toolSentence(part: DynamicToolUIPart): string {
  const { data, error } = readToolResult(part);
  if (error) return describeError(error);
  const [doing, done] = describe(part.toolName, part.input ?? {}, data);
  return data ? done : doing;
}
