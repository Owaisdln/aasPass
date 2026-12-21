import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import {
  CartStatus,
  FulfillmentStatus,
  FulfillmentType,
  InventoryReferenceType,
  InventoryTransactionType,
  OrderStatus,
  PaymentGateway,
  PaymentMethod,
  PaymentStatus,
  PaymentTransactionStatus,
  Prisma,
  RefundStatus,
  ReplacementStatus,
  StoreStatus,
} from '@prisma/client';

import { getRefundableAmount } from '../../payments/utils/refundable-amount';
import { CouponsService } from '../../coupons/services/coupons.service';
import { calculateDeliveryFee } from '../utils/delivery-fee';

import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { OrdersUpdatesGateway } from '../../realtime/orders-updates.gateway';

import { CreateOrderDto } from '../dto/create-order.dto';
import { CreateOrderItemReplacementDto } from '../dto/create-order-item-replacement.dto';
import { OrderResponseDto } from '../dto/order-response.dto';
import { RespondToOrderItemReplacementDto } from '../dto/respond-to-order-item-replacement.dto';
import { OrdersMapper } from '../mappers/orders.mapper';
import {
  ORDER_WITH_ITEMS_INCLUDE,
} from '../types/orders.types';
import { MAX_PRODUCT_QUANTITY } from '../constants';

const ORDER_WITH_INVENTORY_INCLUDE = {
  items: {
    include: {
      storeProduct: { include: { inventory: true } },
      replacements: {
        include: {
          replacementStoreProduct: { include: { inventory: true } },
        },
      },
    },
  },
} as const satisfies Prisma.OrderInclude;

type OrderWithInventory = Prisma.OrderGetPayload<{
  include: typeof ORDER_WITH_INVENTORY_INCLUDE;
}>;

const REPLACEMENT_ELIGIBLE_ORDER_STATUSES: OrderStatus[] = [
  OrderStatus.PENDING,
  OrderStatus.CONFIRMED,
  OrderStatus.PREPARING,
];

async function restoreOrderInventory(
  tx: Prisma.TransactionClient,
  order: OrderWithInventory,
  userId: string,
  source: string,
  notes: string,
): Promise<void> {
  for (const item of order.items) {
    if (item.fulfillmentStatus === FulfillmentStatus.CANCELLED) continue;

    const acceptedReplacement = item.replacements.find(
      (replacement) => replacement.status === ReplacementStatus.ACCEPTED,
    );
    const storeProduct =
      acceptedReplacement?.replacementStoreProduct ?? item.storeProduct;

    if (!storeProduct?.trackInventory || !storeProduct.inventory) continue;

    const inventory = storeProduct.inventory;
    const updatedInventory = await tx.inventory.updateMany({
      where: { id: inventory.id, version: inventory.version },
      data: {
        stockQuantity: { increment: item.quantity },
        version: { increment: 1 },
        lastStockUpdate: new Date(),
        updatedBy: userId,
      },
    });

    if (updatedInventory.count !== 1) {
      throw new ConflictException(
        `Inventory changed while updating order ${order.orderNumber}. Please try again.`,
      );
    }

    await tx.inventoryTransaction.create({
      data: {
        inventoryId: inventory.id,
        transactionType: InventoryTransactionType.RETURN,
        quantity: item.quantity,
        balanceAfterTransaction: inventory.stockQuantity + item.quantity,
        referenceType: InventoryReferenceType.ORDER,
        referenceId: order.id,
        source,
        notes,
        createdBy: userId,
      },
    });
  }
}

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly orderUpdates: OrdersUpdatesGateway,
    private readonly coupons: CouponsService,
  ) {}

  async create(
    userId: string,
    dto: CreateOrderDto,
  ): Promise<OrderResponseDto> {
    const order = await this.prisma.$transaction(
      async (tx) => {
        const cart = await tx.cart.findFirst({
          where: {
            userId,
            status: CartStatus.ACTIVE,
            deletedAt: null,
            items: {
              some: {},
            },
          },
          include: {
            items: {
              orderBy: {
                createdAt: 'asc',
              },
            },
            store: true,
          },
        });

        if (!cart) {
          throw new BadRequestException(
            'Active cart with items not found',
          );
        }

        if (!cart.items.length) {
          throw new BadRequestException(
            'Cannot create an order from an empty cart',
          );
        }

        const overLimitItem = cart.items.find(
          (item) => item.quantity > MAX_PRODUCT_QUANTITY,
        );
        if (overLimitItem) {
          throw new BadRequestException(
            `A maximum of ${MAX_PRODUCT_QUANTITY} units per product can be ordered`,
          );
        }

        if (!cart.store || cart.store.deletedAt) {
          throw new BadRequestException(
            'The selected store is no longer available',
          );
        }

        if (
          cart.store.status !== StoreStatus.ACTIVE ||
          !cart.store.isOpen
        ) {
          throw new ConflictException(
            'This store is currently offline and is not accepting orders.',
          );
        }

        const address =
          await tx.address.findFirst({
            where: {
              id: dto.addressId,
              userId,
              deletedAt: null,
            },
          });

        if (!address) {
          throw new NotFoundException(
            'Delivery address not found',
          );
        }

        const deliverySettings =
          await tx.storeDeliverySetting.findUnique({
            where: {
              storeId: cart.storeId,
            },
          });

        if (
          dto.fulfillmentType ===
            FulfillmentType.DELIVERY &&
          deliverySettings &&
          !deliverySettings.isDeliveryAvailable
        ) {
          throw new BadRequestException(
            'Delivery is not available for this store',
          );
        }

        if (
          dto.fulfillmentType ===
            FulfillmentType.PICKUP &&
          deliverySettings &&
          !deliverySettings.isPickupAvailable
        ) {
          throw new BadRequestException(
            'Pickup is not available for this store',
          );
        }


        const storeProductIds =
          cart.items.map(
            (item) => item.storeProductId,
          );

        const storeProducts =
          await tx.storeProduct.findMany({
            where: {
              id: {
                in: storeProductIds,
              },
              storeId: cart.storeId,
              deletedAt: null,
            },
            include: {
              masterProduct: true,
              inventory: true,
            },
          });

        if (
          storeProducts.length !==
          storeProductIds.length
        ) {
          throw new ConflictException(
            'One or more products in the cart are no longer available',
          );
        }

        const storeProductMap =
          new Map(
            storeProducts.map(
              (product) => [
                product.id,
                product,
              ],
            ),
          );

        let subtotal =
          new Prisma.Decimal(0);

        let taxAmount =
          new Prisma.Decimal(0);

        const orderItems =
          cart.items.map((cartItem) => {
            const storeProduct =
              storeProductMap.get(
                cartItem.storeProductId,
              );

            if (!storeProduct) {
              throw new ConflictException(
                `Product ${cartItem.storeProductId} is no longer available`,
              );
            }

            if (
              storeProduct.masterProduct
                .deletedAt
            ) {
              throw new ConflictException(
                `${cartItem.productNameSnapshot} is no longer available`,
              );
            }

            if (
              storeProduct.availabilityStatus !==
              'AVAILABLE'
            ) {
              throw new ConflictException(
                `${cartItem.productNameSnapshot} is no longer available`,
              );
            }

            // Charge the store's CURRENT price and GST rate, not the values
            // saved when the item was added to the cart (those can be stale,
            // e.g. a mistaken low price that the store has since fixed).
            const currentSellingPrice =
              new Prisma.Decimal(storeProduct.sellingPrice);
            const currentMrp =
              new Prisma.Decimal(storeProduct.mrp);
            const currentGstRate =
              new Prisma.Decimal(storeProduct.masterProduct.gstRate);

            const itemSubtotal =
              currentSellingPrice.mul(cartItem.quantity);

            const itemTax =
              itemSubtotal
                .mul(currentGstRate)
                .div(100);

            subtotal =
              subtotal.add(itemSubtotal);

            taxAmount =
              taxAmount.add(itemTax);

            return {
              storeProductId:
                cartItem.storeProductId,

              quantity:
                cartItem.quantity,

              productNameSnapshot:
                cartItem.productNameSnapshot,

              unitSnapshot:
                cartItem.unitSnapshot,

              mrpSnapshot:
                currentMrp,

              sellingPriceSnapshot:
                currentSellingPrice,

              gstRateSnapshot:
                currentGstRate,

              subtotal:
                itemSubtotal,

              fulfillmentStatus:
                FulfillmentStatus.PENDING,

              createdBy:
                userId,

              updatedBy:
                userId,
            };
          });

        // Minimum order is checked against the current prices too.
        if (
          deliverySettings &&
          subtotal.lessThan(
            deliverySettings.minimumOrderAmount,
          )
        ) {
          throw new BadRequestException(
            `Minimum order amount is ${deliverySettings.minimumOrderAmount.toString()}`,
          );
        }

        /*
         * Inventory deduction
         *
         * We do this inside the SAME transaction
         * as order creation.
         *
         * The schema does not have RESERVE/RELEASE
         * transaction types, so v1 uses SALE when
         * stock is consumed by an order.
         */
        for (const cartItem of cart.items) {
          const storeProduct =
            storeProductMap.get(
              cartItem.storeProductId,
            );

          if (!storeProduct) {
            throw new ConflictException(
              'Store product is no longer available',
            );
          }

          if (!storeProduct.trackInventory) {
            continue;
          }

          const inventory =
            storeProduct.inventory;

          if (!inventory) {
            throw new ConflictException(
              `Inventory is not configured for ${cartItem.productNameSnapshot}`,
            );
          }

          const requiredQuantity =
            cartItem.quantity;

          if (
            inventory.stockQuantity <
            requiredQuantity
          ) {
            throw new ConflictException(
              `Insufficient stock for ${cartItem.productNameSnapshot}`,
            );
          }

          const newStockQuantity =
            inventory.stockQuantity -
            requiredQuantity;

          const updatedInventory =
            await tx.inventory.updateMany({
              where: {
                id: inventory.id,

                version:
                  inventory.version,

                stockQuantity: {
                  gte: requiredQuantity,
                },
              },

              data: {
                stockQuantity: {
                  decrement:
                    requiredQuantity,
                },

                version: {
                  increment: 1,
                },

                lastStockUpdate:
                  new Date(),

                updatedBy:
                  userId,
              },
            });

          if (
            updatedInventory.count !== 1
          ) {
            throw new ConflictException(
              `Stock changed while placing the order for ${cartItem.productNameSnapshot}. Please try again.`,
            );
          }

          await tx.inventoryTransaction.create({
            data: {
              inventoryId:
                inventory.id,

              transactionType:
                InventoryTransactionType.SALE,

              quantity:
                requiredQuantity,

              balanceAfterTransaction:
                newStockQuantity,

              referenceType:
                InventoryReferenceType.ORDER,

              source:
                'ORDER_PLACEMENT',

              notes:
                `Stock consumed for order placement`,

              createdBy:
                userId,
            },
          });
        }

        const deliveryFee = calculateDeliveryFee(
          dto.fulfillmentType,
          subtotal,
          deliverySettings,
        );

        // Coupon: re-checked here against the real order (never trust the
        // app's preview). Percentage coupons discount the item total; free
        // delivery coupons discount exactly the delivery fee.
        let discountAmount = new Prisma.Decimal(0);
        let appliedCoupon: { id: string; code: string } | null = null;
        if (dto.couponCode) {
          const reserved = await this.coupons.reserveForOrder(tx, {
            code: dto.couponCode,
            userId,
            storeId: cart.storeId,
            subtotal,
            deliveryFee,
            isDelivery: dto.fulfillmentType === FulfillmentType.DELIVERY,
          });
          discountAmount = reserved.discount;
          appliedCoupon = { id: reserved.coupon.id, code: reserved.coupon.code };
        }

        const totalAmount =
          subtotal
            .sub(discountAmount)
            .add(taxAmount)
            .add(deliveryFee);

        const orderNumber =
          await this.generateOrderNumber(tx);

        const order =
          await tx.order.create({
            data: {
              userId,

              storeId:
                cart.storeId,

              addressId:
                address.id,

              orderNumber,

              status:
                OrderStatus.PENDING,

              fulfillmentType:
                dto.fulfillmentType,

              subtotal,

              discountAmount,

              couponCode: appliedCoupon?.code ?? null,

              taxAmount,

              deliveryFee,

              totalAmount,

              deliveryReceiverName:
                address.receiverName,

              deliveryPhone:
                address.receiverPhone,

              deliveryEmail:
                null,

              deliveryHouseNo:
                address.houseNo,

              deliveryStreet:
                address.street ?? '',

              deliveryArea:
                address.area,

              deliveryLandmark:
                address.landmark,

              deliveryCity:
                address.city,

              deliveryState:
                address.state,

              deliveryCountry:
                address.country,

              deliveryPincode:
                address.pincode,

              deliveryLatitude:
                address.latitude,

              deliveryLongitude:
                address.longitude,

              deliveryInstructions:
                dto.notes,

              createdBy:
                userId,

              updatedBy:
                userId,

              items: {
                create:
                  orderItems,
              },

              statusHistory: {
                create: {
                  previousStatus:
                    null,

                  newStatus:
                    OrderStatus.PENDING,

                  remarks:
                    'Order placed',

                  createdBy:
                    userId,
                },
              },
            },

            include:
              ORDER_WITH_ITEMS_INCLUDE,
          });

        if (appliedCoupon) {
          await this.coupons.recordRedemption(
            tx,
            appliedCoupon.id,
            userId,
            order.id,
            discountAmount,
          );
        }

        // Empty the cart once its items became an order. The cart row is
        // reused for this user+store, so leftover items would otherwise come
        // back the next time the customer adds something from this store.
        await tx.cartItem.deleteMany({
          where: { cartId: cart.id },
        });

        await tx.cart.update({
          where: {
            id: cart.id,
          },

          data: {
            status:
              CartStatus.CHECKED_OUT,

            subtotal: 0,
            discountAmount: 0,
            taxAmount: 0,
            deliveryFee: 0,
            totalAmount: 0,

            updatedBy:
              userId,
          },
        });

        return OrdersMapper.toResponse(
          order,
        );
      },
    );
    this.orderUpdates.notifyOrderCreated(order.storeId, order.id);
    return order;
  }

  async findStoreOrders(userId: string): Promise<OrderResponseDto[]> {
    const store = await this.resolveOwnStore(userId);
    const orders = await this.prisma.order.findMany({
      where: { storeId: store.id, deletedAt: null },
      include: ORDER_WITH_ITEMS_INCLUDE,
      orderBy: { placedAt: 'desc' },
    });

    return orders.map((order) => OrdersMapper.toResponse(order));
  }

  async findStoreOrder(
    userId: string,
    orderId: string,
  ): Promise<OrderResponseDto> {
    const store = await this.resolveOwnStore(userId);
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, storeId: store.id, deletedAt: null },
      include: ORDER_WITH_ITEMS_INCLUDE,
    });

    if (!order) throw new NotFoundException('Order not found');
    return OrdersMapper.toResponse(order);
  }

  async updateStoreOrderStatus(
    userId: string,
    orderId: string,
    status: OrderStatus,
    remarks?: string,
  ): Promise<OrderResponseDto> {
    const store = await this.resolveOwnStore(userId);
    const updated = await this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findFirst({
        where: { id: orderId, storeId: store.id, deletedAt: null },
        include: ORDER_WITH_INVENTORY_INCLUDE,
      });

      if (!order) throw new NotFoundException('Order not found');
      if (!this.getVendorOrderTransitions(order).includes(status)) {
        throw new ConflictException(
          `Order cannot be moved from ${order.status} to ${status}`,
        );
      }

      if (
        status === OrderStatus.OUT_FOR_DELIVERY ||
        status === OrderStatus.READY_FOR_PICKUP
      ) {
        const pendingReplacements = await tx.orderItemReplacement.count({
          where: {
            orderItem: { orderId: order.id },
            status: ReplacementStatus.PENDING,
          },
        });
        if (pendingReplacements > 0) {
          throw new ConflictException(
            'Wait for the customer to respond to the replacement request before dispatching the order.',
          );
        }
      }

      if (status === OrderStatus.CANCELLED) {
        await restoreOrderInventory(
          tx,
          order,
          userId,
          `ORDER_REJECTED:${order.id}`,
          remarks ?? 'Stock restored after the store rejected the order',
        );
        await tx.orderItemReplacement.updateMany({
          where: {
            orderItem: { orderId: order.id },
            status: ReplacementStatus.PENDING,
          },
          data: {
            status: ReplacementStatus.CANCELLED,
            respondedAt: new Date(),
            updatedBy: userId,
          },
        });
      }

      const now = new Date();
      const changed = await tx.order.updateMany({
        where: { id: order.id, version: order.version, deletedAt: null },
        data: {
          status,
          ...(status === OrderStatus.CONFIRMED && { confirmedAt: now }),
          ...(status === OrderStatus.PREPARING && { packedAt: now }),
          ...(status === OrderStatus.OUT_FOR_DELIVERY && {
            outForDeliveryAt: now,
          }),
          ...(status === OrderStatus.DELIVERED && { deliveredAt: now }),
          ...(status === OrderStatus.CANCELLED && { cancelledAt: now }),
          updatedBy: userId,
          version: { increment: 1 },
        },
      });

      if (changed.count !== 1) {
        throw new ConflictException(
          'The order changed elsewhere. Refresh and try again.',
        );
      }

      await tx.orderStatusHistory.create({
        data: {
          orderId: order.id,
          previousStatus: order.status,
          newStatus: status,
          remarks:
            remarks ??
            (status === OrderStatus.CANCELLED
              ? 'Order rejected by the store'
              : `Order updated by the store to ${status}`),
          createdBy: userId,
        },
      });

      // Cash on delivery: handing over the order means the store collected
      // the cash, so settle the pending COD payment in the same transaction.
      if (status === OrderStatus.DELIVERED) {
        await this.settleCodPaymentOnDelivery(tx, order.id, userId, now);
      }

      // Rejected or failed orders: cancel an unpaid payment, or queue a
      // refund for one that was already paid.
      if (status === OrderStatus.CANCELLED || status === OrderStatus.FAILED) {
        await this.settlePaymentOnCancel(
          tx,
          order.id,
          userId,
          remarks ??
            (status === OrderStatus.CANCELLED
              ? 'Order rejected by the store'
              : 'Order could not be delivered'),
        );
      }

      const result = await tx.order.findUnique({
        where: { id: order.id },
        include: ORDER_WITH_ITEMS_INCLUDE,
      });
      if (!result) throw new NotFoundException('Order not found');
      return OrdersMapper.toResponse(result);
    });

    this.orderUpdates.notifyOrderUpdated(updated.userId, store.id, orderId);
    return updated;
  }

  /**
   * Marks a pending COD payment as PAID when the store delivers the order.
   * Mirrors PaymentsService.markCodAsPaid: payment -> PAID, a CASH/SUCCESS
   * transaction is recorded, and the order's paymentStatus becomes PAID.
   * Does nothing for online payments or when no pending COD payment exists.
   */
  private async settleCodPaymentOnDelivery(
    tx: Prisma.TransactionClient,
    orderId: string,
    userId: string,
    now: Date,
  ): Promise<void> {
    const payment = await tx.payment.findFirst({
      where: {
        orderId,
        paymentMethod: PaymentMethod.COD,
        paymentStatus: PaymentStatus.PENDING,
      },
    });
    if (!payment) return;

    await tx.payment.update({
      where: { id: payment.id },
      data: {
        paymentStatus: PaymentStatus.PAID,
        paidAmount: payment.payableAmount,
        paidAt: now,
        updatedBy: userId,
      },
    });

    await tx.paymentTransaction.create({
      data: {
        paymentId: payment.id,
        gateway: PaymentGateway.CASH,
        transactionStatus: PaymentTransactionStatus.SUCCESS,
        amount: payment.payableAmount,
        currency: payment.currency,
        processedAt: now,
        createdBy: userId,
      },
    });

    await tx.order.update({
      where: { id: orderId },
      data: { paymentStatus: PaymentStatus.PAID, updatedBy: userId },
    });
  }

  /**
   * Keeps the payment consistent when an order is cancelled or fails.
   * - Not paid yet (PENDING / AUTHORIZED, e.g. cash on delivery): the payment
   *   and the order's paymentStatus become CANCELLED.
   * - Already paid: a PENDING refund is queued for whatever is still
   *   refundable, so the money is returned through the normal refund flow.
   */
  private async settlePaymentOnCancel(
    tx: Prisma.TransactionClient,
    orderId: string,
    userId: string,
    reason: string,
  ): Promise<void> {
    // The coupon use goes back to the customer whatever the payment state.
    await this.coupons.releaseForOrder(tx, orderId);

    const payment = await tx.payment.findUnique({ where: { orderId } });
    if (!payment) return;

    if (
      payment.paymentStatus === PaymentStatus.PENDING ||
      payment.paymentStatus === PaymentStatus.AUTHORIZED
    ) {
      await tx.payment.update({
        where: { id: payment.id },
        data: { paymentStatus: PaymentStatus.CANCELLED, updatedBy: userId },
      });
      await tx.order.update({
        where: { id: orderId },
        data: { paymentStatus: PaymentStatus.CANCELLED, updatedBy: userId },
      });
      return;
    }

    if (
      payment.paymentStatus === PaymentStatus.PAID ||
      payment.paymentStatus === PaymentStatus.PARTIALLY_REFUNDED
    ) {
      const refundable = await getRefundableAmount(tx, payment);
      if (refundable.greaterThan(0)) {
        await tx.refund.create({
          data: {
            paymentId: payment.id,
            refundAmount: refundable,
            refundStatus: RefundStatus.PENDING,
            refundReason: reason,
            createdBy: userId,
            updatedBy: userId,
          },
        });
      }
    }
  }

  async proposeOrderItemReplacement(
    userId: string,
    orderId: string,
    orderItemId: string,
    dto: CreateOrderItemReplacementDto,
  ): Promise<OrderResponseDto> {
    const store = await this.resolveOwnStore(userId);
    const updated = await this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findFirst({
        where: { id: orderId, storeId: store.id, deletedAt: null },
        include: {
          ...ORDER_WITH_ITEMS_INCLUDE,
          items: {
            include: {
              replacements: {
                where: { status: ReplacementStatus.PENDING },
              },
            },
          },
        },
      });

      if (!order) throw new NotFoundException('Order not found');
      if (!REPLACEMENT_ELIGIBLE_ORDER_STATUSES.includes(order.status)) {
        throw new ConflictException(
          'A replacement cannot be proposed for an order that is no longer being prepared.',
        );
      }

      const item = order.items.find((candidate) => candidate.id === orderItemId);
      if (!item || item.fulfillmentStatus !== FulfillmentStatus.PENDING) {
        throw new ConflictException(
          'This order item is no longer eligible for replacement.',
        );
      }
      if (item.replacements.length) {
        throw new ConflictException(
          'A replacement is already awaiting the customer’s response.',
        );
      }
      if (item.storeProductId === dto.replacementStoreProductId) {
        throw new BadRequestException(
          'Choose a different product as the replacement.',
        );
      }

      const replacementProduct = await tx.storeProduct.findFirst({
        where: {
          id: dto.replacementStoreProductId,
          storeId: store.id,
          deletedAt: null,
          availabilityStatus: 'AVAILABLE',
          masterProduct: { deletedAt: null },
        },
        include: {
          masterProduct: { include: { unit: true } },
          inventory: true,
        },
      });
      if (!replacementProduct) {
        throw new NotFoundException(
          'The replacement product is not available in this store.',
        );
      }
      if (
        replacementProduct.trackInventory &&
        (replacementProduct.inventory?.stockQuantity ?? 0) < item.quantity
      ) {
        throw new ConflictException(
          'There is not enough stock to offer this replacement.',
        );
      }

      const subtotal = new Prisma.Decimal(replacementProduct.sellingPrice).mul(
        item.quantity,
      );
      await tx.orderItemReplacement.create({
        data: {
          orderItemId: item.id,
          replacementStoreProductId: replacementProduct.id,
          replacementProductNameSnapshot: replacementProduct.masterProduct.name,
          replacementUnitSnapshot: `${replacementProduct.masterProduct.unitValue.toString()} ${replacementProduct.masterProduct.unit.symbol}`,
          replacementMrpSnapshot: replacementProduct.mrp,
          replacementSellingPriceSnapshot: replacementProduct.sellingPrice,
          replacementGstRateSnapshot: replacementProduct.masterProduct.gstRate,
          replacementSubtotal: subtotal,
          merchantReason:
            dto.merchantReason?.trim() ||
            'The original item is unavailable. Please review this alternative.',
          createdBy: userId,
          updatedBy: userId,
        },
      });

      const result = await tx.order.findUnique({
        where: { id: order.id },
        include: ORDER_WITH_ITEMS_INCLUDE,
      });
      if (!result) throw new NotFoundException('Order not found');
      return OrdersMapper.toResponse(result);
    });

    this.orderUpdates.notifyOrderUpdated(updated.userId, store.id, orderId);
    return updated;
  }

  async respondToOrderItemReplacement(
    userId: string,
    orderId: string,
    replacementId: string,
    dto: RespondToOrderItemReplacementDto,
  ): Promise<OrderResponseDto> {
    const updated = await this.prisma.$transaction(async (tx) => {
      const replacement = await tx.orderItemReplacement.findFirst({
        where: {
          id: replacementId,
          status: ReplacementStatus.PENDING,
          orderItem: {
            orderId,
            order: { userId, deletedAt: null },
          },
        },
        include: {
          orderItem: {
            include: {
              order: true,
              storeProduct: { include: { inventory: true } },
            },
          },
          replacementStoreProduct: {
            include: {
              inventory: true,
            },
          },
        },
      });

      if (!replacement) {
        throw new NotFoundException('Pending replacement request not found');
      }
      const { orderItem } = replacement;
      const order = orderItem.order;
      if (
        !REPLACEMENT_ELIGIBLE_ORDER_STATUSES.includes(order.status) ||
        orderItem.fulfillmentStatus !== FulfillmentStatus.PENDING
      ) {
        throw new ConflictException(
          'This order item can no longer be changed.',
        );
      }

      const oldSubtotal = new Prisma.Decimal(orderItem.subtotal);
      const oldTax = new Prisma.Decimal(orderItem.sellingPriceSnapshot)
        .mul(orderItem.quantity)
        .mul(orderItem.gstRateSnapshot)
        .div(100);
      let subtotalDelta = oldSubtotal.negated();
      let taxDelta = oldTax.negated();

      if (dto.accept) {
        const replacementProduct = replacement.replacementStoreProduct;
        const inventory = replacementProduct.inventory;
        if (replacementProduct.trackInventory) {
          if (!inventory || inventory.stockQuantity < orderItem.quantity) {
            throw new ConflictException(
              'The replacement is no longer in stock. Contact the store for another option.',
            );
          }
          const changed = await tx.inventory.updateMany({
            where: {
              id: inventory.id,
              version: inventory.version,
              stockQuantity: { gte: orderItem.quantity },
            },
            data: {
              stockQuantity: { decrement: orderItem.quantity },
              version: { increment: 1 },
              lastStockUpdate: new Date(),
              updatedBy: userId,
            },
          });
          if (changed.count !== 1) {
            throw new ConflictException(
              'Replacement stock changed. Refresh and try again.',
            );
          }
          await tx.inventoryTransaction.create({
            data: {
              inventoryId: inventory.id,
              transactionType: InventoryTransactionType.SALE,
              quantity: orderItem.quantity,
              balanceAfterTransaction:
                inventory.stockQuantity - orderItem.quantity,
              referenceType: InventoryReferenceType.ORDER,
              referenceId: order.id,
              source: `ORDER_REPLACEMENT:${replacement.id}`,
              notes: 'Replacement item accepted by the customer',
              createdBy: userId,
            },
          });
        }

        subtotalDelta = new Prisma.Decimal(replacement.replacementSubtotal).sub(
          oldSubtotal,
        );
        const newTax = new Prisma.Decimal(
          replacement.replacementSellingPriceSnapshot,
        )
          .mul(orderItem.quantity)
          .mul(replacement.replacementGstRateSnapshot)
          .div(100);
        taxDelta = newTax.sub(oldTax);
      }

      const originalInventory = orderItem.storeProduct.inventory;
      if (orderItem.storeProduct.trackInventory && originalInventory) {
        const changed = await tx.inventory.updateMany({
          where: {
            id: originalInventory.id,
            version: originalInventory.version,
          },
          data: {
            stockQuantity: { increment: orderItem.quantity },
            version: { increment: 1 },
            lastStockUpdate: new Date(),
            updatedBy: userId,
          },
        });
        if (changed.count !== 1) {
          throw new ConflictException(
            'Original product stock changed. Refresh and try again.',
          );
        }
        await tx.inventoryTransaction.create({
          data: {
            inventoryId: originalInventory.id,
            transactionType: InventoryTransactionType.RETURN,
            quantity: orderItem.quantity,
            balanceAfterTransaction:
              originalInventory.stockQuantity + orderItem.quantity,
            referenceType: InventoryReferenceType.ORDER,
            referenceId: order.id,
            source: `ORDER_REPLACEMENT_RETURN:${replacement.id}`,
            notes: dto.accept
              ? 'Original item returned after replacement acceptance'
              : 'Original item returned after the customer declined the replacement',
            createdBy: userId,
          },
        });
      }

      const now = new Date();
      await tx.orderItemReplacement.update({
        where: { id: replacement.id },
        data: {
          status: dto.accept
            ? ReplacementStatus.ACCEPTED
            : ReplacementStatus.REJECTED,
          customerResponse:
            dto.customerResponse?.trim() ||
            (dto.accept
              ? 'Accepted the suggested replacement'
              : 'Declined the suggested replacement'),
          respondedAt: now,
          updatedBy: userId,
        },
      });
      await tx.orderItem.update({
        where: { id: orderItem.id },
        data: {
          fulfillmentStatus: dto.accept
            ? FulfillmentStatus.REPLACED
            : FulfillmentStatus.CANCELLED,
          updatedBy: userId,
        },
      });

      const subtotal = new Prisma.Decimal(order.subtotal).add(subtotalDelta);
      const taxAmount = new Prisma.Decimal(order.taxAmount).add(taxDelta);
      const orderChanged = await tx.order.updateMany({
        where: { id: order.id, version: order.version },
        data: {
          subtotal,
          taxAmount,
          totalAmount: subtotal
            .sub(order.discountAmount)
            .add(taxAmount)
            .add(order.deliveryFee),
          version: { increment: 1 },
          updatedBy: userId,
        },
      });
      if (orderChanged.count !== 1) {
        throw new ConflictException(
          'The order changed elsewhere. Refresh and try again.',
        );
      }

      const result = await tx.order.findUnique({
        where: { id: order.id },
        include: ORDER_WITH_ITEMS_INCLUDE,
      });
      if (!result) throw new NotFoundException('Order not found');
      return {
        order: OrdersMapper.toResponse(result),
        storeId: result.storeId,
      };
    });

    this.orderUpdates.notifyOrderUpdated(
      updated.order.userId,
      updated.storeId,
      orderId,
    );
    return updated.order;
  }

  async findAll(
    userId: string,
  ): Promise<OrderResponseDto[]> {
    const orders =
      await this.prisma.order.findMany({
        where: {
          userId,
          deletedAt: null,
        },

        include:
          ORDER_WITH_ITEMS_INCLUDE,

        orderBy: {
          placedAt: 'desc',
        },
      });

    return orders.map((order) => OrdersMapper.toResponse(order));
  }

  async findOne(
    userId: string,
    orderId: string,
  ): Promise<OrderResponseDto> {
    const order =
      await this.prisma.order.findFirst({
        where: {
          id: orderId,
          userId,
          deletedAt: null,
        },

        include:
          ORDER_WITH_ITEMS_INCLUDE,
      });

    if (!order) {
      throw new NotFoundException(
        'Order not found',
      );
    }

    return OrdersMapper.toResponse(
      order,
    );
  }

  async cancel(
    userId: string,
    orderId: string,
    reason?: string,
  ): Promise<OrderResponseDto> {
    const updated = await this.prisma.$transaction(
      async (tx) => {
        const order =
          await tx.order.findFirst({
            where: {
              id: orderId,
              userId,
              deletedAt: null,
            },

            include: ORDER_WITH_INVENTORY_INCLUDE,
          });

        if (!order) {
          throw new NotFoundException(
            'Order not found',
          );
        }

        const cancellableStatuses:
          OrderStatus[] = [
            OrderStatus.PENDING,
            OrderStatus.CONFIRMED,
            OrderStatus.PREPARING,
          ];

        if (
          !cancellableStatuses.includes(
            order.status,
          )
        ) {
          throw new ConflictException(
            `Order cannot be cancelled from ${order.status} status`,
          );
        }

        // Flip the status FIRST, and only if nobody changed the order since we
        // read it (same optimistic `version` check the store uses). If the
        // store dispatched it at the same moment, this matches 0 rows and we
        // stop before touching stock — dispatched goods are never restocked.
        const changed = await tx.order.updateMany({
          where: {
            id: order.id,
            version: order.version,
            status: { in: cancellableStatuses },
            deletedAt: null,
          },
          data: {
            status: OrderStatus.CANCELLED,
            cancelledAt: new Date(),
            updatedBy: userId,
            version: { increment: 1 },
          },
        });

        if (changed.count !== 1) {
          throw new ConflictException(
            'This order was just updated by the store and can no longer be cancelled here. Refresh and try again.',
          );
        }

        await tx.orderStatusHistory.create({
          data: {
            orderId: order.id,
            previousStatus: order.status,
            newStatus: OrderStatus.CANCELLED,
            remarks: reason ?? 'Order cancelled by customer',
            createdBy: userId,
          },
        });

        await restoreOrderInventory(
          tx,
          order,
          userId,
          `ORDER_CANCELLATION:${order.id}`,
          'Stock restored after order cancellation',
        );
        await tx.orderItemReplacement.updateMany({
          where: {
            orderItem: { orderId: order.id },
            status: ReplacementStatus.PENDING,
          },
          data: {
            status: ReplacementStatus.CANCELLED,
            respondedAt: new Date(),
            updatedBy: userId,
          },
        });

        await this.settlePaymentOnCancel(
          tx,
          order.id,
          userId,
          reason ?? 'Order cancelled by customer',
        );

        const updated =
          await tx.order.findUnique({
            where: {
              id: order.id,
            },

            include:
              ORDER_WITH_ITEMS_INCLUDE,
          });

        if (!updated) {
          throw new NotFoundException(
            'Order not found after cancellation',
          );
        }

        return OrdersMapper.toResponse(
          updated,
        );
      },
    );
    this.orderUpdates.notifyOrderUpdated(updated.userId, updated.storeId, orderId);
    return updated;
  }

  private async resolveOwnStore(userId: string) {
    const store = await this.prisma.store.findFirst({
      where: { ownerId: userId, deletedAt: null },
      select: { id: true },
    });
    if (!store) throw new NotFoundException('Store not found');
    return store;
  }

  private getVendorOrderTransitions(order: {
    status: OrderStatus;
    fulfillmentType: FulfillmentType;
  }): OrderStatus[] {
    switch (order.status) {
      case OrderStatus.PENDING:
        return [OrderStatus.CONFIRMED, OrderStatus.CANCELLED];
      case OrderStatus.CONFIRMED:
        return [OrderStatus.PREPARING, OrderStatus.CANCELLED];
      case OrderStatus.PREPARING:
        return [
          order.fulfillmentType === FulfillmentType.PICKUP
            ? OrderStatus.READY_FOR_PICKUP
            : OrderStatus.OUT_FOR_DELIVERY,
        ];
      case OrderStatus.READY_FOR_PICKUP:
      case OrderStatus.OUT_FOR_DELIVERY:
        return [OrderStatus.DELIVERED, OrderStatus.FAILED];
      default:
        return [];
    }
  }

  private async generateOrderNumber(
    tx: Prisma.TransactionClient,
  ): Promise<string> {
    const timestamp =
      Date.now()
        .toString(36)
        .toUpperCase();

    const random =
      Math.random()
        .toString(36)
        .substring(2, 8)
        .toUpperCase();

    const orderNumber =
      `ORD-${timestamp}-${random}`;

    const existing =
      await tx.order.findUnique({
        where: {
          orderNumber,
        },

        select: {
          id: true,
        },
      });

    if (existing) {
      return this.generateOrderNumber(tx);
    }

    return orderNumber;
  }
}