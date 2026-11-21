import { ReplacementStatus } from '@prisma/client';

export class OrderItemReplacementResponseDto {
  id: string;
  originalStoreProductId: string;
  replacementStoreProductId: string;
  status: ReplacementStatus;
  replacementProductNameSnapshot: string;
  replacementUnitSnapshot: string;
  replacementMrpSnapshot: number;
  replacementSellingPriceSnapshot: number;
  replacementGstRateSnapshot: number;
  replacementSubtotal: number;
  merchantReason: string | null;
  customerResponse: string | null;
  requestedAt: Date;
  respondedAt: Date | null;
}
