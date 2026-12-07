const mongoose = require("mongoose");

const inventoryCounterSchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      required: true
    },
    key: { type: String, required: true, trim: true },
    value: { type: Number, required: true, default: 0, min: 0 }
  },
  { timestamps: true }
);

inventoryCounterSchema.index({ organizationId: 1, key: 1 }, { unique: true });

module.exports = mongoose.model("InventoryCounter", inventoryCounterSchema);
