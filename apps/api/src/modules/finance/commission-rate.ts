/**
 * Effective ANAN commission rate for one store.
 *
 * A store rate of 0 means "not set": the store follows the platform default.
 * This is the same reading the Admin commission tools use when they repair
 * drifted zero-rate stores. Before this helper, checkout copied the raw store
 * rate onto the order, so a store still sitting on 0 shipped every order with
 * no commission at all while the platform default was, for example, 10%.
 *
 * Any positive store rate wins, so an Admin can still give a store a lower or
 * higher rate on purpose. A zero default (nothing configured anywhere) stays
 * zero instead of inventing a rate.
 */
export function effectiveCommissionRate(
  storeRateBps: number | null | undefined,
  defaultRateBps: number | null | undefined,
): number {
  const store = Number.isInteger(storeRateBps) ? (storeRateBps as number) : 0;
  if (store > 0) return store;
  const fallback = Number.isInteger(defaultRateBps) ? (defaultRateBps as number) : 0;
  return fallback > 0 ? fallback : 0;
}

/** Human label for a rate, used in messages and notices. */
export function commissionPercent(rateBps: number): string {
  return `${(rateBps / 100).toFixed(2)}%`;
}
