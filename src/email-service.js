import nodemailer from "nodemailer";

/**
 * General Email Service - Send emails beyond just OTP
 * 
 * @param {object} config
 * @param {object} config.app - Express app instance
 * @param {string} config.emailUser - Email address for authentication
 * @param {string} config.emailPass - Email password or app password
 * @param {string} [config.service="gmail"] - Email service provider
 * @param {string} [config.fromName="Devstack"] - Default sender name
 * @param {object} [config.transportOptions] - Additional nodemailer transport options
 * 
 * @returns {object} Service API with email sending methods
 * 
 * Features:
 * - Send transactional emails
 * - HTML and plain text support
 * - Attachments support
 * - Bulk email sending
 * - Email templates support
 * - Configurable email service provider
 */
export function EmailService(config) {
  const {
    app,
    emailUser,
    emailPass,
    service = "gmail",
    fromName = "Devstack",
    transportOptions = {},
  } = config || {};

  if (!app) throw new Error("❌ Express app instance is required");
  if (!emailUser || !emailPass) {
    throw new Error("❌ Email credentials (emailUser, emailPass) are required");
  }

  // Configure transporter
  const transporter = nodemailer.createTransport({
    service,
    auth: {
      user: emailUser,
      pass: emailPass,
    },
    ...transportOptions,
  });

  // Verify transporter configuration
  transporter.verify((error) => {
    if (error) {
      console.error("❌ Email service configuration error:", error);
    } else {
      console.log("✅ Email service ready");
    }
  });

  // Send email endpoint
  app.post("/api/email/send", async (req, res) => {
    try {
      const { to, subject, text, html, cc, bcc, attachments } = req.body;

      if (!to || !subject || (!text && !html)) {
        return res.status(400).json({
          error: "Missing required fields",
          message: "to, subject, and either text or html are required",
        });
      }

      const mailOptions = {
        from: `"${fromName}" <${emailUser}>`,
        to: Array.isArray(to) ? to.join(", ") : to,
        subject,
        text: text || null,
        html: html || null,
        cc: cc ? (Array.isArray(cc) ? cc.join(", ") : cc) : null,
        bcc: bcc ? (Array.isArray(bcc) ? bcc.join(", ") : bcc) : null,
        attachments: attachments || null,
      };

      const info = await transporter.sendMail(mailOptions);

      res.json({
        success: true,
        messageId: info.messageId,
        response: info.response,
        message: "Email sent successfully",
      });
    } catch (err) {
      console.error("Email send error:", err);
      res.status(500).json({
        error: "Failed to send email",
        message: err.message,
      });
    }
  });

  // Send bulk emails endpoint
  app.post("/api/email/send-bulk", async (req, res) => {
    try {
      const { emails, subject, text, html } = req.body;

      if (!emails || !Array.isArray(emails) || emails.length === 0) {
        return res.status(400).json({
          error: "Missing or invalid emails array",
        });
      }

      if (!subject || (!text && !html)) {
        return res.status(400).json({
          error: "Missing required fields",
          message: "subject and either text or html are required",
        });
      }

      const results = await Promise.allSettled(
        emails.map((email) => {
          const mailOptions = {
            from: `"${fromName}" <${emailUser}>`,
            to: typeof email === "string" ? email : email.to,
            subject: typeof email === "string" ? subject : email.subject || subject,
            text: typeof email === "string" ? text : email.text || text,
            html: typeof email === "string" ? html : email.html || html,
          };
          return transporter.sendMail(mailOptions);
        })
      );

      const successful = results.filter((r) => r.status === "fulfilled").length;
      const failed = results.filter((r) => r.status === "rejected").length;

      res.json({
        success: true,
        total: emails.length,
        successful,
        failed,
        results: results.map((r, i) => ({
          email: typeof emails[i] === "string" ? emails[i] : emails[i].to,
          status: r.status,
          value: r.status === "fulfilled" ? r.value.messageId : null,
          reason: r.status === "rejected" ? r.reason.message : null,
        })),
      });
    } catch (err) {
      console.error("Bulk email send error:", err);
      res.status(500).json({
        error: "Failed to send bulk emails",
        message: err.message,
      });
    }
  });

  // Template-based email endpoint
  app.post("/api/email/send-template", async (req, res) => {
    try {
      const { to, subject, template, variables } = req.body;

      if (!to || !subject || !template) {
        return res.status(400).json({
          error: "Missing required fields",
          message: "to, subject, and template are required",
        });
      }

      // Simple template replacement
      let html = template;
      let text = template;
      
      if (variables) {
        Object.keys(variables).forEach((key) => {
          const regex = new RegExp(`{{${key}}}`, "g");
          html = html.replace(regex, variables[key]);
          text = text.replace(regex, variables[key]);
        });
      }

      const mailOptions = {
        from: `"${fromName}" <${emailUser}>`,
        to: Array.isArray(to) ? to.join(", ") : to,
        subject,
        html,
        text: text.replace(/<[^>]*>/g, ""), // Strip HTML for text version
      };

      const info = await transporter.sendMail(mailOptions);

      res.json({
        success: true,
        messageId: info.messageId,
        message: "Template email sent successfully",
      });
    } catch (err) {
      console.error("Template email send error:", err);
      res.status(500).json({
        error: "Failed to send template email",
        message: err.message,
      });
    }
  });

  console.log(`
📧 Email Service initialized!
✅ Service: ${service}
✅ From: ${fromName} <${emailUser}>
✅ Endpoints:
   • POST /api/email/send (send single email)
   • POST /api/email/send-bulk (send bulk emails)
   • POST /api/email/send-template (send template-based email)
`);

  // Return API helper methods
  return {
    /**
     * Send email programmatically
     */
    async sendEmail(options) {
      const mailOptions = {
        from: options.from || `"${fromName}" <${emailUser}>`,
        to: options.to,
        subject: options.subject,
        text: options.text || null,
        html: options.html || null,
        cc: options.cc || null,
        bcc: options.bcc || null,
        attachments: options.attachments || null,
      };

      return await transporter.sendMail(mailOptions);
    },

    /**
     * Send bulk emails programmatically
     */
    async sendBulk(emails, subject, text, html) {
      const results = await Promise.allSettled(
        emails.map((email) => {
          const mailOptions = {
            from: `"${fromName}" <${emailUser}>`,
            to: typeof email === "string" ? email : email.to,
            subject: typeof email === "string" ? subject : email.subject || subject,
            text: typeof email === "string" ? text : email.text || text,
            html: typeof email === "string" ? html : email.html || html,
          };
          return transporter.sendMail(mailOptions);
        })
      );

      return results;
    },

    /**
     * Send template-based email programmatically
     */
    async sendTemplate(to, subject, template, variables = {}) {
      let html = template;
      let text = template;

      Object.keys(variables).forEach((key) => {
        const regex = new RegExp(`{{${key}}}`, "g");
        html = html.replace(regex, variables[key]);
        text = text.replace(regex, variables[key]);
      });

      const mailOptions = {
        from: `"${fromName}" <${emailUser}>`,
        to: Array.isArray(to) ? to.join(", ") : to,
        subject,
        html,
        text: text.replace(/<[^>]*>/g, ""),
      };

      return await transporter.sendMail(mailOptions);
    },

    /**
     * Get transporter instance (for advanced usage)
     */
    getTransporter: () => transporter,
  };
}

