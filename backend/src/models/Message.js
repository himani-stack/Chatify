import mongoose from "mongoose";

const messageSchema = new mongoose.Schema(
  {
    senderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    receiverId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    // Stores plaintext OR AES-GCM ciphertext (Base64). No maxlength since ciphertext is longer.
    text: {
      type: String,
      trim: true,
    },
    image: {
      type: String,
    },
    // AES-GCM initialization vector (Base64), present only when isEncrypted is true
    iv: {
      type: String,
      default: "",
    },
    // True when text is stored as AES-GCM ciphertext
    isEncrypted: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

const Message = mongoose.model("Message", messageSchema);

export default Message;
