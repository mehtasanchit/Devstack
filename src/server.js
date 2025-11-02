import express from "express";
import cors from "cors";
import mongoose from "mongoose";

export async function startServer({ mongoUri, port = 3000 }) {
  if (!mongoUri) throw new Error("mongoUri is required");

  await mongoose.connect(mongoUri).then(() => console.log("DB connected"));

  const app = express();
  app.use(cors());
  app.use(express.json());

  return { server: app.listen(port, () => console.log(`Server running on port ${port}`)), app };
}
