import nodemailer from "nodemailer";
import { z } from "zod";

// Validation schemas
const emailSchema = z.string().email("Invalid email format");
const otpSchema = z.string().length(6, "OTP must be 6 digits");

/**
 * Email OTP Service - Send and verify one-time passwords via email
 * 
 * @param {object} config
 * @param {object} config.app - Express app instance
 * @param {string} config.emailUser - Email address for authentication
 * @param {string} config.emailPass - Email password or app password
 * @param {number} [config.otpExpiry=5] - OTP expiry time in minutes
 * @param {string} [config.service="gmail"] - Email service provider
 * @param {string} [config.fromName="Devstack"] - Sender name
 * @param {number} [config.otpLength=6] - Length of OTP (4-10)
 * @param {number} [config.resendCooldown=60] - Cooldown between OTP sends in seconds
 * 
 * @returns {object} Service API with helper methods
 * 
 * Features:
 * - Email validation using Zod
 * - Configurable OTP length
 * - Resend cooldown to prevent abuse
 * - Automatic cleanup of expired OTPs
 * - Better error handling
 */
export function EmailOtpService(app, config) {
  const {
    emailUser,
    emailPass,
    otpExpiry = 5,
    service = "gmail",
    fromName = "Devstack",
    otpLength = 6,
    resendCooldown = 60,
  } = config || {};

  if (!app) throw new Error("❌ Express app instance is required");
  if (!emailUser || !emailPass) {
    throw new Error("❌ Email credentials (emailUser, emailPass) are required");
  }

  // Validate OTP length
  if (otpLength < 4 || otpLength > 10) {
    throw new Error("❌ OTP length must be between 4 and 10");
  }

  // In-memory OTP store: Map<email, {otp, expiresAt, sentAt}>
  const otpStore = new Map();

  // Configure transporter
  const transporter = nodemailer.createTransport({
    service,
    auth: { user: emailUser, pass: emailPass },
  });

  // Verify transporter
  transporter.verify((error) => {
    if (error) {
      console.error("❌ Email service configuration error:", error);
    }
  });

  // Helper: Generate N-digit OTP
  const generateOTP = () => {
    const min = Math.pow(10, otpLength - 1);
    const max = Math.pow(10, otpLength) - 1;
    return Math.floor(min + Math.random() * (max - min + 1)).toString();
  };

  // Cleanup expired OTPs periodically
  setInterval(() => {
    const now = Date.now();
    for (const [email, record] of otpStore.entries()) {
      if (now > record.expiresAt) {
        otpStore.delete(email);
      }
    }
  }, 60000); // Every minute

  // Route 1: Send OTP
  app.post("/send-otp", async (req, res) => {
    try {
      const { email } = req.body;

      // Validate email
      const emailValidation = emailSchema.safeParse(email);
      if (!emailValidation.success) {
        return res.status(400).json({
          error: "Validation error",
          message: emailValidation.error.errors[0].message,
        });
      }

      const validEmail = emailValidation.data;
      const now = Date.now();

      // Check resend cooldown
      const existing = otpStore.get(validEmail);
      if (existing && now - existing.sentAt < resendCooldown * 1000) {
        const waitSeconds = Math.ceil(
          (resendCooldown * 1000 - (now - existing.sentAt)) / 1000
        );
        return res.status(429).json({
          error: "Too many requests",
          message: `Please wait ${waitSeconds} seconds before requesting a new OTP`,
          retryAfter: waitSeconds,
        });
      }

      // Generate and store OTP
      const otp = generateOTP();
      otpStore.set(validEmail, {
        otp,
        expiresAt: now + otpExpiry * 60 * 1000,
        sentAt: now,
      });

      // Send email
      await transporter.sendMail({
        from: `"${fromName}" <${emailUser}>`,
        to: validEmail,
        subject: "Your OTP Code",
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #333;">OTP Verification</h2>
            <p>Your verification code is:</p>
            <h1 style="font-size: 32px; color: #007bff; letter-spacing: 5px; text-align: center; margin: 20px 0;">
              ${otp}
            </h1>
            <p>This OTP will expire in <strong>${otpExpiry} minutes</strong>.</p>
            <p style="color: #666; font-size: 12px;">
              If you didn't request this code, please ignore this email.
            </p>
          </div>
        `,
        text: `Your OTP code is ${otp}. This OTP will expire in ${otpExpiry} minutes.`,
      });

      res.json({
        success: true,
        message: "OTP sent successfully!",
        expiresIn: otpExpiry * 60, // in seconds
      });
    } catch (err) {
      console.error("Email send error:", err);
      res.status(500).json({
        error: "Failed to send OTP",
        message: err.message || "Internal server error",
      });
    }
  });

  // Route 2: Verify OTP
  app.post("/verify-otp", (req, res) => {
    try {
      const { email, otp } = req.body;

      // Validate inputs
      const emailValidation = emailSchema.safeParse(email);
      const otpValidation = otpSchema.safeParse(otp);

      if (!emailValidation.success || !otpValidation.success) {
        return res.status(400).json({
          error: "Validation error",
          message: emailValidation.success
            ? otpValidation.error.errors[0].message
            : emailValidation.error.errors[0].message,
        });
      }

      const validEmail = emailValidation.data;
      const validOtp = otpValidation.data;

      // Check OTP
      const record = otpStore.get(validEmail);
      const now = Date.now();

      if (!record) {
        return res.status(400).json({
          verified: false,
          error: "OTP not found",
          message: "No OTP found for this email. Please request a new one.",
        });
      }

      if (now > record.expiresAt) {
        otpStore.delete(validEmail);
        return res.status(400).json({
          verified: false,
          error: "OTP expired",
          message: "The OTP has expired. Please request a new one.",
        });
      }

      if (record.otp !== validOtp) {
        return res.status(400).json({
          verified: false,
          error: "Invalid OTP",
          message: "The OTP you entered is incorrect.",
        });
      }

      // Success - delete OTP
      otpStore.delete(validEmail);
      res.json({
        verified: true,
        message: "✅ Email verified successfully!",
      });
    } catch (err) {
      console.error("OTP verification error:", err);
      res.status(500).json({
        error: "Verification failed",
        message: err.message || "Internal server error",
      });
    }
  });

  console.log(`
📧 Email OTP Service initialized!
✅ Service: ${service}
✅ OTP length: ${otpLength} digits
✅ Expiry: ${otpExpiry} minutes
✅ Resend cooldown: ${resendCooldown} seconds
✅ Endpoints:
   • POST /send-otp (send OTP to email)
   • POST /verify-otp (verify OTP)
`);

  // Return API helper methods
  return {
    /**
     * Generate and send OTP programmatically
     */
    async sendOTP(email) {
      const emailValidation = emailSchema.safeParse(email);
      if (!emailValidation.success) {
        throw new Error(emailValidation.error.errors[0].message);
      }

      const validEmail = emailValidation.data;
      const now = Date.now();

      const existing = otpStore.get(validEmail);
      if (existing && now - existing.sentAt < resendCooldown * 1000) {
        throw new Error("Resend cooldown active");
      }

      const otp = generateOTP();
      otpStore.set(validEmail, {
        otp,
        expiresAt: now + otpExpiry * 60 * 1000,
        sentAt: now,
      });

      await transporter.sendMail({
        from: `"${fromName}" <${emailUser}>`,
        to: validEmail,
        subject: "Your OTP Code",
        html: `<h3>Your OTP is: <b>${otp}</b></h3><p>Expires in ${otpExpiry} minutes.</p>`,
      });

      return { otp, expiresAt: now + otpExpiry * 60 * 1000 };
    },

    /**
     * Verify OTP programmatically
     */
    verifyOTP(email, otp) {
      const record = otpStore.get(email);
      const now = Date.now();

      if (!record || now > record.expiresAt || record.otp !== otp) {
        return false;
      }

      otpStore.delete(email);
      return true;
    },

    /**
     * Check if OTP exists for email
     */
    hasOTP(email) {
      const record = otpStore.get(email);
      return record && Date.now() < record.expiresAt;
    },
  };
}
