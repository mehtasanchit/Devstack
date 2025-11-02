import multer from "multer";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * File Upload Service - Handles file uploads with configurable storage options
 * 
 * @param {object} config
 * @param {object} config.app - Express app instance
 * @param {string} [config.uploadDir="./uploads"] - Directory to store uploaded files
 * @param {number} [config.maxFileSize=5242880] - Max file size in bytes (default: 5MB)
 * @param {string[]} [config.allowedMimeTypes] - Allowed MIME types (e.g., ['image/jpeg', 'image/png'])
 * @param {string[]} [config.allowedExtensions] - Allowed file extensions (e.g., ['.jpg', '.png', '.pdf'])
 * @param {boolean} [config.generateUniqueNames=true] - Whether to generate unique filenames
 * 
 * @returns {object} Service API with helper methods
 * 
 * Features:
 * - Automatic directory creation
 * - File size validation
 * - MIME type and extension filtering
 * - Unique filename generation to prevent conflicts
 * - File deletion helper
 */
export function FileUploadService(config) {
  const {
    app,
    uploadDir = "./uploads",
    maxFileSize = 5242880, // 5MB default
    allowedMimeTypes = null,
    allowedExtensions = null,
    generateUniqueNames = true,
  } = config || {};

  if (!app) throw new Error("❌ Express app instance is required");

  // Ensure upload directory exists
  const absoluteUploadDir = path.resolve(uploadDir);
  if (!fs.existsSync(absoluteUploadDir)) {
    fs.mkdirSync(absoluteUploadDir, { recursive: true });
  }

  // Configure storage
  const storage = multer.diskStorage({
    destination: (req, file, cb) => {
      cb(null, absoluteUploadDir);
    },
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname);
      const baseName = path.basename(file.originalname, ext);
      const sanitizedBase = baseName.replace(/[^a-zA-Z0-9]/g, "_");
      
      if (generateUniqueNames) {
        const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
        cb(null, `${sanitizedBase}-${uniqueSuffix}${ext}`);
      } else {
        cb(null, `${sanitizedBase}${ext}`);
      }
    },
  });

  // File filter function
  const fileFilter = (req, file, cb) => {
    // Check MIME type
    if (allowedMimeTypes && !allowedMimeTypes.includes(file.mimetype)) {
      return cb(
        new Error(
          `File type not allowed. Allowed types: ${allowedMimeTypes.join(", ")}`
        ),
        false
      );
    }

    // Check extension
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowedExtensions && !allowedExtensions.includes(ext)) {
      return cb(
        new Error(
          `File extension not allowed. Allowed extensions: ${allowedExtensions.join(", ")}`
        ),
        false
      );
    }

    cb(null, true);
  };

  // Configure multer
  const upload = multer({
    storage,
    limits: { fileSize: maxFileSize },
    fileFilter,
  });

  // Single file upload endpoint
  app.post("/api/upload", upload.single("file"), (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "No file uploaded" });
      }

      res.json({
        success: true,
        file: {
          filename: req.file.filename,
          originalName: req.file.originalname,
          mimetype: req.file.mimetype,
          size: req.file.size,
          path: req.file.path,
          url: `/uploads/${req.file.filename}`, // Relative URL for serving
        },
      });
    } catch (err) {
      res.status(500).json({ error: "Upload failed", message: err.message });
    }
  });

  // Multiple files upload endpoint
  app.post("/api/upload/multiple", upload.array("files", 10), (req, res) => {
    try {
      if (!req.files || req.files.length === 0) {
        return res.status(400).json({ error: "No files uploaded" });
      }

      const uploadedFiles = req.files.map((file) => ({
        filename: file.filename,
        originalName: file.originalname,
        mimetype: file.mimetype,
        size: file.size,
        path: file.path,
        url: `/uploads/${file.filename}`,
      }));

      res.json({
        success: true,
        count: uploadedFiles.length,
        files: uploadedFiles,
      });
    } catch (err) {
      res.status(500).json({ error: "Upload failed", message: err.message });
    }
  });

  // Helper to serve uploaded files (optional - you might use nginx/CDN in production)
  app.get("/uploads/:filename", (req, res) => {
    const filename = req.params.filename;
    const filePath = path.join(absoluteUploadDir, filename);
    
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: "File not found" });
    }
    
    res.sendFile(filePath);
  });

  console.log(`
📁 File Upload Service initialized!
✅ Upload directory: ${absoluteUploadDir}
✅ Max file size: ${(maxFileSize / 1024 / 1024).toFixed(2)}MB
✅ Endpoints:
   • POST /api/upload (single file, field name: "file")
   • POST /api/upload/multiple (multiple files, field name: "files")
   • GET /uploads/:filename (serve uploaded files)
`);

  // Return API helper methods
  return {
    /**
     * Get multer middleware for use in custom routes
     */
    getUploadMiddleware: (fieldName = "file", maxCount = 1) => {
      return maxCount === 1
        ? upload.single(fieldName)
        : upload.array(fieldName, maxCount);
    },

    /**
     * Delete a file from the upload directory
     */
    deleteFile: (filename) => {
      const filePath = path.join(absoluteUploadDir, filename);
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
        return true;
      }
      return false;
    },

    /**
     * Get upload directory path
     */
    getUploadDir: () => absoluteUploadDir,
  };
}

