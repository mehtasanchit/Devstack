import { z } from "zod";

// --- Define Zod schema for signup data ---
export const signupSchema = z.object({
  name: z
    .string()
    .min(2, "Name must be at least 2 characters long")
    .max(50, "Name too long"),
  email: z.string().email("Invalid email format"),
  password: z
    .string()
    .min(6, "Password must be at least 6 characters long")
    .max(50, "Password too long"),
});

export const signinSchema = z.object({
  email: z.string().email("Invalid email format"),
  password: z.string(),
});