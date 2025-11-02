import fs from "fs";
import path from "path";

/**
 * Logging Service - Request logging and monitoring
 * 
 * @param {object} config
 * @param {object} config.app - Express app instance
 * @param {boolean} [config.logRequests=true] - Enable request logging
 * @param {boolean} [config.logErrors=true] - Enable error logging
 * @param {boolean} [config.logToFile=false] - Save logs to file
 * @param {string} [config.logFilePath="./logs"] - Directory for log files
 * @param {boolean} [config.logResponseBody=false] - Include response body in logs
 * @param {string[]} [config.skipPaths=[]] - Paths to skip logging
 * @param {Function} [config.customLogger] - Custom logger function
 * 
 * @returns {object} Service API with logging methods
 * 
 * Features:
 * - HTTP request/response logging
 * - Error logging with stack traces
 * - File-based logging (optional)
 * - Customizable log format
 * - Path-based filtering
 * - Request/response time tracking
 */
export function LoggingService(config) {
  const {
    app,
    logRequests = true,
    logErrors = true,
    logToFile = false,
    logFilePath = "./logs",
    logResponseBody = false,
    skipPaths = [],
    customLogger = null,
  } = config || {};

  if (!app) throw new Error("❌ Express app instance is required");

  let logStream = null;

  if (logToFile) {
    // Ensure log directory exists
    const absoluteLogPath = path.resolve(logFilePath);
    if (!fs.existsSync(absoluteLogPath)) {
      fs.mkdirSync(absoluteLogPath, { recursive: true });
    }

    // Create log file with date
    const date = new Date().toISOString().split("T")[0];
    const logFile = path.join(absoluteLogPath, `app-${date}.log`);
    logStream = fs.createWriteStream(logFile, { flags: "a" });
  }

  // Helper to check if path should be skipped
  const shouldSkip = (url) => {
    return skipPaths.some((skipPath) => url.startsWith(skipPath));
  };

  // Format log entry
  const formatLog = (level, message, data = {}) => {
    const timestamp = new Date().toISOString();
    const logEntry = {
      timestamp,
      level,
      message,
      ...data,
    };

    const formatted = customLogger
      ? customLogger(logEntry)
      : `[${timestamp}] [${level}] ${message} ${
          Object.keys(data).length > 0 ? JSON.stringify(data) : ""
        }`;

    return { logEntry, formatted };
  };

  // Write log
  const writeLog = (level, message, data = {}) => {
    const { formatted } = formatLog(level, message, data);
    console.log(formatted);

    if (logStream) {
      logStream.write(formatted + "\n");
    }
  };

  // Request logging middleware
  if (logRequests) {
    app.use((req, res, next) => {
      if (shouldSkip(req.path)) {
        return next();
      }

      const startTime = Date.now();
      const originalSend = res.send.bind(res);
      const originalJson = res.json.bind(res);

      // Override send to capture response
      res.send = function (body) {
        const duration = Date.now() - startTime;
        const logData = {
          method: req.method,
          url: req.url,
          path: req.path,
          statusCode: res.statusCode,
          duration: `${duration}ms`,
          ip: req.ip || req.connection?.remoteAddress,
          userAgent: req.get("user-agent"),
        };

        if (logResponseBody && body) {
          try {
            logData.responseBody =
              typeof body === "string" ? body.substring(0, 500) : body;
          } catch (e) {
            // Ignore
          }
        }

        writeLog(
          res.statusCode >= 400 ? "ERROR" : "INFO",
          `${req.method} ${req.path} ${res.statusCode}`,
          logData
        );

        return originalSend(body);
      };

      res.json = function (body) {
        const duration = Date.now() - startTime;
        const logData = {
          method: req.method,
          url: req.url,
          path: req.path,
          statusCode: res.statusCode,
          duration: `${duration}ms`,
          ip: req.ip || req.connection?.remoteAddress,
          userAgent: req.get("user-agent"),
        };

        if (logResponseBody && body) {
          logData.responseBody = JSON.stringify(body).substring(0, 500);
        }

        writeLog(
          res.statusCode >= 400 ? "ERROR" : "INFO",
          `${req.method} ${req.path} ${res.statusCode}`,
          logData
        );

        return originalJson(body);
      };

      next();
    });
  }

  // Error logging middleware
  if (logErrors) {
    app.use((err, req, res, next) => {
      if (shouldSkip(req.path)) {
        return next(err);
      }

      const logData = {
        method: req.method,
        url: req.url,
        path: req.path,
        error: err.message,
        stack: err.stack,
        ip: req.ip || req.connection?.remoteAddress,
        userAgent: req.get("user-agent"),
      };

      writeLog("ERROR", `Error: ${err.message}`, logData);

      // Don't send error stack in production
      res.status(err.status || 500).json({
        error: err.message || "Internal server error",
        ...(process.env.NODE_ENV === "development" && { stack: err.stack }),
      });
    });
  }

  // Logs endpoint (for monitoring)
  app.get("/api/logs/stats", (req, res) => {
    res.json({
      logRequests,
      logErrors,
      logToFile,
      logFilePath: logToFile ? logFilePath : null,
      skipPaths,
    });
  });

  console.log(`
📝 Logging Service initialized!
✅ Request logging: ${logRequests ? "enabled" : "disabled"}
✅ Error logging: ${logErrors ? "enabled" : "disabled"}
✅ File logging: ${logToFile ? `enabled (${logFilePath})` : "disabled"}
✅ Endpoint: GET /api/logs/stats (logging statistics)
`);

  // Return API helper methods
  return {
    /**
     * Log an info message
     */
    info: (message, data) => writeLog("INFO", message, data),

    /**
     * Log a warning message
     */
    warn: (message, data) => writeLog("WARN", message, data),

    /**
     * Log an error message
     */
    error: (message, data) => writeLog("ERROR", message, data),

    /**
     * Log a debug message
     */
    debug: (message, data) => writeLog("DEBUG", message, data),

    /**
     * Format and return log entry (without writing)
     */
    formatLog: (level, message, data) => formatLog(level, message, data),

    /**
     * Close log stream (if file logging is enabled)
     */
    close: () => {
      if (logStream) {
        logStream.end();
      }
    },
  };
}

