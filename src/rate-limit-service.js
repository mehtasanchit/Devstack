/**
 * Rate Limiting Service - Prevents API abuse with configurable rate limits
 * 
 * @param {object} config
 * @param {object} config.app - Express app instance
 * @param {number} [config.windowMs=900000] - Time window in milliseconds (default: 15 minutes)
 * @param {number} [config.maxRequests=100] - Maximum requests per window
 * @param {string} [config.keyGenerator] - Custom key generator function (default: uses IP)
 * @param {Function} [config.skip] - Function to skip rate limiting for certain requests
 * @param {object} [config.store] - Custom store (default: in-memory Map)
 * 
 * @returns {object} Service API with helper methods
 * 
 * Features:
 * - In-memory storage (use Redis for distributed systems)
 * - Configurable time windows and request limits
 * - IP-based or custom key generation
 * - Automatic cleanup of expired entries
 * - Custom skip conditions
 */
export function RateLimitService(config) {
  const {
    app,
    windowMs = 900000, // 15 minutes default
    maxRequests = 100,
    keyGenerator = null,
    skip = null,
    store = null,
  } = config || {};

  if (!app) throw new Error("❌ Express app instance is required");

  // In-memory store (Map<key, {count, resetTime}>)
  const requestStore = store || new Map();

  // Default key generator (uses IP address)
  const defaultKeyGenerator = (req) => {
    return (
      req.ip ||
      req.connection?.remoteAddress ||
      req.socket?.remoteAddress ||
      "unknown"
    );
  };

  const getKey = keyGenerator || defaultKeyGenerator;

  // Cleanup expired entries periodically
  const cleanup = () => {
    const now = Date.now();
    for (const [key, value] of requestStore.entries()) {
      if (now > value.resetTime) {
        requestStore.delete(key);
      }
    }
  };

  // Run cleanup every minute
  setInterval(cleanup, 60000);

  // Rate limit middleware factory
  const createRateLimiter = (customWindowMs, customMaxRequests) => {
    const window = customWindowMs || windowMs;
    const max = customMaxRequests || maxRequests;

    return (req, res, next) => {
      // Check if request should be skipped
      if (skip && skip(req)) {
        return next();
      }

      const key = getKey(req);
      const now = Date.now();
      const record = requestStore.get(key);

      if (!record || now > record.resetTime) {
        // First request or window expired, create new record
        requestStore.set(key, {
          count: 1,
          resetTime: now + window,
        });
        return next();
      }

      if (record.count >= max) {
        // Rate limit exceeded
        const retryAfter = Math.ceil((record.resetTime - now) / 1000);
        res.status(429).json({
          error: "Too many requests",
          message: `Rate limit exceeded. Try again in ${retryAfter} seconds.`,
          retryAfter,
          resetTime: new Date(record.resetTime).toISOString(),
        });
        return;
      }

      // Increment counter
      record.count++;
      requestStore.set(key, record);

      // Add rate limit headers
      res.set({
        "X-RateLimit-Limit": max,
        "X-RateLimit-Remaining": max - record.count,
        "X-RateLimit-Reset": new Date(record.resetTime).toISOString(),
      });

      next();
    };
  };

  // Apply rate limiting to all routes by default
  app.use(createRateLimiter());

  // Endpoint to check current rate limit status
  app.get("/api/rate-limit/status", (req, res) => {
    const key = getKey(req);
    const record = requestStore.get(key);
    const now = Date.now();

    if (!record || now > record.resetTime) {
      return res.json({
        remaining: maxRequests,
        limit: maxRequests,
        resetTime: new Date(now + windowMs).toISOString(),
      });
    }

    res.json({
      remaining: maxRequests - record.count,
      limit: maxRequests,
      resetTime: new Date(record.resetTime).toISOString(),
    });
  });

  console.log(`
🚦 Rate Limiting Service initialized!
✅ Window: ${windowMs / 1000}s
✅ Max requests per window: ${maxRequests}
✅ Endpoint: GET /api/rate-limit/status (check your rate limit status)
`);

  // Return API helper methods
  return {
    /**
     * Create a custom rate limiter middleware
     */
    createLimiter: (customWindowMs, customMaxRequests) => {
      return createRateLimiter(customWindowMs, customMaxRequests);
    },

    /**
     * Reset rate limit for a specific key
     */
    resetLimit: (key) => {
      requestStore.delete(key);
    },

    /**
     * Get current rate limit status for a key
     */
    getStatus: (key) => {
      const record = requestStore.get(key);
      const now = Date.now();

      if (!record || now > record.resetTime) {
        return {
          remaining: maxRequests,
          limit: maxRequests,
          resetTime: new Date(now + windowMs).toISOString(),
        };
      }

      return {
        remaining: maxRequests - record.count,
        limit: maxRequests,
        resetTime: new Date(record.resetTime).toISOString(),
      };
    },

    /**
     * Get the store (useful for custom implementations)
     */
    getStore: () => requestStore,
  };
}

