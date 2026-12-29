/** Cart lines keyed by `lineKey`: the same dish with different options is a different line. */
export type Cart = Record<string, number>;

/** Chosen option per group: group id -> choice id. */
export type Choices = Record<string, string>;

export type PricedGroup = { id: string; choices: readonly { id: string; extra: number }[] };
export type Priced = { id: string; price: number; options?: readonly PricedGroup[] };

/** Stable key for a dish with its chosen options, e.g. `latte|shot:double|sugar:50`. */
export function lineKey(dishId: string, choices: Choices = {}): string {
  const parts = Object.entries(choices)
    .map(([group, choice]) => `${group}:${choice}`)
    .sort();
  return [dishId, ...parts].join("|");
}

export function parseLineKey(key: string): { dishId: string; choices: Choices } {
  const [dishId = "", ...parts] = key.split("|");
  const choices: Choices = {};
  for (const part of parts) {
    const [group, choice] = part.split(":");
    if (group && choice) choices[group] = choice;
  }
  return { dishId, choices };
}

/** The first choice of every group is the default. */
export function defaultChoices(dish: Priced): Choices {
  const choices: Choices = {};
  for (const group of dish.options ?? []) {
    const first = group.choices[0];
    if (first) choices[group.id] = first.id;
  }
  return choices;
}

/** Price of one serving: the dish's price plus the extra of each chosen option. */
export function unitPrice(dish: Priced, choices: Choices): number {
  return (dish.options ?? []).reduce((sum, group) => {
    const chosen = group.choices.find((c) => c.id === choices[group.id]);
    return sum + (chosen?.extra ?? 0);
  }, dish.price);
}

/** Number of items in the cart, counting quantities. */
export function cartCount(cart: Cart): number {
  return Object.values(cart).reduce((sum, qty) => sum + qty, 0);
}

/** How many servings of one dish are in the cart, across all its option combinations. */
export function dishCount(cart: Cart, dishId: string): number {
  return Object.entries(cart).reduce(
    (sum, [key, qty]) => (parseLineKey(key).dishId === dishId ? sum + qty : sum),
    0,
  );
}

/** Cart total: each line's unit price (options included) times its quantity. */
export function cartTotal(cart: Cart, dishes: readonly Priced[]): number {
  return Object.entries(cart).reduce((sum, [key, qty]) => {
    const { dishId, choices } = parseLineKey(key);
    const dish = dishes.find((d) => d.id === dishId);
    return dish ? sum + unitPrice(dish, choices) * qty : sum;
  }, 0);
}

export function addToCart(cart: Cart, key: string): Cart {
  return { ...cart, [key]: (cart[key] ?? 0) + 1 };
}

/** Removes one; a line that reaches zero leaves the cart. */
export function removeFromCart(cart: Cart, key: string): Cart {
  const qty = (cart[key] ?? 0) - 1;
  const next = { ...cart };
  if (qty > 0) next[key] = qty;
  else delete next[key];
  return next;
}
