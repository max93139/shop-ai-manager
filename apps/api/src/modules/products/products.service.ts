import { Injectable, BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { brandOf, getStoreSettings, prisma, type Prisma } from '@shop-ai/database';
import type { CreateProductDto } from './dto/create-product.dto';
import type { UpdateVariantDto } from './dto/update-variant.dto';
import type { UpdateProductDto, VariantChangesDto } from './dto/update-product.dto';

/** Reads a stock value from a client map, rejecting anything that is not a whole number >= 0. */
function parseStock(value: unknown, key: string): number {
  const stock = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof stock !== 'number' || !Number.isInteger(stock) || stock < 0) {
    throw new BadRequestException(`Stock for "${key}" must be a whole number of 0 or more`);
  }
  return stock;
}

/** Latin part of the name plus a random suffix; names without Latin letters fall back to "item". */
function uniqueSlug(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)+/g, '');
  return `${base || 'item'}-${randomBytes(4).toString('hex')}`;
}

function generateSku(size: string, color: string): string {
  const random = Math.floor(10000 + Math.random() * 90000);
  const cleanSize = size.replace(/[^a-zA-Z0-9]/g, '').toUpperCase() || 'STD';
  const cleanColor = color.replace(/[^a-zA-Z0-9]/g, '').toUpperCase() || 'STD';
  return `SKU-${cleanSize}-${cleanColor}-${random}`;
}

const variantKey = ({ size, color }: { size: string; color: string }) =>
  `${color.trim().toLowerCase()}:::${size.trim().toLowerCase()}`;

/** Description without the legacy "Brand: X" text, which `brandOf` returns as the brand while the column is null. */
function descriptionOf(product: { brand: string | null; description: string | null }): string {
  const description = product.description ?? '';
  return (product.brand === null ? description.replace(/Brand:.*/i, '') : description).trim();
}

export interface ProductsQueryDto {
  page?: number;
  limit?: number;
  search?: string;
  category?: string;
  brand?: string;
  color?: string;
  size?: string;
  status?: 'all' | 'active' | 'low_stock' | 'out_of_stock';
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

@Injectable()
export class ProductsService {
  async getStorageStats() {
    const totalItems = await prisma.product.count();
    const totalCategories = await prisma.category.count();
    const products = await prisma.product.findMany({
      take: 20,
      orderBy: { createdAt: 'desc' },
      include: {
        category: true,
        variants: true,
      },
    });

    return {
      totalItems,
      totalCategories,
      products,
    };
  }

  async getProducts(query: ProductsQueryDto) {
    const { lowStockThreshold: low } = await getStoreSettings();
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 12));
    const skip = (page - 1) * limit;

    // Build WHERE clause for ProductVariant
    const where: any = {};
    const productWhere: any = {};

    // Search by product name
    if (query.search?.trim()) {
      productWhere.name = { contains: query.search.trim(), mode: 'insensitive' };
    }

    // Category filter (by category name)
    if (query.category?.trim()) {
      productWhere.category = { name: { equals: query.category.trim(), mode: 'insensitive' } };
    }

    if (query.brand?.trim()) {
      const brand = query.brand.trim();
      productWhere.OR = [
        { brand: { equals: brand, mode: 'insensitive' } },
        { brand: null, description: { contains: `Brand: ${brand}`, mode: 'insensitive' } },
      ];
    }

    if (Object.keys(productWhere).length > 0) {
      where.product = productWhere;
    }

    // Color filter
    if (query.color?.trim()) {
      where.color = { equals: query.color.trim(), mode: 'insensitive' };
    }

    // Size filter
    if (query.size?.trim()) {
      where.size = { equals: query.size.trim(), mode: 'insensitive' };
    }

    // Status filter (by stock level)
    if (query.status && query.status !== 'all') {
      switch (query.status) {
        case 'out_of_stock':
          where.stock = { equals: 0 };
          break;
        case 'low_stock':
          where.stock = { gt: 0, lte: low };
          break;
        case 'active':
          where.stock = { gt: low };
          break;
      }
    }

    const [items, totalCount] = await Promise.all([
      prisma.productVariant.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          product: {
            include: {
              category: true,
            },
          },
        },
      }),
      prisma.productVariant.count({ where }),
    ]);

    // Compute status counts for the tabs
    const baseWhere = { ...where };
    delete baseWhere.stock;

    const [activeCount, lowStockCount, outOfStockCount] = await Promise.all([
      prisma.productVariant.count({ where: { ...baseWhere, stock: { gt: low } } }),
      prisma.productVariant.count({ where: { ...baseWhere, stock: { gt: 0, lte: low } } }),
      prisma.productVariant.count({ where: { ...baseWhere, stock: { equals: 0 } } }),
    ]);

    const allCount = activeCount + lowStockCount + outOfStockCount;

    // Map items to a flat structure for the frontend
    const products = items.map((v) => {
      const brand = brandOf(v.product);

      let status: 'active' | 'low_stock' | 'out_of_stock' = 'active';
      if (v.stock === 0) status = 'out_of_stock';
      else if (v.stock <= low) status = 'low_stock';

      return {
        variantId: v.id,
        productId: v.product.id,
        name: v.product.name,
        sku: v.sku,
        category: v.product.category.name,
        brand,
        color: v.color,
        size: v.size,
        stock: v.stock,
        price: Number(v.price),
        status,
        images: v.product.images || [],
        createdAt: v.createdAt,
      };
    });

    return {
      products,
      totalCount,
      page,
      limit,
      totalPages: Math.ceil(totalCount / limit),
      statusCounts: {
        all: allCount,
        active: activeCount,
        low_stock: lowStockCount,
        out_of_stock: outOfStockCount,
      },
    };
  }

  async getFilterOptions() {
    const [categories, variants] = await Promise.all([
      prisma.category.findMany({ select: { name: true }, orderBy: { name: 'asc' } }),
      prisma.productVariant.findMany({
        select: { color: true, size: true, product: { select: { brand: true, description: true } } },
      }),
    ]);

    const categoryNames = categories.map((c) => c.name);

    const brands = new Set<string>();
    const colors = new Set<string>();
    const sizes = new Set<string>();

    for (const v of variants) {
      if (v.color && v.color !== 'Standard') colors.add(v.color);
      if (v.size && v.size !== 'One size') sizes.add(v.size);
      const brand = brandOf(v.product);
      if (brand) brands.add(brand);
    }

    return {
      categories: categoryNames,
      brands: Array.from(brands).sort(),
      colors: Array.from(colors).sort(),
      sizes: Array.from(sizes).sort(),
    };
  }

  async getProduct(productId: string) {
    const product = await prisma.product.findUnique({
      where: { id: productId },
      include: { category: true, variants: { orderBy: { createdAt: 'asc' } } },
    });
    if (!product) {
      throw new NotFoundException('Product not found');
    }
    return {
      id: product.id,
      name: product.name,
      category: product.category.name,
      brand: brandOf(product),
      description: descriptionOf(product),
      images: product.images,
      variants: product.variants.map(({ id, sku, size, color, price, stock }) => ({
        id,
        sku,
        size,
        color,
        price: Number(price),
        stock,
      })),
    };
  }

  async createProduct(dto: CreateProductDto) {
    const name = dto.name?.trim();
    if (!name) {
      throw new BadRequestException('Product name is required');
    }

    const categoryName = dto.category?.trim() || 'General';
    const rawPrice = dto.price;

    let fallbackStock = dto.inStock ?? 0;
    if (dto.colorStocks && Object.keys(dto.colorStocks).length > 0) {
      fallbackStock = Object.entries(dto.colorStocks).reduce((acc, [key, value]) => acc + parseStock(value, key), 0);
    }

    // Build and validate the variant matrix before anything is written.
    const sizes = dto.selectedSizes && dto.selectedSizes.length > 0 ? dto.selectedSizes : ['One size'];
    const colors = dto.selectedColors && dto.selectedColors.length > 0 ? dto.selectedColors : ['Standard'];

    const matrix: Array<{ size: string; color: string; stock: number }> = [];

    // Both maps may hold size and per-color keys; variantStocks wins on the same key.
    const stocks: Record<string, unknown> = { ...dto.sizeStocks, ...dto.variantStocks };

    for (const size of sizes) {
      // Once a size has per-color stocks, its size-only value is their total, not a default for blank colors.
      // Sizes may contain "_" (e.g. "X_L"), so the "color_size" form is only recognised for selected colors.
      const perColor =
        colors.length > 1 &&
        (Object.keys(stocks).some((key) => key.includes(':::') && key.slice(key.indexOf(':::') + 3) === size) ||
          colors.some((color) => `${color}_${size}` in stocks));

      for (const color of colors) {
        // Determine stock priority: color+size -> size -> colorStocks (color) -> fallbackStock
        let variantStock = perColor ? 0 : fallbackStock;
        const variantKey1 = `${color}:::${size}`;
        const variantKey2 = `${color}_${size}`;

        if (variantKey1 in stocks) {
          variantStock = parseStock(stocks[variantKey1], variantKey1);
        } else if (variantKey2 in stocks) {
          variantStock = parseStock(stocks[variantKey2], variantKey2);
        } else if (!perColor && size in stocks) {
          variantStock = parseStock(stocks[size], size);
        } else if (!perColor && dto.colorStocks && color in dto.colorStocks) {
          variantStock = parseStock(dto.colorStocks[color], color);
        }

        // Zero-stock variants are kept so the size can be restocked later and shows as sold out in the bot.
        matrix.push({ size, color, stock: variantStock });
      }
    }

    const slug = uniqueSlug(name);

    const categoryId = await this.findOrCreateCategory(categoryName);

    // 2. Create the product and its variants together
    const product = await prisma.$transaction(async (tx) => {
      const created = await tx.product.create({
        data: {
          name,
          slug,
          categoryId,
          brand: dto.brand?.trim() ?? '',
          description: dto.description?.trim() || null,
          images: dto.images || [],
        },
      });

      await tx.productVariant.createMany({
        data: matrix.map(({ size, color, stock }) => {
          return {
            productId: created.id,
            sku: generateSku(size, color),
            size,
            color,
            price: rawPrice,
            stock,
          };
        }),
      });

      return created;
    });

    return prisma.product.findUnique({
      where: { id: product.id },
      include: {
        category: true,
        variants: true,
      },
    });
  }

  /** Matches by name, ignoring case; slugs are only an identifier, since Cyrillic names produce an empty Latin slug. */
  private async findOrCreateCategory(
    categoryName: string,
    db: Prisma.TransactionClient = prisma,
  ): Promise<string> {
    const existing = await db.category.findFirst({
      where: { name: { equals: categoryName, mode: 'insensitive' } },
    });
    if (existing) return existing.id;

    const created = await db.category.create({
      data: { name: categoryName, slug: uniqueSlug(categoryName), description: `${categoryName} products` },
    });
    return created.id;
  }

  /** Saves product fields, the shared price and variant changes together, or nothing at all. */
  async updateProduct(productId: string, dto: UpdateProductDto) {
    return prisma.$transaction(async (tx) => {
      // Locked before reading: concurrent edits of one product run one after another, each seeing what the last one saved.
      // NO KEY UPDATE is the lock an UPDATE takes, so inserts that only reference the product are not blocked.
      await tx.$queryRaw`SELECT id FROM products WHERE id = ${productId} FOR NO KEY UPDATE`;
      const product = await tx.product.findUnique({ where: { id: productId } });
      if (!product) {
        throw new NotFoundException('Product not found');
      }

      const categoryId =
        dto.category !== undefined ? await this.findOrCreateCategory(dto.category.trim(), tx) : undefined;

      // While the column is null the brand may live in a legacy "Brand: X" description. Editing either field moves
      // it into the column, so neither value is lost. Otherwise only the fields that were sent are written.
      const editsBrand = dto.brand !== undefined;
      const editsDescription = dto.description !== undefined;
      const writesBrand = editsBrand || (editsDescription && product.brand === null);
      const writesDescription =
        editsDescription || (editsBrand && product.brand === null && /Brand:/i.test(product.description ?? ''));
      const brand = (dto.brand ?? brandOf(product)).trim();
      const description = (dto.description ?? descriptionOf(product)).trim() || null;

      const updated = await tx.product.update({
        where: { id: productId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(categoryId ? { categoryId } : {}),
          ...(writesBrand ? { brand } : {}),
          ...(writesDescription ? { description } : {}),
          ...(dto.images !== undefined ? { images: dto.images } : {}),
          updatedAt: new Date(),
        },
        include: { category: true },
      });

      if (dto.variants) {
        await this.applyVariantChanges(tx, productId, dto.variants, dto.price);
      }
      if (dto.price !== undefined) {
        await tx.productVariant.updateMany({ where: { productId }, data: { price: dto.price } });
      }

      return {
        productId: updated.id,
        name: updated.name,
        category: updated.category.name,
        brand: brandOf(updated),
        description: descriptionOf(updated),
        images: updated.images,
      };
    });
  }

  private async applyVariantChanges(
    tx: Prisma.TransactionClient,
    productId: string,
    changes: VariantChangesDto,
    price: number | undefined,
  ) {
    const { create = [], update = [], delete: deleted = [] } = changes;
    const current = await tx.productVariant.findMany({ where: { productId } });

    const touchedIds = [...update.map((v) => v.id), ...deleted];
    if (new Set(touchedIds).size !== touchedIds.length) {
      throw new BadRequestException('A variant can be changed only once per request');
    }
    const currentIds = new Set(current.map((v) => v.id));
    const unknownIds = touchedIds.filter((id) => !currentIds.has(id));
    if (unknownIds.length > 0) {
      if (await tx.productVariant.count({ where: { id: { in: unknownIds } } })) {
        throw new BadRequestException('Variant belongs to another product');
      }
      throw new ConflictException('A variant was deleted since the product was opened');
    }

    const kept = current.filter((v) => !deleted.includes(v.id));
    if (kept.length + create.length === 0) {
      throw new BadRequestException('A product needs at least one variant');
    }
    // "black" next to an existing "Black" would show up in the bot as a second color.
    const spelling = new Map(current.flatMap((v) => [v.size, v.color]).map((value) => [value.toLowerCase(), value]));
    const added = create.map(({ size, color, stock }) => ({
      size: spelling.get(size.toLowerCase()) ?? size,
      color: spelling.get(color.toLowerCase()) ?? color,
      stock,
    }));
    const combinations = new Set(kept.map(variantKey));
    for (const variant of added) {
      const key = variantKey(variant);
      if (combinations.has(key)) {
        throw new BadRequestException(`Variant ${variant.color} / ${variant.size} already exists`);
      }
      combinations.add(key);
    }

    for (const { id, stock, expectedStock } of update) {
      const { count } = await tx.productVariant.updateMany({
        where: { id, productId, stock: expectedStock },
        data: { stock },
      });
      if (count === 0) {
        throw new ConflictException('Stock changed since the product was opened');
      }
    }

    if (deleted.length > 0) {
      await tx.productVariant.deleteMany({ where: { id: { in: deleted }, productId } });
    }

    if (added.length > 0) {
      const currentPrices = new Set((kept.length > 0 ? kept : current).map((v) => Number(v.price)));
      if (price === undefined && currentPrices.size !== 1) {
        throw new BadRequestException('Set a price: existing variants have different prices');
      }
      const newPrice = price ?? [...currentPrices][0];
      await tx.productVariant.createMany({
        data: added.map(({ size, color, stock }) => ({
          productId,
          sku: generateSku(size, color),
          size,
          color,
          stock,
          price: newPrice,
        })),
      });
    }
  }

  async updateVariant(variantId: string, dto: UpdateVariantDto) {
    const variant = await prisma.productVariant.findUnique({
      where: { id: variantId },
    });

    if (!variant) {
      throw new BadRequestException('Product variant not found');
    }

    const dataToUpdate: { stock?: number; price?: number } = {};
    if (dto.stock !== undefined) {
      dataToUpdate.stock = dto.stock;
    }
    if (dto.price !== undefined) {
      dataToUpdate.price = dto.price;
    }

    const { lowStockThreshold: low } = await getStoreSettings();
    const updated = await prisma.productVariant.update({
      where: { id: variantId },
      data: dataToUpdate,
      include: {
        product: {
          include: {
            category: true,
          },
        },
      },
    });

    const brand = brandOf(updated.product);

    let status: 'active' | 'low_stock' | 'out_of_stock' = 'active';
    if (updated.stock === 0) status = 'out_of_stock';
    else if (updated.stock <= low) status = 'low_stock';

    return {
      variantId: updated.id,
      productId: updated.product.id,
      name: updated.product.name,
      sku: updated.sku,
      category: updated.product.category.name,
      brand,
      color: updated.color,
      size: updated.size,
      stock: updated.stock,
      price: Number(updated.price),
      status,
      images: updated.product.images || [],
      createdAt: updated.createdAt,
    };
  }

  async deleteVariant(variantId: string) {
    const variant = await prisma.productVariant.findUnique({
      where: { id: variantId },
    });

    if (!variant) {
      throw new BadRequestException('Product variant not found');
    }

    const productId = variant.productId;

    await prisma.productVariant.delete({
      where: { id: variantId },
    });

    const remainingCount = await prisma.productVariant.count({
      where: { productId },
    });

    if (remainingCount === 0) {
      await prisma.product.delete({
        where: { id: productId },
      });
    }

    return { success: true, variantId, productId };
  }
}
