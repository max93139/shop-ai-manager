import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { prisma } from '@shop-ai/database';
import { createApp, loginAsAdmin, resetDatabase, stockOf } from './helpers';

describe('stock updates on cancel and restore', () => {
  let app: INestApplication;
  let auth: { Authorization: string };
  let low: string;
  let high: string;

  beforeAll(async () => {
    await resetDatabase();
    app = await createApp();
    auth = { Authorization: `Bearer ${await loginAsAdmin(app)}` };
    const ids: string[] = [];
    for (const name of ['Куртка', 'Светр']) {
      const { body } = await request(app.getHttpServer())
        .post('/products')
        .set(auth)
        .send({ name, category: 'Одяг', price: 100, inStock: 5 })
        .expect(201);
      ids.push(body.variants[0].id);
    }
    [low, high] = ids.sort();
  });
  afterAll(() => app.close());

  const setStock = (lowStock: number, highStock: number) =>
    Promise.all([
      prisma.productVariant.update({ where: { id: low }, data: { stock: lowStock } }),
      prisma.productVariant.update({ where: { id: high }, data: { stock: highStock } }),
    ]);

  /** Items are stored in the reverse of `variantId` order. */
  const createOrder = (status: 'PENDING' | 'CANCELLED') =>
    prisma.order.create({
      data: {
        status,
        user: { create: { name: 'Buyer' } },
        totalAmount: 200,
        items: {
          create: [
            { variantId: high, productName: 'Перший', quantity: 1, price: 100 },
            { variantId: low, productName: 'Другий', quantity: 1, price: 100 },
          ],
        },
      },
    });

  const setStatus = (id: string, status: string) =>
    request(app.getHttpServer()).patch(`/orders/${id}/status`).set(auth).send({ status });

  async function waitForBlockedQuery() {
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
      const [{ count }] = await prisma.$queryRaw<{ count: bigint }[]>`
        SELECT count(*) AS count FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`;
      if (count > 0n) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error('the request never waited for a row lock');
  }

  /** Runs `send` while another transaction locks the two variants the way a checkout does: `low`, then `high`. */
  async function duringCheckout(send: () => request.Test) {
    let response: Promise<request.Response> | undefined;
    await prisma.$transaction(
      async (tx) => {
        await tx.productVariant.update({ where: { id: low }, data: { stock: { increment: 0 } } });
        response = send().then((res) => res);
        await waitForBlockedQuery();
        await tx.productVariant.update({ where: { id: high }, data: { stock: { increment: 0 } } });
      },
      { timeout: 10000 },
    );
    return response!;
  }

  it('cancels while a checkout holds the same variants', async () => {
    await setStock(5, 5);
    const order = await createOrder('PENDING');

    const res = await duringCheckout(() => setStatus(order.id, 'CANCELLED'));

    expect(res.status).toBe(200);
    expect([await stockOf(low), await stockOf(high)]).toEqual([6, 6]);
  });

  it('restores while a checkout holds the same variants', async () => {
    await setStock(5, 5);
    const order = await createOrder('CANCELLED');

    const res = await duringCheckout(() => setStatus(order.id, 'PENDING'));

    expect(res.status).toBe(200);
    expect([await stockOf(low), await stockOf(high)]).toEqual([4, 4]);
  });

  it('names the first item of the order when several cannot be restored', async () => {
    await setStock(0, 0);
    const order = await createOrder('CANCELLED');

    const res = await setStatus(order.id, 'PENDING').expect(400);

    expect(res.body.message).toBe('Cannot restore the order: not enough stock for "Перший"');
  });

  it('changes no stock when one item cannot be restored', async () => {
    await setStock(0, 5);
    const order = await createOrder('CANCELLED');

    const res = await setStatus(order.id, 'PENDING').expect(400);

    expect(res.body.message).toBe('Cannot restore the order: not enough stock for "Другий"');
    expect([await stockOf(low), await stockOf(high)]).toEqual([0, 5]);
  });

  it('names a removed item only when no earlier item is short', async () => {
    await setStock(5, 0);
    const order = await createOrder('CANCELLED');
    await prisma.orderItem.updateMany({ where: { orderId: order.id, productName: 'Другий' }, data: { variantId: null } });

    const short = await setStatus(order.id, 'PENDING').expect(400);
    await setStock(5, 5);
    const removed = await setStatus(order.id, 'PENDING').expect(400);

    expect(short.body.message).toBe('Cannot restore the order: not enough stock for "Перший"');
    expect(removed.body.message).toBe('Cannot restore the order: "Другий" was removed from the catalogue');
    expect(await stockOf(high)).toBe(5);
  });
});
