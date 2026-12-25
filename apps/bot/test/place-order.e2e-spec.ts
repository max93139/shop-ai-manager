import { prisma } from '@shop-ai/database';
import { placeOrder, UnavailableItemError } from '../src/place-order';

const reset = () =>
  prisma.$executeRawUnsafe('TRUNCATE order_items, orders, product_variants, products, categories, notifications, sessions, users CASCADE');

let userId: string;
let first: string;
let second: string;

beforeEach(async () => {
  await reset();
  userId = (await prisma.user.create({ data: { name: 'Buyer' } })).id;
  const category = await prisma.category.create({ data: { name: 'Одяг', slug: 'odiah' } });
  const product = await prisma.product.create({ data: { name: 'Куртка', slug: 'kurtka', categoryId: category.id } });
  const ids: string[] = [];
  for (const size of ['S', 'M']) {
    const variant = await prisma.productVariant.create({ data: { productId: product.id, sku: `K-${size}`, size, color: 'black', price: 100, stock: 5 } });
    ids.push(variant.id);
  }
  [first, second] = ids.sort();
});

afterAll(() => prisma.$disconnect());

const cartItem = (variantId: string, quantity = 1) => ({
  variantId,
  productName: 'Куртка',
  size: 'S',
  color: 'black',
  price: 100,
  quantity,
});

const checkoutData = { fullName: 'Шевченко Тарас' };

const sessionWith = (cart: ReturnType<typeof cartItem>[]) => ({
  cart,
  checkoutStep: 'AWAITING_CONFIRMATION' as const,
  checkoutData,
  quickOrderVariantId: 'kept',
  assistant: { asked: [1766577600000] },
});

const order = (cart: ReturnType<typeof cartItem>[], key = '100') =>
  placeOrder({ userId, cart, checkoutData, totalAmount: 200, lowStockThreshold: 0, session: { key, value: sessionWith(cart) } });

const stockOf = async (id: string) => (await prisma.productVariant.findUniqueOrThrow({ where: { id } })).stock;

describe('placeOrder', () => {
  it('changes nothing and names the first unavailable item of the cart', async () => {
    await prisma.productVariant.updateMany({ data: { stock: 1 } });

    const failure = await order([cartItem(second, 2), cartItem(first, 3)]).catch((err) => err);

    expect(failure).toBeInstanceOf(UnavailableItemError);
    expect((failure as UnavailableItemError).item.variantId).toBe(second);
    expect((failure as UnavailableItemError).variant).toEqual({ productName: 'Куртка', stock: 1 });
    expect([await stockOf(first), await stockOf(second)]).toEqual([1, 1]);
    expect(await prisma.order.count()).toBe(0);
    expect(await prisma.notification.count()).toBe(0);
    expect(await prisma.session.count()).toBe(0);
  });

  it('reports a variant that no longer exists', async () => {
    const failure = await order([cartItem(first), cartItem('gone')]).catch((err) => err);

    expect((failure as UnavailableItemError).variant).toBeNull();
    expect(await stockOf(first)).toBe(5);
  });

  it('places two concurrent orders with the same variants in opposite cart order', async () => {
    const results = await Promise.allSettled([
      order([cartItem(first), cartItem(second)]),
      order([cartItem(second), cartItem(first)], '200'),
    ]);

    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
    expect([await stockOf(first), await stockOf(second)]).toEqual([3, 3]);
  });

  const storedSession = async (key: string) => JSON.parse((await prisma.session.findUniqueOrThrow({ where: { key } })).value);

  it('commits the order together with the emptied session, keeping other session fields', async () => {
    const cart = [cartItem(first), cartItem(second)];
    await prisma.session.create({ data: { key: '100', value: JSON.stringify(sessionWith(cart)) } });

    await order(cart);

    expect(await prisma.order.count()).toBe(1);
    expect(await storedSession('100')).toEqual({ cart: [], checkoutStep: 'IDLE', checkoutData: {}, quickOrderVariantId: 'kept', assistant: { asked: [1766577600000] } });
  });

  it('creates no order and keeps the stock and the stored cart when the session cannot be written', async () => {
    const cart = [cartItem(first), cartItem(second)];
    await prisma.session.create({ data: { key: '100', value: JSON.stringify(sessionWith(cart)) } });
    await prisma.$executeRawUnsafe(
      `CREATE OR REPLACE FUNCTION fail_session_write() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'no write'; END $$ LANGUAGE plpgsql`,
    );
    await prisma.$executeRawUnsafe(
      'CREATE TRIGGER fail_session_write BEFORE INSERT OR UPDATE ON sessions FOR EACH ROW EXECUTE FUNCTION fail_session_write()',
    );

    try {
      await expect(order(cart)).rejects.toThrow('no write');
    } finally {
      await prisma.$executeRawUnsafe('DROP TRIGGER fail_session_write ON sessions');
      await prisma.$executeRawUnsafe('DROP FUNCTION fail_session_write()');
    }

    expect(await prisma.order.count()).toBe(0);
    expect(await prisma.notification.count()).toBe(0);
    expect([await stockOf(first), await stockOf(second)]).toEqual([5, 5]);
    expect(await storedSession('100')).toEqual(sessionWith(cart));
  });
});
