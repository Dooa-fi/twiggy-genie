import { db } from "@/db";
import { dishes, restaurants } from "@/db/schema";
import { handle } from "@/lib/http";

export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  const [places, items] = await Promise.all([db.$count(restaurants), db.$count(dishes)]);
  const ok = places === 120 && items === 3000;
  return Response.json({ ok, restaurants: places, dishes: items }, { status: ok ? 200 : 503 });
});
