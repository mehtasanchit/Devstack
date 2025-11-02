import jwt from "jsonwebtoken";
import bcrypt from "bcrypt";
import { User } from "./db.js";

export function ProfileService(app, config) {
  const { jwtSecret } = config || {};
  if (!app) throw new Error("Express app instance is required");
  if (!jwtSecret) throw new Error("jwtSecret is required for ProfileService");

  function getTokenFromHeader(req) {
    const authHeader = req.headers["authorization"] || "";
    const parts = authHeader.split(" ");
    if (parts.length === 2 && parts[0] === "Bearer") return parts[1];
    return null;
  }

  async function authMiddleware(req, res, next) {
    try {
      const token = getTokenFromHeader(req);
      if (!token) return res.status(401).json({ error: "Missing bearer token" });
      const payload = jwt.verify(token, jwtSecret);
      req.userId = payload.id;
      next();
    } catch (err) {
      return res.status(401).json({ error: "Invalid or expired token" });
    }
  }

  app.get("/me", authMiddleware, async (req, res) => {
    try {
      const user = await User.findById(req.userId).select("name email");
      if (!user) return res.status(404).json({ error: "User not found" });
      res.json({ id: user._id, name: user.name, email: user.email });
    } catch (err) {
      res.status(500).json({ error: "Server error" });
    }
  });

  app.put("/me", authMiddleware, async (req, res) => {
    try {
      const { name, password } = req.body || {};
      const update = {};
      if (typeof name === "string" && name.trim().length > 0) update.name = name.trim();
      if (typeof password === "string" && password.length >= 6) {
        update.password = await bcrypt.hash(password, 10);
      }
      if (Object.keys(update).length === 0) {
        return res.status(400).json({ error: "Nothing to update" });
      }
      const user = await User.findByIdAndUpdate(req.userId, update, { new: true }).select("name email");
      if (!user) return res.status(404).json({ error: "User not found" });
      res.json({ id: user._id, name: user.name, email: user.email });
    } catch (err) {
      res.status(500).json({ error: "Server error" });
    }
  });

  console.log("👤 ProfileService initialized → GET /me, PUT /me");
}


