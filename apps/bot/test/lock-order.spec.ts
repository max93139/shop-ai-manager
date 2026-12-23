import { inLockOrder } from '../src/lock-order';

const item = (variantId: string) => ({ variantId, quantity: 1 });

describe('inLockOrder', () => {
  it('gives the same variant order for carts filled in a different order', () => {
    const one = inLockOrder([item('b'), item('c'), item('a')]);
    const other = inLockOrder([item('c'), item('a'), item('b')]);

    expect(one.map((i) => i.variantId)).toEqual(['a', 'b', 'c']);
    expect(other).toEqual(one);
  });

  it('leaves the cart itself in the order the customer filled it', () => {
    const cart = [item('b'), item('a')];
    inLockOrder(cart);
    expect(cart.map((i) => i.variantId)).toEqual(['b', 'a']);
  });
});
