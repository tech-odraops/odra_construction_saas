const mongoose = require("mongoose");

const chatConversationSchema = new mongoose.Schema({
  projectId: { type: mongoose.Schema.Types.ObjectId, ref: "Project", required: true, index: true },
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  // "group" chats are created explicitly; "direct" chats are one-to-one and
  // have no stored name (clients show the other participant's name).
  type: { type: String, enum: ["group", "direct"], default: "group", index: true },
  name: { type: String, trim: true, maxlength: 80, required: function () { return this.type !== "direct"; } },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  participants: [{ type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }],
  creationKey: { type: String, select: false },
}, { timestamps: true });

chatConversationSchema.index({ projectId: 1, organizationId: 1, createdAt: -1 });
chatConversationSchema.index({ creationKey: 1 }, { unique: true, sparse: true });
module.exports = mongoose.model("ChatConversation", chatConversationSchema);
