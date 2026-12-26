import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { prisma } from '@shop-ai/database';
import { createApp, loginAsAdmin, placeOrder, resetDatabase, stockOf } from './helpers';

describe('products', () => {
  let app: INestApplication;
  let auth: { Authorization: string };

  beforeAll(async () => {
    await resetDatabase();
    app = await createApp();
    auth = { Authorization: `Bearer ${await loginAsAdmin(app)}` };
  });
  afterAll(() => app.close());

  const create = (body: Record<string, unknown>) =>
    request(app.getHttpServer()).post('/products').set(auth).send(body);

  it('creates every selected size, including sold-out ones, and stores the brand in its column', async () => {
    const res = await create({
      name: 'Пальто',
      category: 'Одяг',
      brand: 'Atelier',
      price: '1500',
      selectedSizes: ['M', 'L'],
      selectedColors: ['Black'],
      variantStocks: { 'Black:::M': 3, 'Black:::L': 0 },
    }).expect(201);
    expect(res.body.brand).toBe('Atelier');
    expect(res.body.variants.map((v: { size: string; stock: number }) => `${v.size}:${v.stock}`).sort()).toEqual([
      'L:0',
      'M:3',
    ]);
  });

  const stocksOf = (variants: { color: string; size: string; stock: number }[]) =>
    variants.map((v) => `${v.color}/${v.size}:${v.stock}`).sort();

  it('stores 0 for a blank color of a size that has per-color stocks', async () => {
    // What the admin form sends: "M" and "L" are totals over colors.
    const stocks = { 'Black:::M': 5, M: 5, Black_L: 2, L: 2 };
    const res = await create({
      name: 'Худі',
      category: 'Одяг',
      price: 1000,
      selectedSizes: ['M', 'L'],
      selectedColors: ['Black', 'Olive'],
      sizeStocks: stocks,
      variantStocks: stocks,
    }).expect(201);
    expect(stocksOf(res.body.variants)).toEqual(['Black/L:2', 'Black/M:5', 'Olive/L:0', 'Olive/M:0']);

    const inSizeStocks = await create({
      name: 'Світшот',
      category: 'Одяг',
      price: 1000,
      selectedSizes: ['M'],
      selectedColors: ['Black', 'Olive'],
      sizeStocks: { 'Black:::M': 3, M: 8 },
    }).expect(201);
    expect(stocksOf(inSizeStocks.body.variants)).toEqual(['Black/M:3', 'Olive/M:0']);
  });

  it('applies size-only, color-only and single-color stocks to every variant', async () => {
    const base = { category: 'Одяг', price: 1000, selectedSizes: ['M'] };
    const bySize = await create({
      ...base,
      name: 'Майка',
      selectedColors: ['Black', 'Olive'],
      sizeStocks: { M: 4 },
      variantStocks: { M: 4 },
    }).expect(201);
    expect(stocksOf(bySize.body.variants)).toEqual(['Black/M:4', 'Olive/M:4']);

    const byColor = await create({
      ...base,
      name: 'Поло',
      selectedColors: ['Black', 'Olive'],
      colorStocks: { Black: 3, Olive: 1 },
    }).expect(201);
    expect(stocksOf(byColor.body.variants)).toEqual(['Black/M:3', 'Olive/M:1']);

    const oneColor = await create({
      ...base,
      name: 'Лонгслів',
      selectedColors: ['Olive'],
      variantStocks: { 'Black:::M': 5, M: 5 },
    }).expect(201);
    expect(stocksOf(oneColor.body.variants)).toEqual(['Olive/M:5']);

    const totalOnly = await create({
      ...base,
      name: 'Теніска',
      selectedColors: ['Black', 'Olive'],
      inStock: 6,
    }).expect(201);
    expect(stocksOf(totalOnly.body.variants)).toEqual(['Black/M:6', 'Olive/M:6']);
  });

  it('does not take a plain size key for a per-color key of another size', async () => {
    const res = await create({
      name: 'Штани',
      category: 'Одяг',
      price: 1000,
      selectedSizes: ['L', 'X_L'],
      selectedColors: ['Black', 'Olive'],
      variantStocks: { L: 4, X_L: 2 },
    }).expect(201);
    expect(stocksOf(res.body.variants)).toEqual(['Black/L:4', 'Black/X_L:2', 'Olive/L:4', 'Olive/X_L:2']);

    const perColorKey = await create({
      name: 'Шорти',
      category: 'Одяг',
      price: 1000,
      selectedSizes: ['L'],
      selectedColors: ['Black', 'Olive'],
      variantStocks: { L: 4, 'Black:::X_L': 2 },
    }).expect(201);
    expect(stocksOf(perColorKey.body.variants)).toEqual(['Black/L:4', 'Olive/L:4']);

    const unselectedColor = await create({
      name: 'Жилет',
      category: 'Одяг',
      price: 1000,
      selectedSizes: ['M'],
      selectedColors: ['Black', 'Olive'],
      variantStocks: { 'Red:::M': 5, M: 5 },
    }).expect(201);
    expect(stocksOf(unselectedColor.body.variants)).toEqual(['Black/M:0', 'Olive/M:0']);
  });

  it('rejects invalid input without leaving a product behind', async () => {
    await create({ name: 'Bad price', category: 'Одяг', price: -50 }).expect(400);
    await create({ name: 'No price', category: 'Одяг' }).expect(400);
    await create({ name: 'Bad stock', category: 'Одяг', price: 100, selectedSizes: ['M'], variantStocks: { M: 'abc' } }).expect(400);
    expect(await prisma.product.count({ where: { name: { in: ['Bad price', 'No price', 'Bad stock'] } } })).toBe(0);
  });

  it('keeps Cyrillic categories apart', async () => {
    const shoes = await create({ name: 'Черевики', category: 'Взуття', price: 900 }).expect(201);
    const scarf = await create({ name: 'Шарф', category: 'Аксесуари', price: 300 }).expect(201);
    expect(shoes.body.categoryId).not.toBe(scarf.body.categoryId);
    const again = await create({ name: 'Кеди', category: 'взуття', price: 700 }).expect(201);
    expect(again.body.categoryId).toBe(shoes.body.categoryId);
  });

  it('edits product fields and validates them', async () => {
    const { body: product } = await create({ name: 'Светр', category: 'Одяг', brand: 'Old', price: 800 }).expect(201);
    const server = app.getHttpServer();

    const edited = await request(server)
      .patch(`/products/${product.id}`)
      .set(auth)
      .send({ name: 'Светр вовняний', brand: 'New', category: 'Трикотаж', images: ['data:image/png;base64,AAAA'] })
      .expect(200);
    expect(edited.body).toMatchObject({ name: 'Светр вовняний', brand: 'New', category: 'Трикотаж' });
    expect(edited.body.images).toHaveLength(1);

    await request(server).patch(`/products/${product.id}`).set(auth).send({ name: '   ' }).expect(400);
    await request(server).patch('/products/00000000-0000-0000-0000-000000000000').set(auth).send({ name: 'x' }).expect(404);

    const filtered = await request(server).get('/products?brand=New').set(auth).expect(200);
    expect(filtered.body.products.every((p: { brand: string }) => p.brand === 'New')).toBe(true);
  });

  it('validates variant updates and applies the low-stock threshold from settings', async () => {
    const { body: product } = await create({ name: 'Футболка', category: 'Одяг', price: 400, inStock: 3 }).expect(201);
    const variantId = product.variants[0].id;
    const server = app.getHttpServer();

    for (const body of [{ stock: 'abc' }, { stock: -1 }, { stock: 1.5 }, { price: 0 }]) {
      await request(server).patch(`/products/variants/${variantId}`).set(auth).send(body).expect(400);
    }

    let row = await request(server).patch(`/products/variants/${variantId}`).set(auth).send({ stock: 3 }).expect(200);
    expect(row.body.status).toBe('low_stock');

    await request(server).put('/settings').set(auth).send({ lowStockThreshold: 2 }).expect(200);
    row = await request(server).patch(`/products/variants/${variantId}`).set(auth).send({ stock: 3 }).expect(200);
    expect(row.body.status).toBe('active');
  });

  it('keeps SKUs unique for the same size and color even when Math.random repeats', async () => {
    const random = jest.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      const body = { category: 'Одяг', price: 1000, selectedSizes: ['M'], selectedColors: ['Black'] };
      const first = await create({ ...body, name: 'Кепка' }).expect(201);
      const second = await create({ ...body, name: 'Шапка' }).expect(201);

      const added = { variants: { create: [{ size: 'S', color: 'Black', stock: 1 }], update: [], delete: [] } };
      const skus: string[] = [];
      for (const { id } of [first.body, second.body]) {
        await request(app.getHttpServer()).patch(`/products/${id}`).set(auth).send(added).expect(200);
        const res = await request(app.getHttpServer()).get(`/products/${id}`).set(auth).expect(200);
        skus.push(...res.body.variants.map((v: { sku: string }) => v.sku));
      }

      expect(new Set(skus).size).toBe(4);
      for (const sku of skus) expect(sku).toMatch(/^SKU-[SM]-BLACK-[0-9A-F]{8}$/);
    } finally {
      random.mockRestore();
    }
  });

  describe('full product editing', () => {
    type Variant = { id: string; sku: string; size: string; color: string; price: number; stock: number };

    const get = (id: string) => request(app.getHttpServer()).get(`/products/${id}`).set(auth);
    const patch = (id: string, body: Record<string, unknown>) =>
      request(app.getHttpServer()).patch(`/products/${id}`).set(auth).send(body);
    const variantsOf = async (id: string): Promise<Variant[]> => (await get(id).expect(200)).body.variants;

    /** Black M:5 and Black L:2 at 1000. */
    const createCoat = async (overrides: Record<string, unknown> = {}) => {
      const { body } = await create({
        name: 'Парка',
        category: 'Одяг',
        brand: 'Nord',
        price: 1000,
        selectedSizes: ['M', 'L'],
        selectedColors: ['Black'],
        variantStocks: { 'Black:::M': 5, 'Black:::L': 2 },
        ...overrides,
      }).expect(201);
      const bySize = (size: string): Variant => body.variants.find((v: Variant) => v.size === size);
      return { id: body.id as string, m: bySize('M'), l: bySize('L') };
    };

    it('returns one product with all its variants', async () => {
      const { id, m } = await createCoat({ description: 'Тепла парка' });
      const { body } = await get(id).expect(200);
      expect(body).toMatchObject({ id, name: 'Парка', category: 'Одяг', brand: 'Nord', description: 'Тепла парка', images: [] });
      expect(body.variants).toHaveLength(2);
      expect(body.variants).toContainEqual({ id: m.id, sku: m.sku, size: 'M', color: 'Black', price: 1000, stock: 5 });

      await get('00000000-0000-0000-0000-000000000000').expect(404);
      await request(app.getHttpServer()).get(`/products/${id}`).expect(401);
    });

    it('changes, clears and validates the description', async () => {
      const { id } = await createCoat();
      expect((await get(id).expect(200)).body.description).toBe('');
      await patch(id, { description: '  Синтепух 250 г/м²  ' }).expect(200);
      expect((await get(id)).body.description).toBe('Синтепух 250 г/м²');
      await patch(id, { name: 'Парка 2' }).expect(200);
      expect((await get(id)).body.description).toBe('Синтепух 250 г/м²');
      await patch(id, { description: '' }).expect(200);
      expect((await prisma.product.findUniqueOrThrow({ where: { id } })).description).toBeNull();
      await patch(id, { description: 'x'.repeat(2001) }).expect(400);
    });

    it('hides the legacy brand line from the description', async () => {
      const { id } = await createCoat({ brand: '' });
      await prisma.product.update({ where: { id }, data: { brand: null, description: 'Brand: Gucci\nШовк' } });
      expect((await get(id).expect(200)).body).toMatchObject({ brand: 'Gucci', description: 'Шовк' });
      await patch(id, { brand: 'Gucci', description: 'Шовк' }).expect(200);
      expect((await get(id)).body).toMatchObject({ brand: 'Gucci', description: 'Шовк' });
      await patch(id, { description: 'Шовк. Brand: опис' }).expect(200);
      expect((await get(id)).body.description).toBe('Шовк. Brand: опис');
    });

    it('never loses a brand or description while the legacy brand line is phased out', async () => {
      const legacy = await createCoat({ brand: '' });
      const setLegacy = () =>
        prisma.product.update({ where: { id: legacy.id }, data: { brand: null, description: 'Brand: Gucci\nШовк' } });
      const shown = async (id: string) => {
        const { brand, description } = (await get(id).expect(200)).body;
        return { brand, description };
      };

      await setLegacy();
      await patch(legacy.id, { description: 'Льон' }).expect(200);
      expect(await shown(legacy.id)).toEqual({ brand: 'Gucci', description: 'Льон' });

      await setLegacy();
      await patch(legacy.id, { brand: 'Prada' }).expect(200);
      expect(await shown(legacy.id)).toEqual({ brand: 'Prada', description: 'Шовк' });

      await setLegacy();
      await patch(legacy.id, { brand: '' }).expect(200);
      expect(await shown(legacy.id)).toEqual({ brand: '', description: 'Шовк' });

      const branded = await createCoat({ description: 'Brand: частина тексту' });
      await patch(branded.id, { brand: 'Other' }).expect(200);
      expect(await shown(branded.id)).toEqual({ brand: 'Other', description: 'Brand: частина тексту' });

      const unbranded = await createCoat({ brand: '', description: 'Шовк. Brand: текст' });
      expect(await shown(unbranded.id)).toEqual({ brand: '', description: 'Шовк. Brand: текст' });
      await patch(unbranded.id, { description: 'Льон. Brand: текст' }).expect(200);
      expect(await shown(unbranded.id)).toEqual({ brand: '', description: 'Льон. Brand: текст' });
    });

    it.each([
      ['a description edit keeps a brand', { brand: 'Nord', description: 'Шовк' }, { description: 'Льон' }, { brand: 'Prada' }],
      ['a brand edit keeps a description', { brand: 'Nord', description: 'Шовк' }, { brand: 'Prada' }, { description: 'Льон' }],
      [
        'a description edit keeps a brand, on a legacy row,',
        { brand: null, description: 'Brand: Gucci\nШовк' },
        { description: 'Льон' },
        { brand: 'Prada', description: 'Шовк' },
      ],
      [
        'a brand edit keeps a description, on a legacy row,',
        { brand: null, description: 'Brand: Gucci\nШовк' },
        { brand: 'Prada' },
        { brand: 'Gucci', description: 'Льон' },
      ],
    ])('%s saved while it waits for the product', async (_, stored, sent, concurrent) => {
      const { id } = await createCoat();
      await prisma.product.update({ where: { id }, data: stored });
      const isBlocking = async (holder: number) => {
        const [{ count }] = await prisma.$queryRaw<{ count: number }[]>`
          SELECT count(*)::int AS count FROM pg_stat_activity
          WHERE ${holder}::int = ANY(pg_blocking_pids(pid))`;
        return count > 0;
      };

      let response: Promise<request.Response> | undefined;
      let settled = false;
      let blocked = false;
      await prisma.$transaction(async (tx) => {
        const [{ pid }] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
        // Locks the row until commit, like another edit of the same product that is still running.
        await tx.product.update({ where: { id }, data: concurrent });
        response = patch(id, sent).then(
          (res) => {
            settled = true;
            return res;
          },
          (error) => {
            settled = true;
            throw error;
          },
        );
        // Must end before Prisma's 5 s transaction timeout, also when the request never waits.
        const deadline = Date.now() + 3000;
        while (!blocked && !settled && Date.now() < deadline) {
          blocked = await isBlocking(pid);
          if (!blocked) await new Promise((resolve) => setTimeout(resolve, 10));
        }
      });

      const status = (await response)?.status;
      expect(blocked).toBe(true);
      expect(status).toBe(200);
      expect((await get(id)).body).toMatchObject({ brand: 'Prada', description: 'Льон' });
    });

    it('reuses the spelling of an existing size or color and the price of the variants that stay', async () => {
      const { id, l } = await createCoat();
      await prisma.productVariant.update({ where: { id: l.id }, data: { price: 1200 } });
      await patch(id, { variants: { delete: [l.id], create: [{ size: 's', color: 'black', stock: 1 }] } }).expect(200);
      expect((await variantsOf(id)).map((v) => `${v.color}:${v.size}:${v.price}`)).toEqual(['Black:M:1000', 'Black:s:1000']);
    });

    it('adds, updates and deletes variants, keeping ids and SKUs of the ones that stay', async () => {
      const { id, m, l } = await createCoat();
      await patch(id, {
        variants: {
          create: [{ size: 'M', color: 'Olive', stock: 7 }],
          update: [{ id: m.id, stock: 9, expectedStock: 5 }],
          delete: [l.id],
        },
      }).expect(200);

      const variants = await variantsOf(id);
      expect(variants).toHaveLength(2);
      expect(variants).toContainEqual({ id: m.id, sku: m.sku, size: 'M', color: 'Black', price: 1000, stock: 9 });
      expect(variants.find((v) => v.color === 'Olive')).toMatchObject({ size: 'M', price: 1000, stock: 7 });
    });

    it('answers 409 and saves nothing when stock changed since the panel was opened', async () => {
      const { id, m, l } = await createCoat();
      await placeOrder(m.id, 1);
      await patch(id, {
        name: 'Не зберегти',
        price: 1,
        variants: {
          create: [{ size: 'S', color: 'Black', stock: 1 }],
          update: [{ id: m.id, stock: 10, expectedStock: 5 }],
          delete: [l.id],
        },
      }).expect(409);

      const { body } = await get(id).expect(200);
      expect(body.name).toBe('Парка');
      expect(body.variants).toHaveLength(2);
      expect(body.variants.every((v: Variant) => v.price === 1000)).toBe(true);
      expect(await stockOf(m.id)).toBe(4);
    });

    it('answers 409 when a variant was deleted since the panel was opened', async () => {
      const { id, m } = await createCoat();
      await prisma.productVariant.delete({ where: { id: m.id } });
      await patch(id, { variants: { update: [{ id: m.id, stock: 9, expectedStock: 5 }] } }).expect(409);
    });

    it('applies a new price to every variant and otherwise leaves differing prices alone', async () => {
      const { id, m, l } = await createCoat();
      await prisma.productVariant.update({ where: { id: l.id }, data: { price: 1200 } });

      await patch(id, { name: 'Парка', variants: { update: [{ id: m.id, stock: 6, expectedStock: 5 }] } }).expect(200);
      expect((await variantsOf(id)).map((v) => v.price).sort()).toEqual([1000, 1200]);
      await patch(id, { variants: { create: [{ size: 'S', color: 'Black', stock: 1 }] } }).expect(400);

      await patch(id, { price: '1500', variants: { create: [{ size: 'S', color: 'Black', stock: 1 }] } }).expect(200);
      expect((await variantsOf(id)).map((v) => v.price)).toEqual([1500, 1500, 1500]);
    });

    it('rejects invalid variant changes without saving any part of them', async () => {
      const { id, m, l } = await createCoat();
      const other = await createCoat();
      const rejected = [
        { variants: { create: [{ size: 'm', color: 'black', stock: 1 }] } },
        { variants: { create: [{ size: 'S', color: 'Red', stock: 1 }, { size: 'S', color: 'Red', stock: 2 }] } },
        { variants: { create: [{ size: 'S', color: 'Red', stock: -1 }] } },
        { variants: { create: [{ size: ' ', color: 'Red', stock: 1 }] } },
        { variants: { update: [{ id: m.id, stock: 8 }] } },
        { variants: { update: [{ id: other.m.id, stock: 8, expectedStock: 5 }] } },
        { variants: { delete: [other.m.id] } },
        { variants: { delete: [m.id, l.id] } },
        { variants: { delete: [m.id], update: [{ id: m.id, stock: 8, expectedStock: 5 }] } },
        { price: 0 },
        { price: null },
        { price: 100_000_000 },
        { description: null },
        { brand: null },
        { variants: null },
        { variants: { create: null } },
        { variants: { update: [{ id: m.id, stock: 3_000_000_000, expectedStock: 5 }] } },
      ];
      for (const body of rejected) {
        const res = await patch(id, { name: 'Не зберегти', ...body });
        expect({ body, status: res.status }).toEqual({ body, status: 400 });
      }
      expect((await get(id)).body.name).toBe('Парка');
      expect((await variantsOf(id)).map((v) => `${v.size}:${v.stock}`).sort()).toEqual(['L:2', 'M:5']);
      expect(await stockOf(other.m.id)).toBe(5);
    });

    it('lets a deleted size be replaced in the same request', async () => {
      const { id, m, l } = await createCoat();
      await patch(id, { variants: { delete: [m.id, l.id], create: [{ size: 'M', color: 'Black', stock: 3 }] } }).expect(200);
      expect((await variantsOf(id)).map((v) => `${v.size}:${v.stock}:${v.price}`)).toEqual(['M:3:1000']);
    });

    it('keeps old orders readable after their variant is deleted', async () => {
      const { id, m } = await createCoat();
      const order = await placeOrder(m.id, 1);
      await patch(id, { variants: { delete: [m.id] } }).expect(200);
      const item = await prisma.orderItem.findFirstOrThrow({ where: { orderId: order.id } });
      expect(item).toMatchObject({ variantId: null, productName: 'Парка', sku: m.sku, size: 'M', color: 'Black' });
      expect(Number(item.price)).toBe(1000);
    });
  });
});
