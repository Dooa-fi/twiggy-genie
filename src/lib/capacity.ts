// Each restaurant dispatches separately. Count half-portions to keep mixed loads integral.
export const MAX_QUANTITY = 30;
export const DELIVERY_LIMIT = "One delivery fits 15 regular portions or 30 single rotis. Two rotis count as one portion.";

export function deliveryUnits(name: string) {
  // Only standalone breads qualify, never a combo or multi-piece pack.
  return /^(?:(?:plain|tandoori|butter|whole wheat|wheat|rumali|roomali|tawa|missi) )*(?:roti|chapati|chapatti|phulka)(?: \((?:regular|1 pc|single)\))?$/i.test(name.trim()) ? 1 : 2;
}

export function deliveryLoad(items: {name: string; quantity: number; restaurant_id: string}[], restaurantId: string) {
  return items.reduce((sum, item) => item.restaurant_id === restaurantId
    ? sum + item.quantity * deliveryUnits(item.name) : sum, 0);
}
