import mongoose from "mongoose";

/**
 * Database CRUD Service - Dynamic model creation and CRUD operations
 * 
 * @param {object} config
 * @param {object} config.app - Express app instance
 * @param {boolean} [config.enableAutoId=true] - Automatically add _id field if not present
 * @param {string} [config.basePath="/api"] - Base path for all CRUD endpoints
 * @param {Function} [config.authMiddleware] - Optional authentication middleware
 * @param {object} [config.defaultOptions] - Default options for all operations
 * 
 * @returns {object} Service API with model creation and CRUD methods
 * 
 * Features:
 * - Dynamic model creation from schema definitions
 * - Full CRUD operations (Create, Read, Update, Delete)
 * - Automatic RESTful endpoint generation
 * - Query filtering, sorting, pagination
 * - Optional authentication middleware
 * - Bulk operations support
 */
export function DatabaseService(config) {
  const {
    app,
    enableAutoId = true,
    basePath = "/api",
    authMiddleware = null,
    defaultOptions = {},
  } = config || {};

  if (!app) throw new Error("❌ Express app instance is required");

  // Store registered models
  const registeredModels = new Map();

  // Helper: Create Mongoose model from schema definition
  const createModel = (name, schemaDefinition) => {
    // Check if model already exists
    if (mongoose.models[name]) {
      return mongoose.models[name];
    }

    const schema = new mongoose.Schema(schemaDefinition, {
      timestamps: true, // Automatically add createdAt and updatedAt
      ...defaultOptions,
    });

    // Add _id if enabled and not present
    if (enableAutoId && !schemaDefinition._id) {
      schema.add({ _id: mongoose.Schema.Types.ObjectId });
    }

    return mongoose.model(name, schema);
  };

  // Helper: Parse query parameters for filtering, sorting, pagination
  const parseQuery = (query) => {
    const {
      page = 1,
      limit = 10,
      sort = "-createdAt", // Default: newest first
      fields = null,
      ...filters
    } = query;

    // Build filter object (exclude pagination/sorting params)
    const filter = {};
    Object.keys(filters).forEach((key) => {
      if (!["page", "limit", "sort", "fields"].includes(key)) {
        // Support range queries: field_min, field_max, field_gte, field_lte
        if (key.endsWith("_min")) {
          const field = key.replace("_min", "");
          filter[field] = filter[field] || {};
          filter[field]["$gte"] = filters[key];
        } else if (key.endsWith("_max")) {
          const field = key.replace("_max", "");
          filter[field] = filter[field] || {};
          filter[field]["$lte"] = filters[key];
        } else if (key.endsWith("_gte")) {
          const field = key.replace("_gte", "");
          filter[field] = filter[field] || {};
          filter[field]["$gte"] = filters[key];
        } else if (key.endsWith("_lte")) {
          const field = key.replace("_lte", "");
          filter[field] = filter[field] || {};
          filter[field]["$lte"] = filters[key];
        } else if (key.endsWith("_like")) {
          // Text search
          const field = key.replace("_like", "");
          filter[field] = new RegExp(filters[key], "i");
        } else {
          filter[key] = filters[key];
        }
      }
    });

    return {
      filter,
      page: parseInt(page),
      limit: parseInt(limit),
      sort: sort.split(",").join(" "), // Convert "field1,field2" to "field1 field2"
      fields: fields ? fields.split(",").join(" ") : null,
    };
  };

  // Register a model and create CRUD endpoints
  const registerModel = (modelName, schemaDefinition, options = {}) => {
    const {
      path = modelName.toLowerCase(),
      requireAuth = false,
      allowedMethods = ["GET", "POST", "PUT", "DELETE"],
      customMiddleware = [],
    } = options;

    // Create model
    const Model = createModel(modelName, schemaDefinition);
    registeredModels.set(modelName, { Model, path, schemaDefinition });

    const routePath = `${basePath}/${path}`;
    const itemPath = `${basePath}/${path}/:id`;

    // Middleware chain
    const middleware = [];
    if (requireAuth && authMiddleware) {
      middleware.push(authMiddleware);
    }
    middleware.push(...customMiddleware);

    // CREATE - POST /api/{path}
    if (allowedMethods.includes("POST")) {
      app.post(routePath, ...middleware, async (req, res) => {
        try {
          const document = new Model(req.body);
          const saved = await document.save();
          res.status(201).json({
            success: true,
            data: saved,
            message: `${modelName} created successfully`,
          });
        } catch (err) {
          if (err.name === "ValidationError") {
            return res.status(400).json({
              success: false,
              error: "Validation Error",
              message: Object.values(err.errors).map((e) => e.message).join(", "),
            });
          }
          res.status(500).json({
            success: false,
            error: "Creation failed",
            message: err.message,
          });
        }
      });
    }

    // READ ALL - GET /api/{path} (with pagination, filtering, sorting)
    if (allowedMethods.includes("GET")) {
      app.get(routePath, ...middleware, async (req, res) => {
        try {
          const { filter, page, limit, sort, fields } = parseQuery(req.query);

          const query = Model.find(filter);
          if (sort) query.sort(sort);
          if (fields) query.select(fields);

          const skip = (page - 1) * limit;
          const [data, total] = await Promise.all([
            query.skip(skip).limit(limit).lean(),
            Model.countDocuments(filter),
          ]);

          res.json({
            success: true,
            data,
            pagination: {
              page,
              limit,
              total,
              pages: Math.ceil(total / limit),
            },
          });
        } catch (err) {
          res.status(500).json({
            success: false,
            error: "Fetch failed",
            message: err.message,
          });
        }
      });

      // READ ONE - GET /api/{path}/:id
      app.get(itemPath, ...middleware, async (req, res) => {
        try {
          const { id } = req.params;
          const document = await Model.findById(id);

          if (!document) {
            return res.status(404).json({
              success: false,
              error: "Not Found",
              message: `${modelName} not found`,
            });
          }

          res.json({
            success: true,
            data: document,
          });
        } catch (err) {
          if (err.name === "CastError") {
            return res.status(400).json({
              success: false,
              error: "Invalid ID",
              message: "Invalid document ID format",
            });
          }
          res.status(500).json({
            success: false,
            error: "Fetch failed",
            message: err.message,
          });
        }
      });
    }

    // UPDATE - PUT /api/{path}/:id
    if (allowedMethods.includes("PUT")) {
      app.put(itemPath, ...middleware, async (req, res) => {
        try {
          const { id } = req.params;
          const options = { new: true, runValidators: true };
          const document = await Model.findByIdAndUpdate(id, req.body, options);

          if (!document) {
            return res.status(404).json({
              success: false,
              error: "Not Found",
              message: `${modelName} not found`,
            });
          }

          res.json({
            success: true,
            data: document,
            message: `${modelName} updated successfully`,
          });
        } catch (err) {
          if (err.name === "CastError") {
            return res.status(400).json({
              success: false,
              error: "Invalid ID",
              message: "Invalid document ID format",
            });
          }
          if (err.name === "ValidationError") {
            return res.status(400).json({
              success: false,
              error: "Validation Error",
              message: Object.values(err.errors).map((e) => e.message).join(", "),
            });
          }
          res.status(500).json({
            success: false,
            error: "Update failed",
            message: err.message,
          });
        }
      });
    }

    // DELETE - DELETE /api/{path}/:id
    if (allowedMethods.includes("DELETE")) {
      app.delete(itemPath, ...middleware, async (req, res) => {
        try {
          const { id } = req.params;
          const document = await Model.findByIdAndDelete(id);

          if (!document) {
            return res.status(404).json({
              success: false,
              error: "Not Found",
              message: `${modelName} not found`,
            });
          }

          res.json({
            success: true,
            message: `${modelName} deleted successfully`,
            data: document,
          });
        } catch (err) {
          if (err.name === "CastError") {
            return res.status(400).json({
              success: false,
              error: "Invalid ID",
              message: "Invalid document ID format",
            });
          }
          res.status(500).json({
            success: false,
            error: "Deletion failed",
            message: err.message,
          });
        }
      });
    }
  };

  // Bulk operations endpoint
  app.post(`${basePath}/bulk/:modelName`, async (req, res) => {
    try {
      const { modelName } = req.params;
      const { operation, data, filter } = req.body;

      if (!registeredModels.has(modelName)) {
        return res.status(404).json({
          success: false,
          error: "Model not found",
          message: `Model '${modelName}' is not registered`,
        });
      }

      const { Model } = registeredModels.get(modelName);

      let result;
      switch (operation) {
        case "create":
          result = await Model.insertMany(data);
          res.json({
            success: true,
            count: result.length,
            data: result,
            message: `${result.length} documents created`,
          });
          break;

        case "update":
          if (!filter) {
            return res.status(400).json({
              success: false,
              error: "Missing filter",
              message: "Filter is required for bulk update",
            });
          }
          result = await Model.updateMany(filter, { $set: data });
          res.json({
            success: true,
            matched: result.matchedCount,
            modified: result.modifiedCount,
            message: `${result.modifiedCount} documents updated`,
          });
          break;

        case "delete":
          if (!filter) {
            return res.status(400).json({
              success: false,
              error: "Missing filter",
              message: "Filter is required for bulk delete",
            });
          }
          result = await Model.deleteMany(filter);
          res.json({
            success: true,
            deleted: result.deletedCount,
            message: `${result.deletedCount} documents deleted`,
          });
          break;

        default:
          res.status(400).json({
            success: false,
            error: "Invalid operation",
            message: "Operation must be 'create', 'update', or 'delete'",
          });
      }
    } catch (err) {
      res.status(500).json({
        success: false,
        error: "Bulk operation failed",
        message: err.message,
      });
    }
  });

  // List all registered models
  app.get(`${basePath}/models`, (req, res) => {
    const models = Array.from(registeredModels.keys()).map((name) => {
      const { path } = registeredModels.get(name);
      return {
        name,
        path: `${basePath}/${path}`,
        endpoints: {
          list: `GET ${basePath}/${path}`,
          get: `GET ${basePath}/${path}/:id`,
          create: `POST ${basePath}/${path}`,
          update: `PUT ${basePath}/${path}/:id`,
          delete: `DELETE ${basePath}/${path}/:id`,
        },
      };
    });

    res.json({
      success: true,
      data: models,
      count: models.length,
    });
  });

  console.log(`
🗄️  Database CRUD Service initialized!
✅ Base path: ${basePath}
✅ Endpoints:
   • POST ${basePath}/:model (register and create model)
   • GET ${basePath}/models (list all registered models)
   • POST ${basePath}/bulk/:modelName (bulk operations)
`);

  // Return API helper methods
  return {
    /**
     * Register a model with CRUD endpoints
     * @param {string} modelName - Name of the model (PascalCase recommended)
     * @param {object} schemaDefinition - Mongoose schema definition
     * @param {object} options - Configuration options
     */
    registerModel,

    /**
     * Get a registered model
     */
    getModel: (modelName) => {
      const registered = registeredModels.get(modelName);
      return registered ? registered.Model : null;
    },

    /**
     * Get all registered models
     */
    getRegisteredModels: () => Array.from(registeredModels.keys()),

    /**
     * Create a model without registering endpoints
     */
    createModel,

    /**
     * Parse query parameters for filtering, sorting, pagination
     */
    parseQuery,
  };
}

