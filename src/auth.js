import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { User } from "./db.js";
import { signupSchema, signinSchema } from "./schema.js";

export function startSignup(app, jwtSecret) {
  app.post("/signup", async (req, res) => {
    try {
      const parsed = signupSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.issues });

      const { name, email, password } = parsed.data;

      const existing = await User.findOne({ email });
      if (existing) return res.status(400).json({ error: "Email exists" });

      const hashed = await bcrypt.hash(password, 10);
      const user = await User.create({ name, email, password: hashed });

      const token = jwt.sign({ id: user._id }, jwtSecret, { expiresIn: "1d" });

      res.status(201).json({ token, user: { id: user._id, name, email } });
    } catch (err) {
      res.status(500).json({ error: "Server error" });
    }
  });
}

export function startSignin(app, jwtSecret) {
  app.post("/signin", async (req, res) => {
    try {
      const parsed = signinSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.issues });

      const { email, password } = parsed.data;
      const user = await User.findOne({ email });
      if (!user) return res.status(400).json({ error: "Invalid email" });

      const match = await bcrypt.compare(password, user.password);
      if (!match) return res.status(400).json({ error: "Invalid password" });

      const token = jwt.sign({ id: user._id }, jwtSecret, { expiresIn: "1d" });

      res.status(200).json({ token, user: { id: user._id, name: user.name, email } });
    } catch (err) {
      res.status(500).json({ error: "Server error" });
    }
  });
}
