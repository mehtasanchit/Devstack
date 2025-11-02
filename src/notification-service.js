// push-service.js
import webpush from "web-push";

/**
 * Attaches push notification endpoints to an existing Express app.
 *
 * @param {object} config
 * @param {object} config.app - Existing Express app instance
 * @param {string} config.publicKey - VAPID public key
 * @param {string} config.privateKey - VAPID private key
 * @param {string} [config.email="mailto:admin@example.com"] - Contact email for VAPID
 * @param {Array} [config.subscriptions=[]] - Optional external subscription store
 * @returns {object} API methods for sending push notifications
 *
 * * 🔐 VAPID Key Setup:
 * -------------------
 * VAPID (Voluntary Application Server Identification) authenticates your server
 * with browser push services. You need a public/private key pair.
 *
 * 👉 Generate keys once using:
 *     npx web-push generate-vapid-keys
 *
 * You’ll get:
 *     Public Key  → Used in frontend when calling pushManager.subscribe()
 *     Private Key → Kept secret on backend to sign push notifications
 */

export function PushNotificationService(config) {
  const {
    app,
    publicKey,
    privateKey,
    email = "mailto:admin@example.com",
    subscriptions = [],
  } = config;

  if (!app) throw new Error("❌ Missing Express app in config");
  if (!publicKey || !privateKey)
    throw new Error("❌ Missing VAPID keys in config");

  // Configure VAPID
  webpush.setVapidDetails(email, publicKey, privateKey);

  // ---- Endpoints ----
  app.post("/subscribe", (req, res) => {
    const subscription = req.body;
    if (!subscription || !subscription.endpoint)
      return res.status(400).json({ error: "Invalid subscription" });

    subscriptions.push(subscription);
    res.status(201).json({ message: "Subscription added" });
  });

  app.post("/send", async (req, res) => {
    const { title, body } = req.body;

    const payload = JSON.stringify({
      title: title || "New Notification",
      body: body || "You’ve received a new message!",
    });

    const results = await Promise.allSettled(
      subscriptions.map((sub) =>
        webpush.sendNotification(sub, payload).catch((err) => ({
          error: err.message,
        }))
      )
    );

    res.json({
      message: "Notifications sent",
      results,
    });
  });

  // ---- Startup Log ----
  console.log(`
🚀 Push Notification BaaS Service Active!
✅ Endpoints:
   • POST /subscribe — register client subscriptions
   • POST /send — broadcast push notifications
`);

  // ---- Return API methods ----
  return {
    /**
     * Send a push notification manually from code
     */
    async sendAll(payload) {
      const data = JSON.stringify(payload);
      const results = await Promise.allSettled(
        subscriptions.map((sub) =>
          webpush.sendNotification(sub, data).catch((err) => ({
            error: err.message,
          }))
        )
      );
      return results;
    },

    /**
     * Add a subscription manually from code
     */
    addSubscription(subscription) {
      subscriptions.push(subscription);
    },
  };
}
