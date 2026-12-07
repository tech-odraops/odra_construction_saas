const mongoose = require("mongoose");

// Shared by indents, purchase orders and goods receipts.
module.exports = new mongoose.Schema(
  {
    key: { type: String, required: true },
    name: { type: String, trim: true, default: "" },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true, min: 0 },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    uploadedAt: { type: Date, default: Date.now }
  },
  { _id: true }
);
