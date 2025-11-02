/**
 * Cache Service - In-memory caching with TTL support
 * 
 * @param {object} config
 * @param {object} config.app - Express app instance
 * @param {number} [config.defaultTTL=3600000] - Default TTL in milliseconds (default: 1 hour)
 * @param {number} [config.maxSize=1000] - Maximum number of cache entries
 * @param {Function} [config.keyGenerator] - Custom cache key generator
 * 
 * @returns {object} Service API with cache methods
 * 
 * Features:
 * - Time-to-live (TTL) support
 * - Maximum size limit with LRU eviction
 * - Automatic cleanup of expired entries
 * - Cache middleware for Express routes
 * - Manual cache control methods
 */
export function CacheService(config) {
  const {
    app,
    defaultTTL = 3600000, // 1 hour default
    maxSize = 1000,
    keyGenerator = null,
  } = config || {};

  if (!app) throw new Error("❌ Express app instance is required");

  // Cache store: Map<key, {value, expiresAt, accessedAt}>
  const cache = new Map();

  // Default key generator (uses method + path + query string)
  const defaultKeyGenerator = (req) => {
    const query = JSON.stringify(req.query || {});
    return `${req.method}:${req.path}:${query}`;
  };

  const getKey = keyGenerator || defaultKeyGenerator;

  // Cleanup expired entries
  const cleanup = () => {
    const now = Date.now();
    for (const [key, entry] of cache.entries()) {
      if (now > entry.expiresAt) {
        cache.delete(key);
      }
    }
  };

  // LRU eviction when max size is reached
  const evictLRU = () => {
    if (cache.size < maxSize) return;

    // Find least recently used entry
    let lruKey = null;
    let lruTime = Infinity;

    for (const [key, entry] of cache.entries()) {
      if (entry.accessedAt < lruTime) {
        lruTime = entry.accessedAt;
        lruKey = key;
      }
    }

    if (lruKey) {
      cache.delete(lruKey);
    }
  };

  // Run cleanup every 5 minutes
  setInterval(cleanup, 300000);

  // Cache middleware factory
  const createCacheMiddleware = (ttl = defaultTTL, customKeyGenerator = null) => {
    return async (req, res, next) => {
      const key = (customKeyGenerator || getKey)(req);
      const entry = cache.get(key);
      const now = Date.now();

      // Check if cache entry exists and is valid
      if (entry && now < entry.expiresAt) {
        // Update access time for LRU
        entry.accessedAt = now;
        
        // Send cached response
        return res.json(entry.value);
      }

      // Cache miss - intercept response
      const originalJson = res.json.bind(res);
      res.json = function (data) {
        // Store in cache
        evictLRU();
        cache.set(key, {
          value: data,
          expiresAt: now + ttl,
          accessedAt: now,
        });

        // Send original response
        return originalJson(data);
      };

      next();
    };
  };

  // Endpoint to get cache statistics
  app.get("/api/cache/stats", (req, res) => {
    const now = Date.now();
    let validEntries = 0;
    let expiredEntries = 0;

    for (const entry of cache.values()) {
      if (now < entry.expiresAt) {
        validEntries++;
      } else {
        expiredEntries++;
      }
    }

    res.json({
      size: cache.size,
      validEntries,
      expiredEntries,
      maxSize,
      defaultTTL: defaultTTL / 1000, // in seconds
    });
  });

  // Endpoint to clear cache
  app.delete("/api/cache/clear", (req, res) => {
    const count = cache.size;
    cache.clear();
    res.json({ message: "Cache cleared", entriesRemoved: count });
  });

  // Endpoint to delete specific cache entry
  app.delete("/api/cache/:key", (req, res) => {
    const key = decodeURIComponent(req.params.key);
    const existed = cache.delete(key);
    res.json({ 
      message: existed ? "Cache entry deleted" : "Cache entry not found",
      deleted: existed 
    });
  });

  console.log(`
💾 Cache Service initialized!
✅ Default TTL: ${defaultTTL / 1000}s
✅ Max size: ${maxSize} entries
✅ Endpoints:
   • GET /api/cache/stats (cache statistics)
   • DELETE /api/cache/clear (clear all cache)
   • DELETE /api/cache/:key (delete specific entry)
`);

  // Return API helper methods
  return {
    /**
     * Get value from cache
     */
    get: (key) => {
      const entry = cache.get(key);
      const now = Date.now();

      if (!entry || now > entry.expiresAt) {
        cache.delete(key); // Clean up expired entry
        return null;
      }

      // Update access time for LRU
      entry.accessedAt = now;
      return entry.value;
    },

    /**
     * Set value in cache
     */
    set: (key, value, ttl = defaultTTL) => {
      evictLRU();
      const now = Date.now();
      cache.set(key, {
        value,
        expiresAt: now + ttl,
        accessedAt: now,
      });
    },

    /**
     * Delete value from cache
     */
    delete: (key) => {
      return cache.delete(key);
    },

    /**
     * Clear all cache
     */
    clear: () => {
      cache.clear();
    },

    /**
     * Check if key exists and is valid
     */
    has: (key) => {
      const entry = cache.get(key);
      const now = Date.now();

      if (!entry || now > entry.expiresAt) {
        cache.delete(key);
        return false;
      }

      return true;
    },

    /**
     * Create cache middleware for routes
     */
    middleware: (ttl, customKeyGenerator) => {
      return createCacheMiddleware(ttl, customKeyGenerator);
    },

    /**
     * Get cache statistics
     */
    getStats: () => {
      const now = Date.now();
      let validEntries = 0;
      let expiredEntries = 0;

      for (const entry of cache.values()) {
        if (now < entry.expiresAt) {
          validEntries++;
        } else {
          expiredEntries++;
        }
      }

      return {
        size: cache.size,
        validEntries,
        expiredEntries,
        maxSize,
        defaultTTL: defaultTTL / 1000,
      };
    },
  };
}

