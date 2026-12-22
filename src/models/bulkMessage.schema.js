const mongoose = require("mongoose");

const BulkMessageSchema = new mongoose.Schema(
  {
    channel: {
      type: String,
      enum: ["email", "sms"],
      default: "email",
      required: true,
      index: true,
    },
    subject: {
      type: String,
      trim: true,
      maxlength: 150,
      default: null,
      // Only required when sending via email
      required: function () {
        return this.channel === "email";
      },
    },
    message: { type: String, required: true, trim: true },

    audience: {
      type: String,
      enum: ["all", "newMembers", "visitors", "department"],
      default: "all",
      required: true,
    },
    department: { type: String, trim: true, default: null },

    status: {
      type: String,
      enum: ["Pending", "Approved", "Rejected", "Sent", "Failed"],
      default: "Pending",
      index: true,
    },

    // Who composed / submitted the blast
    createdBy: {
      userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
      },
      name: { type: String, required: true, trim: true },
      email: { type: String, trim: true, default: null },
    },

    // Who approved or rejected it
    reviewedBy: {
      userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null,
      },
      name: { type: String, default: null },
      email: { type: String, default: null },
    },
    reviewedAt: { type: Date, default: null },
    reviewNote: { type: String, trim: true, default: null },

    // Snapshots for audit history & delivery reporting
    recipientCount: { type: Number, default: 0 },
    sentAt: { type: Date, default: null },
    deliveryStats: {
      totalMatched: { type: Number, default: 0 },
      sentCount: { type: Number, default: 0 },
      skippedCount: { type: Number, default: 0 },
      failedCount: { type: Number, default: 0 },
    },
  },
  { timestamps: true },
);

module.exports = BulkMessageSchema;
