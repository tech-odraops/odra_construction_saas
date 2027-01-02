const mongoose = require("mongoose");
const { Schema } = mongoose;

// Organization-wide folders for the Files on the Assets page.
const assetFolderSchema = new Schema(
    {
        organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true },
        name: { type: String, trim: true, required: true, maxlength: 60 },
        // Lower-case name, so "Drawing" and "drawing" can't both exist.
        nameKey: { type: String, required: true },
        // One of the ready-made folders (utils/organizationDefaults.js).
        isDefault: { type: Boolean, default: false },
        createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true }
    },
    { timestamps: true }
);

assetFolderSchema.index({ organizationId: 1, nameKey: 1 }, { unique: true });

module.exports = mongoose.model("AssetFolder", assetFolderSchema);
