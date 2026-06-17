import cloudinary from "../lib/cloudinary.js";
import { getReceiverSocketId, io } from "../lib/socket.js";
import { publishMessage, isKafkaReady, CHAT_TOPIC } from "../lib/kafka.js";
import Message from "../models/Message.js";
import User from "../models/User.js";
import { randomUUID } from "crypto";

export const getAllContacts = async (req, res) => {
  try {
    const loggedInUserId = req.user._id;
    const filteredUsers = await User.find({ _id: { $ne: loggedInUserId } }).select("-password");

    res.status(200).json(filteredUsers);
  } catch (error) {
    console.log("Error in getAllContacts:", error);
    res.status(500).json({ message: "Server error" });
  }
};

export const getMessagesByUserId = async (req, res) => {
  try {
    const myId = req.user._id;
    const { id: userToChatId } = req.params;

    const messages = await Message.find({
      $or: [
        { senderId: myId, receiverId: userToChatId },
        { senderId: userToChatId, receiverId: myId },
      ],
    });

    res.status(200).json(messages);
  } catch (error) {
    console.log("Error in getMessages controller: ", error.message);
    res.status(500).json({ error: "Internal server error" });
  }
};

export const sendMessage = async (req, res) => {
  try {
    // text may be ciphertext (Base64) when E2E encryption is active
    const { text, image, iv, isEncrypted } = req.body;
    const { id: receiverId } = req.params;
    const senderId = req.user._id;

    if (!text && !image) {
      return res.status(400).json({ message: "Text or image is required." });
    }
    if (senderId.equals(receiverId)) {
      return res.status(400).json({ message: "Cannot send messages to yourself." });
    }
    const receiverExists = await User.exists({ _id: receiverId });
    if (!receiverExists) {
      return res.status(404).json({ message: "Receiver not found." });
    }

    let imageUrl;
    if (image) {
      const uploadResponse = await cloudinary.uploader.upload(image);
      imageUrl = uploadResponse.secure_url;
    }

    if (isKafkaReady()) {
      // ── Kafka path (production / when Docker is running) ──────────────────
      const correlationId = randomUUID();

      await publishMessage(CHAT_TOPIC, {
        correlationId,
        senderId: senderId.toString(),
        receiverId: receiverId.toString(),
        text: text || null,
        image: imageUrl || null,
        iv: iv || null,
        isEncrypted: Boolean(isEncrypted),
      });

      // 202 Accepted — consumer will persist & emit socket event
      return res.status(202).json({ correlationId, status: "queued" });
    }

    // ── Direct path (fallback when Kafka is not running) ───────────────────
    // Saves directly to MongoDB and emits socket event immediately.
    // Behaviour is identical to the original pre-Kafka implementation.
    const newMessage = new Message({
      senderId,
      receiverId,
      text,
      image: imageUrl,
      iv,
      isEncrypted: Boolean(isEncrypted),
    });

    await newMessage.save();

    const receiverSocketId = getReceiverSocketId(receiverId);
    if (receiverSocketId) {
      io.to(receiverSocketId).emit("newMessage", newMessage);
    }

    // Confirm to sender so optimistic UI reconciles correctly
    const senderSocketId = getReceiverSocketId(senderId.toString());
    if (senderSocketId) {
      io.to(senderSocketId).emit("messageSaved", newMessage);
    }

    return res.status(201).json(newMessage);
  } catch (error) {
    console.log("Error in sendMessage controller: ", error.message);
    res.status(500).json({ error: "Internal server error" });
  }
};

export const getChatPartners = async (req, res) => {
  try {
    const loggedInUserId = req.user._id;

    // find all the messages where the logged-in user is either sender or receiver
    const messages = await Message.find({
      $or: [{ senderId: loggedInUserId }, { receiverId: loggedInUserId }],
    });

    const chatPartnerIds = [
      ...new Set(
        messages.map((msg) =>
          msg.senderId.toString() === loggedInUserId.toString()
            ? msg.receiverId.toString()
            : msg.senderId.toString()
        )
      ),
    ];

    const chatPartners = await User.find({ _id: { $in: chatPartnerIds } }).select("-password");

    res.status(200).json(chatPartners);
  } catch (error) {
    console.error("Error in getChatPartners: ", error.message);
    res.status(500).json({ error: "Internal server error" });
  }
};

/**
 * GET /api/messages/public-key/:userId
 * Returns the ECDH public key of the specified user, so the caller can
 * derive a shared AES-GCM key for E2E encryption.
 */
export const getPublicKey = async (req, res) => {
  try {
    const { userId } = req.params;
    const user = await User.findById(userId).select("publicKey");
    if (!user) return res.status(404).json({ message: "User not found" });

    res.status(200).json({ publicKey: user.publicKey });
  } catch (error) {
    console.error("Error in getPublicKey:", error);
    res.status(500).json({ error: "Internal server error" });
  }
};
