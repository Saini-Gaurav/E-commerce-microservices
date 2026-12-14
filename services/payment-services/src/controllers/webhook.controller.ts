import { Request, Response } from "express";
import crypto from "crypto";
import * as paymentService from "../services/payment.service";

export async function razorpayWebhookHandler(req: Request, res: Response): Promise<void> {
  const signature = req.headers["x-razorpay-signature"] as string | undefined;

  if (!signature) {
    res.status(400).json({ message: "Missing signature" });
    return;
  }

  const expectedSignature = crypto
    .createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET!)
    .update(req.body)
    .digest("hex");

  if (expectedSignature !== signature) {
    console.error("Webhook signature mismatch - possible forged request");
    res.status(400).json({ message: "Invalid signature" });
    return;
  }

  const event = JSON.parse(req.body.toString());

  if (event.event === "payment.captured") {
    const razorpayOrderId = event.payload.payment.entity.order_id;
    const razorpayPaymentId = event.payload.payment.entity.id;

    await paymentService.markPaidFromWebhook(razorpayOrderId, razorpayPaymentId);
  } else if (event.event === "payment.failed") {
    const razorpayOrderId = event.payload.payment.entity.order_id;
    await paymentService.markFailedFromWebhook(razorpayOrderId);
  }
  res.status(200).json({ received: true });
}