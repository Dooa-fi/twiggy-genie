/**
 * Delivery areas we can place on a map. Picking an area gives us coordinates without a
 * geocoding service. The first area in each city is the default.
 */
export const CITIES = {
  Bengaluru: { Koramangala: [12.9352, 77.6245], Indiranagar: [12.9719, 77.6412], "MG Road": [12.9756, 77.6068], "HSR Layout": [12.9116, 77.6389] },
  Mumbai: { "Bandra Kurla Complex": [19.0653, 72.865], Bandra: [19.0596, 72.8295], Andheri: [19.1136, 72.8697], Powai: [19.1176, 72.906] },
  Delhi: { "Connaught Place": [28.6315, 77.2167], "Karol Bagh": [28.6519, 77.1909], "Lajpat Nagar": [28.5677, 77.2433], "Hauz Khas": [28.5494, 77.2001] },
  Hyderabad: { "Himayatnagar": [17.4015, 78.4867], "Banjara Hills": [17.4126, 78.4482], Begumpet: [17.4447, 78.4664], Charminar: [17.3616, 78.4747] },
  Chennai: { Egmore: [13.0732, 80.2609], "T Nagar": [13.0418, 80.2341], Adyar: [13.0067, 80.2566], "Anna Nagar": [13.085, 80.2101] },
  Pune: { Shivajinagar: [18.5308, 73.8475], "Koregaon Park": [18.5362, 73.894], Kothrud: [18.5074, 73.8077], Camp: [18.5122, 73.886] },
} as const satisfies Record<string, Record<string, readonly [number, number]>>;

export type City = keyof typeof CITIES;
export const CITY_NAMES = Object.keys(CITIES) as City[];

const CITY_ALIASES: Record<string, City> = { bangalore: "Bengaluru", bombay: "Mumbai", "new delhi": "Delhi", madras: "Chennai" };

export function findCity(input: string): City | null {
  const name = input.trim().toLowerCase();
  return CITY_NAMES.find((city) => city.toLowerCase() === name) ?? CITY_ALIASES[name] ?? null;
}

/** Coordinates of an area, falling back to the city's default area. */
export function locate(city: City, area?: string): { area: string; lat: number; lng: number } {
  const areas = Object.entries(CITIES[city]) as [string, readonly [number, number]][];
  const [name, [lat, lng]] = areas.find(([key]) => key === area) ?? areas[0];
  return { area: name, lat, lng };
}

/** The name of the area someone's coordinates came from. */
export function areaOf(user: { city: string; lat: number; lng: number }): string {
  const areas = Object.entries(CITIES[user.city as City] ?? {}) as [string, readonly [number, number]][];
  return areas.find(([, [lat, lng]]) => lat === user.lat && lng === user.lng)?.[0] ?? "";
}

type Point = { lat: number; lng: number };
const RIDER_KM_PER_HOUR = 25;

/** Straight-line distance (haversine formula). */
export function distanceKm(a: Point, b: Point): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Delivery ETA = prep time + travel time. */
export function etaMinutes(prepMinutes: number, from: Point, to: Point): number {
  return prepMinutes + Math.ceil((distanceKm(from, to) / RIDER_KM_PER_HOUR) * 60);
}
