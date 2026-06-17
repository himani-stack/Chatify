import express from "express";
import cookieParser from "cookie-parser";
import path from "path";
import cors from "cors";

import authRoutes from "./routes/auth.route.js";
import messageRoutes from "./routes/message.route.js";
import { connectDB } from "./lib/db.js";
import { ENV } from "./lib/env.js";
import { app, server } from "./lib/socket.js";
import { connectKafkaProducer, connectKafkaConsumer, startConsuming } from "./lib/kafka.js";
import { getReceiverSocketId, io } from "./lib/socket.js";
import Message from "./models/Message.js";

const __dirname = path.resolve();

const PORT = ENV.PORT || 3000;

app.use(express.json({ limit: "5mb" })); // req.body
app.use(cors({ origin: ENV.CLIENT_URL, credentials: true }));
app.use(cookieParser());

app.use("/api/auth", authRoutes);
app.use("/api/messages", messageRoutes);

// make ready for deployment
if (ENV.NODE_ENV === "production") {
  app.use(express.static(path.join(__dirname, "../frontend/dist")));

  app.get("*", (_, res) => {
    res.sendFile(path.join(__dirname, "../frontend", "dist", "index.html"));
  });
}

/**
 * Kafka consumer callback — runs for every message dequeued from the
 * "chat-messages" topic.  Persists to MongoDB then delivers via Socket.io.
 */
async function handleKafkaMessage(payload) {
  const { senderId, receiverId, text, image, iv, isEncrypted } = payload;

  const newMessage = new Message({
    senderId,
    receiverId,
    text,
    image,
    iv,
    isEncrypted,
  });

  await newMessage.save();

  // Emit to the receiver's socket (if online)
  const receiverSocketId = getReceiverSocketId(receiverId);
  if (receiverSocketId) {
    io.to(receiverSocketId).emit("newMessage", newMessage);
  }

  // Also emit back to the sender so their optimistic message can be
  // reconciled with the real saved document (correct _id, timestamps, etc.)
  const senderSocketId = getReceiverSocketId(senderId);
  if (senderSocketId) {
    io.to(senderSocketId).emit("messageSaved", newMessage);
  }
}

server.listen(PORT, async () => {
  console.log("Server running on port: " + PORT);
  connectDB();

  try {
    await connectKafkaProducer();
    await connectKafkaConsumer();
    await startConsuming(handleKafkaMessage);
  } catch (err) {
    console.error("⚠️  Kafka setup failed (messages will not be persisted via queue):", err.message);
  }
});
