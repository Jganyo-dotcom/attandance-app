const mongoose = require("mongoose");

const UserSchema = new mongoose.Schema(
  {
    name: { type: String, minlength: 5, required: true },
    email: { type: String, unique: true, required: true },
    password: { type: String, minlength: 6, required: true },
    username: { type: String, minlength: 2, required: true },
    avatarUrl: { type: String },
    verifiedByAdmin: { type: Boolean, required: true, default: false },
    login_attempt: { type: Number, required: true, default: 3 },
    role: { type: String, required: true },
    added: {type: String, enum: ["authorizer",null], default: null },
    disabled: { type: Boolean, required: true, default: false },
    hasChangedPassword: { type: Boolean, required: true, default: false },
    isDeleted: { type: Boolean, required: true, default: false }, //
    resetToken: { type: String, default: "N / A" },
    resetTokenExpiry: { type: Date, default: null },
    isVerified: { type: Boolean, default: true, required: true },
    verifiedToken: { type: String },
    verifiedTokenExpiry: { type: Date, default: null },
    org: {
      type: String,
      enum: ["Main", "Visa", "Teens", "N/A", "VisaUOE"],
      default: "N/A",
    },
  },
  { timestamps: true },
);

module.exports = UserSchema;
