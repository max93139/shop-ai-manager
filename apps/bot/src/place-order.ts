import { prisma } from '@shop-ai/database';
import type { CartItem, CheckoutData, SessionData } from './index';
import { inLockOrder } from './lock-order';
import { serializeSession } from './session-storage';

/** A cart item that cannot be reserved; `variant` is null when it no longer exists. */
export class UnavailableItemError extends Error {
  constructor(
    readonly item: CartItem,
    readonly variant: { productName: string; stock: number } | null,
  ) {
    super('A cart item is unavailable');
    this.name = 'UnavailableItemError';
  }
}

export interface PlaceOrderInput {
  userId: string;
  cart: readonly CartItem[];
  checkoutData: CheckoutData;
  totalAmount: number;
  lowStockThreshold: number;
  session: { key: string; value: SessionData };
}

/**
 * Reserves the stock, stores the order with its notifications and saves the session with an emptied cart in one
 * transaction: if the cart outlived its order, a second confirmation would order it again.
 */
export async function placeOrder({ userId, cart, checkoutData, totalAmount, lowStockThreshold, session }: PlaceOrderInput) {
  return prisma.$transaction(async (tx) => {
    const snapshots = new Map<string, { productName: string; sku: string; size: string; color: string; image: string | null }>();
    const stockAlerts: Array<{ variantId: string; productName: string; size: string; color: string; stock: number }> = [];
    const failures = new Map<string, UnavailableItemError>();

    // 1. Atomically verify stock and decrement inventory using row-level locking
    for (const item of inLockOrder(cart)) {
      const updateRes = await tx.productVariant.updateMany({
        where: {
          id: item.variantId,
          stock: { gte: item.quantity },
        },
        data: {
          stock: {
            decrement: item.quantity,
          },
        },
      });

      if (updateRes.count === 0) {
        const variant = await tx.productVariant.findUnique({
          where: { id: item.variantId },
          include: { product: true },
        });

        failures.set(
          item.variantId,
          new UnavailableItemError(item, variant && { productName: variant.product?.name || item.productName, stock: variant.stock }),
        );
        continue;
      }

      const reserved = await tx.productVariant.findUnique({
        where: { id: item.variantId },
        include: { product: true },
      });
      snapshots.set(item.variantId, {
        productName: reserved?.product.name ?? item.productName,
        sku: reserved?.sku ?? '',
        size: reserved?.size ?? item.size,
        color: reserved?.color ?? item.color,
        image: reserved?.product.images[0] ?? null,
      });
      if (reserved && reserved.stock <= lowStockThreshold) {
        stockAlerts.push({
          variantId: reserved.id,
          productName: reserved.product.name,
          size: reserved.size,
          color: reserved.color,
          stock: reserved.stock,
        });
      }
    }

    // The customer is told about the first unavailable item of the cart, not the first one locked.
    const failed = cart.find((item) => failures.has(item.variantId));
    if (failed) throw failures.get(failed.variantId);

    // 3. Create the Order
    const created = await tx.order.create({
      data: {
        userId,
        status: 'PENDING',
        totalAmount,
        fullName: checkoutData.fullName,
        phone: checkoutData.phone,
        city: checkoutData.city,
        postOffice: checkoutData.postOffice,
        deliveryCityRef: checkoutData.cityRef,
        deliveryWarehouseRef: checkoutData.warehouseRef,
        items: {
          create: cart.map((i) => ({
            variantId: i.variantId,
            ...snapshots.get(i.variantId),
            quantity: i.quantity,
            price: i.price,
          })),
        },
      },
    });

    await tx.notification.createMany({
      data: [
        {
          kind: 'NEW_ORDER' as const,
          orderId: created.id,
          data: {
            orderNumber: `#${created.id.slice(0, 8).toUpperCase()}`,
            customerName: checkoutData.fullName ?? '',
            total: totalAmount,
            itemsCount: cart.reduce((acc, i) => acc + i.quantity, 0),
            city: checkoutData.city,
          },
        },
        ...stockAlerts.map((alert) => ({
          kind: alert.stock === 0 ? ('OUT_OF_STOCK' as const) : ('LOW_STOCK' as const),
          orderId: created.id,
          data: alert,
        })),
      ],
    });

    const value = serializeSession({ ...session.value, cart: [], checkoutStep: 'IDLE', checkoutData: {} });
    await tx.session.upsert({ where: { key: session.key }, update: { value }, create: { key: session.key, value } });

    return created;
  });
}
