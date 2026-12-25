import { afterEach, expect, test, vi } from "vitest";
import { startCall, endCall, withCall } from "@/agent/sarvam-call";
import { voiceTurn } from "@/agent/voice-agent";
import { POST } from "@/app/api/voice/sarvam/tool/route";
import { voiceServices } from "@/lib/voice";
import { listOrders } from "@/lib/orders";
import { userFromToken } from "@/lib/tokens";
import { newUser, pick } from "./helpers";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test("Indus live call scopes webhook access and requires fresh approval from the website", async () => {
  const secret = crypto.randomUUID();
  const user = await newUser({city:"Delhi", diet:"nonveg", budget:500});
  const other = await newUser();
  const dish = pick("Delhi", d => d.price < 300);
  vi.stubEnv("SARVAM_VOICE_API_KEY", "fake-key");
  vi.stubEnv("SARVAM_TOOL_SECRET", secret);
  vi.stubEnv("SARVAM_ORG_ID", "org");
  vi.stubEnv("SARVAM_WORKSPACE_ID", "workspace");
  vi.stubEnv("SARVAM_APP_ID", "app");
  expect(voiceServices().managed).toBe(true);
  vi.stubGlobal("fetch", async () => new Response(null, {status:404}));
  await expect(startCall(user)).rejects.toMatchObject({code:"VOICE_APP"});
  vi.stubGlobal("fetch", async () => new Response(null, {status:403}));
  await expect(startCall(user)).rejects.toMatchObject({code:"VOICE_AUTH"});
  const fetchUrl = vi.fn(async () => Response.json({url:"wss://example.test/?sig=a%20b", reference_id:"ref"}));
  vi.stubGlobal("fetch", fetchUrl);
  const {callId, url} = await startCall(user);
  vi.unstubAllGlobals();
  expect(fetchUrl).toHaveBeenCalledWith("https://apps.sarvam.ai/api/app-runtime/orgs/org/workspaces/workspace/apps/app/url?interaction_type=call",
    expect.objectContaining({headers:{"X-API-Key":"fake-key"}}));
  expect(url).toContain("?sig=a%20b&user_identifier=" + callId);
  expect(url).not.toContain("fake-key");
  expect(await userFromToken(callId)).toBeNull();
  await expect(withCall(callId, other.id, async () => true)).rejects.toMatchObject({status:403});
  const say = (text:string) => withCall(callId, user.id, (caller, scope) => voiceTurn(caller, {type:"user",text}, scope));
  const invoke = (name:string,input={},key=secret,identifier:string=callId) => POST(new Request("https://example.test/api/voice/sarvam/tool", {
    method:"POST",headers:{authorization:"Bearer " + key},body:JSON.stringify({call_id:identifier,name,input}),
  }), {});
  expect((await invoke("view_cart", {}, "invalid")).status).toBe(401);
  expect((await (await invoke("place_order")).json()).error).toContain("transcript");
  expect((await invoke("test_connection", "{}", "invalid", "")).status).toBe(401);
  expect((await invoke("view_cart", "{}", secret, "")).status).toBe(400);
  expect((await invoke("place_order", "{}", secret, "")).status).toBe(400);
  const editor = await invoke("test_connection", "{}", secret, "{{twiggy_call}}");
  expect(editor.status).toBe(200);
  expect(await editor.json()).toEqual({result:"Setup test only. No live cart was accessed."});
  const probe = await invoke("view_cart", {}, secret, "00000000-0000-0000-0000-000000000000");
  expect((await probe.json()).result).toContain("Setup test only");
  const search = await invoke("search_restaurants", JSON.stringify({query:"spicy chicken",max_price:300}));
  const item = {dish_id:dish.id, quantity:1};
  const earlyPreview = invoke("preview_order");
  const earlyAdd = invoke("add_to_cart",item);
  await new Promise(resolve => setTimeout(resolve, 120));
  const spoken = await say("Find spicy chicken and add one");
  const added = await (await earlyAdd).json();
  expect(added.items).toHaveLength(1);
  expect(JSON.parse(added.result).total).toBe(added.total);
  expect((await (await earlyPreview).json()).cart.total).toBe(added.total);
  expect(spoken.message?.role).toBe("user");
  const data = await search.json();
  expect(data.restaurants.length).toBeGreaterThan(0);
  expect(data.result).toMatch(/chicken/i);
  expect((await (await invoke("get_past_orders", "{}")).json()).result).toContain("No past orders");
  expect((await invoke("add_to_cart", "invalid")).status).toBe(400);
  expect((await invoke("place_order", "[]")).status).toBe(400);

  expect((await invoke("add_to_cart",item)).status).toBe(409);
  const preview = await (await invoke("preview_order",{max_total:500})).json();
  expect(preview).not.toHaveProperty("confirmation_id");
  expect((await (await invoke("place_order")).json()).error).toContain("WAIT_FOR_YES");
  await withCall(callId, user.id, (caller, scope) => voiceTurn(caller,
    {type:"assistant",turn:spoken.message!.id,text:"Place the order?"}, scope));
  const waiting = invoke("place_order");
  await new Promise(resolve => setTimeout(resolve,120));
  expect(await listOrders(user)).toHaveLength(0);
  await say("haan kar do");
  expect(await (await waiting).json()).toHaveProperty("order_id");
  expect(await listOrders(user)).toHaveLength(1);
  await endCall(callId, user);
  expect((await invoke("view_cart")).status).toBe(403);
});
