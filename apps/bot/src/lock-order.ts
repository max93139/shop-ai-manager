/**
 * Items in the order their stock rows must be updated. Two orders that lock the same variants in a different
 * order would deadlock, so every order goes by `variantId`; the input keeps its own order.
 */
export function inLockOrder<T extends { variantId: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => (a.variantId < b.variantId ? -1 : a.variantId > b.variantId ? 1 : 0));
}
