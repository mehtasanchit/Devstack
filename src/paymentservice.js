import Razorpay from "razorpay";
import Stripe from "stripe";
import express from "express";

export function PaymentService(app, config) {
  const { 
    stripeSecretKey, 
    stripePublicKey, 
    razorpayKeyId, 
    razorpayKeySecret 
  } = config;

  if (!stripeSecretKey && !razorpayKeyId) {
    throw new Error("You must provide either Stripe or Razorpay credentials");
  }

  const stripe = stripeSecretKey ? new Stripe(stripeSecretKey) : null;
  const razorpay = razorpayKeyId
    ? new Razorpay({ key_id: razorpayKeyId, key_secret: razorpayKeySecret })
    : null;

  // ---------- Create Payment ----------
  app.post("/api/payment/create", express.json(), async (req, res) => {
    const { amount, currency = "INR", gateway } = req.body;

    try {
      if (gateway === "razorpay" && razorpay) {
        const order = await razorpay.orders.create({
          amount: amount * 100, // amount in paise
          currency,
        });
        res.json({
          provider: "razorpay",
          orderId: order.id,
          amount: order.amount,
          currency: order.currency,
          keyId: razorpayKeyId, // 🔑 frontend will need this
        });
      } 
      else if (gateway === "stripe" && stripe) {
        const paymentIntent = await stripe.paymentIntents.create({
          amount: amount * 100,
          currency,
          payment_method_types: ["card"],
        });
        res.json({
          provider: "stripe",
          clientSecret: paymentIntent.client_secret,
          publicKey: stripePublicKey, // 🔑 frontend uses this
        });
      } 
      else {
        res.status(400).json({ error: "Invalid gateway or missing credentials" });
      }
    } catch (err) {
      console.error("❌ Payment creation failed:", err);
      res.status(500).json({ error: "Payment creation failed" });
    }
  });

  // Payment verification endpoint (Razorpay)
  if (razorpay) {
    app.post("/api/payment/verify-razorpay", express.json(), async (req, res) => {
      try {
        const { orderId, paymentId, signature } = req.body;

        if (!orderId || !paymentId || !signature) {
          return res.status(400).json({
            error: "Missing required fields",
            message: "orderId, paymentId, and signature are required",
          });
        }

        const crypto = await import("crypto");
        const generatedSignature = crypto
          .createHmac("sha256", razorpayKeySecret)
          .update(`${orderId}|${paymentId}`)
          .digest("hex");

        if (generatedSignature === signature) {
          res.json({
            verified: true,
            message: "Payment verified successfully",
          });
        } else {
          res.status(400).json({
            verified: false,
            error: "Invalid signature",
            message: "Payment verification failed",
          });
        }
      } catch (err) {
        console.error("❌ Payment verification failed:", err);
        res.status(500).json({ error: "Payment verification failed", message: err.message });
      }
    });
  }

  // Payment status check endpoint (Stripe)
  if (stripe) {
    app.get("/api/payment/status/:paymentIntentId", express.json(), async (req, res) => {
      try {
        const { paymentIntentId } = req.params;
        const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId);

        res.json({
          id: paymentIntent.id,
          status: paymentIntent.status,
          amount: paymentIntent.amount,
          currency: paymentIntent.currency,
        });
      } catch (err) {
        console.error("❌ Payment status check failed:", err);
        res.status(500).json({ error: "Failed to retrieve payment status", message: err.message });
      }
    });
  }

  // ✅ Confirmation message
  console.log(`
🚀 Payment BaaS Service Initialized Successfully
   → Stripe:   ${stripe ? "✅ Enabled" : "❌ Disabled"}
   → Razorpay: ${razorpay ? "✅ Enabled" : "❌ Disabled"}
   → Endpoints:
      • POST /api/payment/create (create payment)
      ${razorpay ? "      • POST /api/payment/verify-razorpay (verify Razorpay payment)" : ""}
      ${stripe ? "      • GET /api/payment/status/:paymentIntentId (check Stripe payment status)" : ""}
`);
}

