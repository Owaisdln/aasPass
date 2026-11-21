import { FulfillmentStatus } from '@prisma/client';
import { OrderItemReplacementResponseDto } from './order-item-replacement-response.dto';

export class OrderItemResponseDto {
  id: string;
  orderId: string;
  storeProductId: string;

  quantity: number;

  productNameSnapshot: string;
  unitSnapshot: string;

  mrpSnapshot: number;
  sellingPriceSnapshot: number;
  gstRateSnapshot: number;

  subtotal: number;

  fulfillmentStatus: FulfillmentStatus;

  replacements: OrderItemReplacementResponseDto[];

  createdAt: Date;
  updatedAt: Date;
}