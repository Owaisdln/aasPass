import { Prisma, RefundStatus } from '@prisma/client';

/**
 * How much of a payment can still be refunded.
 *
 * Counts refunds that are PENDING as well as PROCESSED, so repeated refund
 * requests can never add up to more than what was actually paid. FAILED
 * refunds don't count. `refundedAmount` on the payment is also respected in
 * case refunds were recorded outside the refunds table.
 */
export async function getRefundableAmount(
  tx: Prisma.TransactionClient,
  payment: {
    id: string;
    paidAmount: Prisma.Decimal;
    refundedAmount: Prisma.Decimal;
  },
): Promise<Prisma.Decimal> {
  const committed = await tx.refund.aggregate({
    where: {
      paymentId: payment.id,
      refundStatus: { in: [RefundStatus.PENDING, RefundStatus.PROCESSED] },
    },
    _sum: { refundAmount: true },
  });

  const committedAmount = committed._sum.refundAmount ?? new Prisma.Decimal(0);
  const alreadyRefunded = Prisma.Decimal.max(committedAmount, payment.refundedAmount);
  const refundable = payment.paidAmount.sub(alreadyRefunded);

  return refundable.isNegative() ? new Prisma.Decimal(0) : refundable;
}
