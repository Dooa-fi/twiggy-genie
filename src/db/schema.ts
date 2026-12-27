import {
  boolean, doublePrecision, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, unique, uuid,
} from "drizzle-orm/pg-core";

export const dietEnum = pgEnum("diet", ["veg", "jain", "eggetarian", "nonveg"]);
export const vegTypeEnum = pgEnum("veg_type", ["veg", "egg", "nonveg"]);

const createdAt = timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

// ---------- People ----------

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  name: text("name").notNull(),
  diet: dietEnum("diet").notNull(),
  allergens: text("allergens").array().notNull().default([]),
  budget: integer("budget"), // rupees per order, null = no limit
  city: text("city").notNull(),
  address: text("address").notNull(),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
  createdAt,
  updatedAt,
});

// These three belong to Better Auth, which decides their columns.

export const sessions = pgTable("sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  token: text("token").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  createdAt,
  updatedAt,
}, (t) => [index("sessions_user_idx").on(t.userId)]);

/** How someone logs in. The password hash is here, so nothing that reads a user can leak it. */
export const accounts = pgTable("accounts", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  password: text("password"),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
  scope: text("scope"),
  createdAt,
  updatedAt,
}, (t) => [index("accounts_user_idx").on(t.userId)]);

export const verifications = pgTable("verifications", {
  id: uuid("id").primaryKey().defaultRandom(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt,
  updatedAt,
}, (t) => [index("verifications_identifier_idx").on(t.identifier)]);

/** Bearer tokens for assistants that use the MCP server. Only a SHA-256 hash is stored. */
export const tokens = pgTable("tokens", {
  tokenHash: text("token_hash").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, (t) => [index("tokens_user_idx").on(t.userId)]);

// ---------- Catalogue (seeded from the dataset) ----------

export const restaurants = pgTable("restaurants", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  city: text("city").notNull(),
  cuisine: text("cuisine").notNull(),
  /** Untrusted text: some rows contain prompt injections. No API or tool returns this column. */
  description: text("description").notNull(),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
  rating: doublePrecision("rating").notNull(),
  openHours: text("open_hours").notNull(),
  isOpen: boolean("is_open").notNull(),
  priceBand: integer("price_band").notNull(),
}, (t) => [index("restaurants_city_idx").on(t.city)]);

export const dishes = pgTable("dishes", {
  id: text("id").primaryKey(),
  restaurantId: text("restaurant_id").notNull().references(() => restaurants.id),
  name: text("name").notNull(),
  vegType: vegTypeEnum("veg_type").notNull(),
  jainFriendly: boolean("jain_friendly").notNull(),
  spiceLevel: integer("spice_level").notNull(),
  allergens: text("allergens").array().notNull(),
  price: integer("price").notNull(),
  prepMinutes: integer("prep_minutes").notNull(),
  rating: doublePrecision("rating").notNull(),
}, (t) => [index("dishes_restaurant_idx").on(t.restaurantId)]);

// ---------- Cart (one per user, can hold dishes from a few restaurants) ----------

export const carts = pgTable("carts", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
});

export const cartItems = pgTable("cart_items", {
  userId: uuid("user_id").notNull().references(() => carts.userId, { onDelete: "cascade" }),
  dishId: text("dish_id").notNull().references(() => dishes.id),
  quantity: integer("quantity").notNull(),
  cookingNote: text("cooking_note"),
  /** The id of the friend who first added this from a group link. Empty when the owner added it. */
  addedBy: text("added_by"),
  /** How many portions each friend added from a group link, by user id. A friend can take back only these. */
  friendQuantities: jsonb("friend_quantities").$type<Record<string, number>>().notNull().default({}),
  createdAt,
}, (t) => [primaryKey({ columns: [t.userId, t.dishId] })]);

// ---------- Orders ----------

/** Written by preview_order, spent by place_order. */
export const confirmations = pgTable("confirmations", {
  id: text("id").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  cartHash: text("cart_hash").notNull(), // the exact cart the user saw
  total: integer("total").notNull(),
  askAgainReasons: text("ask_again_reasons").array().notNull(),
  isSecondAsk: boolean("is_second_ask").notNull().default(false),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
}, (t) => [index("confirmations_user_idx").on(t.userId)]);

export const orders = pgTable("orders", {
  id: text("id").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id").notNull().references(() => restaurants.id),
  confirmationId: text("confirmation_id").notNull().references(() => confirmations.id),
  total: integer("total").notNull(),
  address: text("address").notNull(),
  etaMinutes: integer("eta_minutes").notNull(),
  placedAt: timestamp("placed_at", { withTimezone: true }).notNull().defaultNow(),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
}, (t) => [
  index("orders_user_idx").on(t.userId, t.placedAt),
  // One confirmed cart becomes one order per restaurant, and never two for the same one.
  unique("orders_confirmation_restaurant_unique").on(t.confirmationId, t.restaurantId),
]);

/** Name and price are copied so old orders stay correct when the menu changes. */
export const orderItems = pgTable("order_items", {
  orderId: text("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  dishId: text("dish_id").notNull().references(() => dishes.id),
  name: text("name").notNull(),
  price: integer("price").notNull(),
  quantity: integer("quantity").notNull(),
  cookingNote: text("cooking_note"),
}, (t) => [primaryKey({ columns: [t.orderId, t.dishId] })]);

// ---------- Agent ----------

export const chats = pgTable("chats", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  messages: jsonb("messages").notNull().default([]),
});

/** Finished conversations, saved when the user starts a new chat. */
export const chatArchives = pgTable("chat_archives", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  messages: jsonb("messages").notNull(),
  createdAt,
}, (t) => [index("chat_archives_user_idx").on(t.userId, t.createdAt)]);

export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
});

export type User = typeof users.$inferSelect;
export type Dish = typeof dishes.$inferSelect;
export type Restaurant = typeof restaurants.$inferSelect;
export type Diet = User["diet"];
