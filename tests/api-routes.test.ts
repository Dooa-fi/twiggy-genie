import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { GET } from "@/app/api/developer/route";
import { API_ROUTES } from "@/lib/api-routes";

test("the API panel lists exactly the routes that exist", () => {
  const files = readdirSync("src/app/api", { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith("route.ts"));
  const real = files.flatMap((file) =>
    [...readFileSync(`src/app/api/${file}`, "utf8").matchAll(/export const (GET|POST|PATCH|DELETE)\b/g)].map(([, method]) => `${method} /api/${file.replace("/route.ts", "")}`),
  );
  const listed = API_ROUTES.flatMap(({ routes }) => routes.map((r) => `${r.method} ${r.path}`));
  expect(listed.toSorted()).toEqual(real.toSorted());
});

test("the panel's tools come from the real MCP server", async () => {
  const { tools } = await (await GET(new Request("http://test.local/api/developer"), {})).json();
  expect(tools.map((t: { name: string }) => t.name)).toContain("place_order");
});
