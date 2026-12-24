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

const order = (cart: ReturnType<typeof cartItem>[]) =>
  placeOrder({ userId, cart, checkoutData: { fullName: 'Шевченко Тарас' }, totalAmount: 200, lowStockThreshold: 0 });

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
  });

  it('reports a variant that no longer exists', async () => {
    const failure = await order([cartItem(first), cartItem('gone')]).catch((err) => err);

    expect((failure as UnavailableItemError).variant).toBeNull();
    expect(await stockOf(first)).toBe(5);
  });

  it('places two concurrent orders with the same variants in opposite cart order', async () => {
    const results = await Promise.allSettled([
      order([cartItem(first), cartItem(second)]),
      order([cartItem(second), cartItem(first)]),
    ]);

    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
    expect([await stockOf(first), await stockOf(second)]).toEqual([3, 3]);
  });
});
