const mongoose = require("mongoose");
const BulkMessageSchema = require("../../../models/bulkMessage.schema");
const peopleSchema = require("../../../models/People");

function buildAudienceFilter(audience, department) {
  if (audience === "newMembers") return { isNewMember: true };
  if (audience === "visitors") return { isVisitor: true };
  if (audience === "Admin") return { role: "Admin" };
  if (audience === "department" && department) return { department };
  return {};
}

// Filters for reachable email vs reachable phone number
function buildContactFilter(channel) {
  if (channel === "sms") {
    return { contact: { $exists: true, $nin: ["", null] } };
  }
  return { email: { $exists: true, $nin: ["", null] } };
}

// GET /api/admin/bulk-message/count?audience=all&channel=sms&department=...
const getBulkRecipientCount = async (req, res) => {
  try {
    const People = req.db.models.People || req.db.model("People", peopleSchema);
    const { audience = "all", department, channel = "email" } = req.query;

    if (!["email", "sms"].includes(channel)) {
      return res
        .status(400)
        .json({ message: 'Invalid channel. Must be "email" or "sms".' });
    }

    const audienceFilter = buildAudienceFilter(audience, department?.trim());

    if (channel === "sms") {
      // Pull only the contact field and validate with the exact same formatter used when sending
      const people = await People.find({
        ...audienceFilter,
        contact: { $exists: true, $nin: ["", null] },
      })
        .select("contact")
        .lean();

      const validCount = people.filter((person) =>
        Boolean(formatPhoneForArkesel(person.contact)),
      ).length;

      return res.status(200).json({ count: validCount, channel });
    }

    // Email channel: count valid email format
    const emailFilter = {
      ...audienceFilter,
      email: {
        $exists: true,
        $nin: ["", null],
        $regex: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
      },
    };

    const count = await People.countDocuments(emailFilter);
    return res.status(200).json({ count, channel });
  } catch (err) {
    console.error("Error counting bulk recipients:", err);
    return res.status(500).json({ message: "Failed to count recipients." });
  }
};

// POST /api/admin/bulk-message  -> Saves as "Pending" (does NOT send)
const createPendingBulkMessage = async (req, res) => {
  try {
    const BulkMessage =
      req.db.models.BulkMessage ||
      req.db.model("BulkMessage", BulkMessageSchema);
    const People = req.db.models.People || req.db.model("People", peopleSchema);

    const {
      channel = "email",
      audience = "all",
      department,
      subject,
      message,
    } = req.body;

    if (!["email", "sms"].includes(channel)) {
      return res
        .status(400)
        .json({ message: 'Invalid channel. Must be "email" or "sms".' });
    }

    if (!message || !message.trim()) {
      return res.status(400).json({ message: "Message body is required." });
    }

    if (channel === "email" && (!subject || !subject.trim())) {
      return res
        .status(400)
        .json({ message: "Subject is required for email broadcasts." });
    }

    if (audience === "department" && (!department || !department.trim())) {
      return res
        .status(400)
        .json({ message: "Department is required for department audience." });
    }

    const recipientCount = await People.countDocuments({
      ...buildAudienceFilter(audience, department?.trim()),
      ...buildContactFilter(channel),
    });

    const doc = await BulkMessage.create({
      channel,
      subject: channel === "email" ? subject.trim() : subject?.trim() || null,
      message: message.trim(),
      audience,
      department: audience === "department" ? department.trim() : null,
      status: "Pending",
      recipientCount,
      createdBy: {
        userId: req.user.id || req.user._id,
        name: req.user.name || req.user.username || "Admin",
        email: req.user.email || null,
      },
    });

    return res.status(201).json({
      success: true,
      message: `${channel.toUpperCase()} bulk message queued as Pending for approval.`,
      bulkMessage: doc,
    });
  } catch (err) {
    console.error("Error queuing bulk message:", err);
    return res
      .status(500)
      .json({ message: "Failed to save pending bulk message." });
  }
};

// GET /api/admin/bulk-message  -> Table data for all messages & audit trail
const getAllBulkMessages = async (req, res) => {
  try {
    console.log("empty");
    const BulkMessage =
      req.db.models.BulkMessage ||
      req.db.model("BulkMessage", BulkMessageSchema);

    const { status, channel, search } = req.query;
    const filter = {};

    if (status && status !== "all") {
      filter.status = status;
    }

    if (channel && ["email", "sms"].includes(channel)) {
      filter.channel = channel;
    }

    if (search && search.trim()) {
      const rx = new RegExp(search.trim(), "i");
      filter.$or = [
        { subject: rx },
        { message: rx },
        { "createdBy.name": rx },
        { "reviewedBy.name": rx },
        { department: rx },
      ];
    }

    const messages = await BulkMessage.find(filter)
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      count: messages.length,
      messages,
    });
  } catch (err) {
    console.error("Error fetching bulk messages:", err);
    return res.status(500).json({ message: "Failed to load bulk messages." });
  }
};

// GET /api/admin/bulk-message/:id  -> Single message detail
const getBulkMessageById = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid message ID." });
    }

    const BulkMessage =
      req.db.models.BulkMessage ||
      req.db.model("BulkMessage", BulkMessageSchema);
    const doc = await BulkMessage.findById(id).lean();

    if (!doc) {
      return res.status(404).json({ message: "Bulk message not found." });
    }

    return res.status(200).json({ success: true, bulkMessage: doc });
  } catch (err) {
    console.error("Error fetching bulk message:", err);
    return res.status(500).json({ message: "Failed to load bulk message." });
  }
};

// PATCH /api/admin/bulk-message/:id/reject  -> Marks Pending message as Rejected
const rejectBulkMessage = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid message ID." });
    }

    const BulkMessage =
      req.db.models.BulkMessage ||
      req.db.model("BulkMessage", BulkMessageSchema);

    const doc = await BulkMessage.findById(id);
    if (!doc) {
      return res.status(404).json({ message: "Bulk message not found." });
    }

    if (doc.status !== "Pending") {
      return res.status(409).json({
        message: `Cannot reject a message with status "${doc.status}".`,
      });
    }

    doc.status = "Rejected";
    doc.reviewNote = req.body?.reason?.trim() || null;
    doc.reviewedBy = {
      userId: req.user.id || req.user._id,
      name: req.user.name || req.user.username || "Approver",
      email: req.user.email || null,
    };
    doc.reviewedAt = new Date();

    await doc.save();

    return res.status(200).json({
      success: true,
      message: "Bulk message rejected.",
      bulkMessage: doc,
    });
  } catch (err) {
    console.error("Error rejecting bulk message:", err);
    return res.status(500).json({ message: "Failed to reject bulk message." });
  }
};

/////////////////////////////////////////////////////////////////////////////////////

const Brevo = require("@getbrevo/brevo");

// const brevoApi = new Brevo.TransactionalEmailsApi();
// if (process.env.BREVO_API_KEY) {
//   brevoApi.setApiKey(
//     Brevo.TransactionalEmailsApiApiKeys.apiKey,
//     process.env.BREVO_API_KEY,
//   );
// }

const SENDER_EMAIL = process.env.SENDER_EMAIL || "no-reply@yourdomain.com";
const SENDER_NAME = process.env.SENDER_NAME || "ELITech Announcements";
const ARKESEL_API_KEY = process.env.ARKESEL_API_KEY;
const ARKESEL_SENDER_ID = (process.env.ARKESEL_SENDER_ID || "ELITech").slice(
  0,
  11,
);

/**
 * Helper: Normalize Ghana phone numbers for Arkesel (e.g. 0501234567 -> 233501234567)
 */
/**
 * Validates and normalizes Ghana phone numbers for Arkesel.
 * Rejects placeholder numbers like "0000000001" or "0000000042".
 * Accepts:
 *  - "0501234567"   (10 digits, starts with 02 / 03 / 05) -> "233501234567"
 *  - "233501234567" (12 digits, starts with 233)          -> "233501234567"
 *  - "501234567"    (9 digits, starts with 2 / 3 / 5)     -> "233501234567"
 *  - Optional leading "+" or spaces/dashes are stripped
 */
function formatPhoneForArkesel(raw) {
  if (!raw) return null;

  const cleaned = String(raw).replace(/\D/g, "");

  // Reject auto-generated placeholders (e.g. "0000000001", "0000000099")
  if (/^0{2,}/.test(cleaned)) return null;

  // 10-digit local Ghana number: must start with 02, 03, or 05
  if (cleaned.length === 10 && /^0[235]\d{8}$/.test(cleaned)) {
    return "233" + cleaned.slice(1);
  }

  // 12-digit Ghana international format: must start with 2332, 2333, or 2335
  if (cleaned.length === 12 && /^233[235]\d{8}$/.test(cleaned)) {
    return cleaned;
  }

  // 9-digit Ghana number missing leading 0 (sometimes happens with Excel/CSV imports)
  if (cleaned.length === 9 && /^[235]\d{8}$/.test(cleaned)) {
    return "233" + cleaned;
  }

  return null;
}

/**
 * Helper: Send SMS via Arkesel V2 API
 */
async function sendArkeselSms(recipients, messageText) {
  const res = await fetch("https://sms.arkesel.com/api/v2/sms/send", {
    method: "POST",
    headers: {
      "api-key": ARKESEL_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      sender: ARKESEL_SENDER_ID,
      message: messageText,
      recipients, // array of phone numbers e.g. ["233501234567"]
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.status === "error") {
    throw new Error(data.message || `Arkesel SMS error (${res.status})`);
  }
  return data;
}

// POST /api/admin/bulk-message/:id/approve
// Atomically claims Pending message, marks reviewer, and dispatches to the real audience
const approveAndSendBulkMessage = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid message ID." });
    }

    const BulkMessage =
      req.db.models.BulkMessage ||
      req.db.model("BulkMessage", BulkMessageSchema);
    const People = req.db.models.People || req.db.model("People", peopleSchema);

    // Atomic claim so two admins clicking Approve cannot double-send
    const doc = await BulkMessage.findOneAndUpdate(
      { _id: id, status: "Pending" },
      {
        $set: {
          status: "Approved",
          reviewedBy: {
            userId: req.user.id || req.user._id,
            name: req.user.name || req.user.username || "Approver",
            email: req.user.email || null,
          },
          reviewedAt: new Date(),
          reviewNote: req.body?.note?.trim() || null,
        },
      },
      { new: true },
    );

    if (!doc) {
      return res.status(409).json({
        message: "Message not found or has already been processed.",
      });
    }

    const people = await People.find(
      buildAudienceFilter(doc.audience, doc.department),
    ).select("name email contact");

    let sentCount = 0;
    let skippedCount = 0;
    let failedCount = 0;

    if (doc.channel === "sms") {
      if (!ARKESEL_API_KEY) {
        doc.status = "Failed";
        doc.reviewNote = "ARKESEL_API_KEY is not configured on the server.";
        await doc.save();
        return res
          .status(500)
          .json({ message: doc.reviewNote, bulkMessage: doc });
      }

      const validNumbers = [];
      for (const person of people) {
        const formatted = formatPhoneForArkesel(person.contact);
        if (!formatted) {
          skippedCount++;
          continue;
        }
        validNumbers.push(formatted);
      }

      // Send in chunks of 100 to respect Arkesel batch limits
      const CHUNK_SIZE = 100;
      for (let i = 0; i < validNumbers.length; i += CHUNK_SIZE) {
        const batch = validNumbers.slice(i, i + CHUNK_SIZE);
        try {
          await sendArkeselSms(batch, doc.message);
          sentCount += batch.length;
        } catch (err) {
          console.error("Arkesel SMS batch error:", err.message || err);
          failedCount += batch.length;
        }
      }
    } else {
      // Email via Brevo
      if (!process.env.BREVO_API_KEY) {
        doc.status = "Failed";
        doc.reviewNote = "BREVO_API_KEY is not configured on the server.";
        await doc.save();
        return res
          .status(500)
          .json({ message: doc.reviewNote, bulkMessage: doc });
      }

      for (const person of people) {
        const email = (person.email || "").trim();
        if (!email) {
          skippedCount++;
          continue;
        }

        const personalizedBody = doc.message.replace(
          /\{\{\s*name\s*\}\}/gi,
          person.name || "Friend",
        );

        const safeHtmlBody = personalizedBody
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/\n/g, "<br/>");

        try {
          const sendSmtpEmail = new Brevo.SendSmtpEmail();
          sendSmtpEmail.sender = { email: SENDER_EMAIL, name: SENDER_NAME };
          sendSmtpEmail.to = [{ email, name: person.name || "Member" }];
          sendSmtpEmail.subject = doc.subject || "Announcement";
          sendSmtpEmail.htmlContent = `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 10px; color: #111827;">
              <p style="font-size: 15px; line-height: 1.6; margin: 0;">${safeHtmlBody}</p>
              <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 24px 0 12px;" />
              <p style="font-size: 12px; color: #6b7280; margin: 0;">Sent via ${SENDER_NAME}</p>
            </div>
          `;

          await brevoApi.sendTransacEmail(sendSmtpEmail);
          sentCount++;
        } catch (err) {
          console.error(`Brevo error for ${email}:`, err.message || err);
          failedCount++;
        }
      }
    }

    doc.status = sentCount > 0 ? "Sent" : "Failed";
    doc.sentAt = new Date();
    doc.deliveryStats = {
      totalMatched: people.length,
      sentCount,
      skippedCount,
      failedCount,
    };
    await doc.save();

    const statusCode = sentCount === 0 && failedCount > 0 ? 502 : 200;

    return res.status(statusCode).json({
      success: sentCount > 0,
      message: `${doc.channel.toUpperCase()} broadcast processed: ${sentCount} sent, ${skippedCount} skipped, ${failedCount} failed.`,
      bulkMessage: doc,
    });
  } catch (err) {
    console.error("Error approving/sending bulk message:", err);
    return res
      .status(500)
      .json({ message: "Failed to approve and send bulk message." });
  }
};
//////////////////////////////////////////////////////////////////////////////////////

module.exports = {
  approveAndSendBulkMessage,
  getBulkRecipientCount,
  createPendingBulkMessage,
  getAllBulkMessages,
  getBulkMessageById,
  rejectBulkMessage,
};
