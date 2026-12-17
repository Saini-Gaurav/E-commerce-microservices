import crypto from "crypto";
import { razorpay } from "../utils/razorpay.client";
import { findOrderInCache } from "../repositories/orderCache.repository";
import {
  createPaymentRecord,
  findPaymentByOrderId,
  findPaymentByRazorpayOrderId,
  markPaymentPaid,
  markPaymentFailed,
  PaymentRow,
  markPaymentRefunded 
} from "../repositories/payment.repository";
import { publishPaymentCompleted, publishPaymentFailed, publishRefundCompleted } from "../events/paymentEvents.publisher";
import { ServiceError } from "../utils/errors";

export interface PaymentResponse {
  id: string;
  orderId: string;
  razorpayOrderId: string;
  razorpayPaymentId: string | null;
  amount: number;
  currency: string;
  status: string;
  createdAt: Date;
}

function toPaymentResponse(row: PaymentRow): PaymentResponse {
  return {
    id: row.id,
    orderId: row.order_id,
    razorpayOrderId: row.razorpay_order_id,
    razorpayPaymentId: row.razorpay_payment_id,
    amount: Number(row.amount),
    currency: row.currency,
    status: row.status,
    createdAt: row.created_at,
  };
}

export interface InitiatePaymentResult extends PaymentResponse {
  razorpayKeyId: string;
}

export async function initiatePayment(
  userId: string,
  orderId: string
): Promise<InitiatePaymentResult> {
  const cachedOrder = await findOrderInCache(orderId);
  if (!cachedOrder) {
    throw new ServiceError("Order not found or not yet available for payment", 400);
  }

  if (cachedOrder.user_id !== userId) {
    throw new ServiceError("Order not found", 404);
  }

  const existing = await findPaymentByOrderId(orderId);
  if (existing && existing.status !== "FAILED") {
    return { ...toPaymentResponse(existing), razorpayKeyId: process.env.RAZORPAY_KEY_ID! };
  }

  const amount = Number(cachedOrder.total_price);

  const amountInPaise = Math.round(amount * 100);

  const razorpayOrder = await razorpay.orders.create({
    amount: amountInPaise,
    currency: "INR",
    receipt: orderId,
    payment_capture: true,
  });

  const payment = await createPaymentRecord({
    orderId,
    userId,
    razorpayOrderId: razorpayOrder.id,
    amount,
    currency: "INR",
  });

  return { ...toPaymentResponse(payment), razorpayKeyId: process.env.RAZORPAY_KEY_ID! };
}

export interface VerifyPaymentInput {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}

export async function verifyPayment(
  userId: string,
  input: VerifyPaymentInput
): Promise<PaymentResponse> {
  const payment = await findPaymentByRazorpayOrderId(input.razorpayOrderId);
  if (!payment) {
    throw new ServiceError("Payment record not found", 404);
  }
  if (payment.user_id !== userId) {
    throw new ServiceError("Payment record not found", 404);
  }
  if (payment.status === "PAID") {
    return toPaymentResponse(payment);
  }

  const expectedSignature = crypto
    .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET!)
    .update(`${input.razorpayOrderId}|${input.razorpayPaymentId}`)
    .digest("hex");

    if (expectedSignature !== input.razorpaySignature) {
  const failed = await markPaymentFailed(input.razorpayOrderId);
  if (failed) {
    await publishPaymentFailed(failed.order_id, failed.id, failed.user_id);
  }
  throw new ServiceError("Payment verification failed: invalid signature", 400);
}

  const updated = await markPaymentPaid(input.razorpayOrderId, input.razorpayPaymentId);
  if (!updated) {
    throw new ServiceError("Payment record not found", 404);
  }
  await publishPaymentCompleted(updated.order_id, updated.id, updated.user_id, Number(updated.amount));

  return toPaymentResponse(updated);
}

export async function getPaymentForOrder(userId: string, orderId: string): Promise<PaymentResponse> {
  const payment = await findPaymentByOrderId(orderId);
  if (!payment || payment.user_id !== userId) {
    throw new ServiceError("Payment not found", 404);
  }
  return toPaymentResponse(payment);
}

export async function markPaidFromWebhook(
  razorpayOrderId: string,
  razorpayPaymentId: string
): Promise<void> {
  const payment = await findPaymentByRazorpayOrderId(razorpayOrderId);
  if (!payment) {
    console.error(`Webhook for unknown razorpayOrderId: ${razorpayOrderId}`);
    return;
  }

  if (payment.status === "PAID") {
    console.log(`Webhook: payment ${payment.id} already marked PAID, skipping`);
    return;
  }

  const updated = await markPaymentPaid(razorpayOrderId, razorpayPaymentId);
  if (updated) {
    await publishPaymentCompleted(updated.order_id, updated.id, updated.user_id, Number(updated.amount));
    console.log(`Webhook: payment ${updated.id} marked PAID`);
  }
}

export async function markFailedFromWebhook(razorpayOrderId: string): Promise<void> {
  const payment = await findPaymentByRazorpayOrderId(razorpayOrderId);
  if (!payment) {
    console.error(`Webhook (failed) for unknown razorpayOrderId: ${razorpayOrderId}`);
    return;
  }

  if (payment.status !== "CREATED") {
    console.log(`Webhook: payment ${payment.id} already ${payment.status}, skipping failed-update`);
    return;
  }

  const updated = await markPaymentFailed(razorpayOrderId);
  if (updated) {
    await publishPaymentFailed(updated.order_id, updated.id, updated.user_id);
    console.log(`Webhook: payment ${updated.id} marked FAILED`);
  }
}

export async function refundPayment(orderId: string): Promise<PaymentResponse> {
  const payment = await findPaymentByOrderId(orderId);
  if (!payment) {
    throw new ServiceError("No payment found for this order", 404);
  }

  if (payment.status !== "PAID") {
    throw new ServiceError(`Cannot refund a payment with status ${payment.status}`, 400);
  }

  const refund = await razorpay.payments.refund(payment.razorpay_payment_id!, {});

  const updated = await markPaymentRefunded(orderId, refund.id);
  if (!updated) {
    throw new ServiceError("Failed to update payment record after refund", 500);
  }

  await publishRefundCompleted(updated.order_id, updated.id, updated.user_id);

  return toPaymentResponse(updated);
}