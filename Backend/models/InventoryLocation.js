const mongoose = require("mongoose");

const inventoryLocationSchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      required: true
    },
    name: { type: String, required: true, trim: true },
    type: {
      type: String,
      enum: ["project_site", "warehouse", "holder"],
      required: true
    },
    // Set for project sites and for holders (the project the holder belongs to).
    projectId: { type: mongoose.Schema.Types.ObjectId, ref: "Project" },
    // Team member who holds stock issued from the project (holder locations only).
    holderUserId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    code: { type: String, trim: true, default: "" },
    address: { type: String, trim: true, default: "" },
    isActive: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }
  },
  { timestamps: true }
);

inventoryLocationSchema.index(
  { organizationId: 1, projectId: 1 },
  {
    unique: true,
    partialFilterExpression: { type: "project_site", projectId: { $exists: true } }
  }
);
inventoryLocationSchema.index(
  { organizationId: 1, projectId: 1, holderUserId: 1 },
  {
    unique: true,
    partialFilterExpression: { type: "holder" }
  }
);
inventoryLocationSchema.index({ organizationId: 1, type: 1 });

module.exports = mongoose.model("InventoryLocation", inventoryLocationSchema);
