import { create } from "zustand";
import { axiosInstance } from "../lib/axios";
import toast from "react-hot-toast";
import { useAuthStore } from "./useAuthStore";
import {
  importPublicKey,
  deriveSharedKey,
  encryptMessage,
  decryptMessage,
} from "../lib/crypto";

// ---------------------------------------------------------------------------
// Module-level shared key cache (keyed by userId string)
// Not in Zustand state because CryptoKey objects are not serialisable.
// ---------------------------------------------------------------------------
const sharedKeyCache = new Map();

/**
 * Fetches the peer's public key from the server, derives the AES-GCM shared
 * key using ECDH, and caches it.  Subsequent calls for the same userId are
 * instant (no network round-trip).
 *
 * @param {string} peerUserId
 * @returns {Promise<CryptoKey|null>} shared AES-GCM key, or null on failure
 */
async function getOrDeriveSharedKey(peerUserId) {
  if (sharedKeyCache.has(peerUserId)) {
    return sharedKeyCache.get(peerUserId);
  }

  try {
    const { keyPair } = useAuthStore.getState();
    if (!keyPair) return null;

    const res = await axiosInstance.get(`/messages/public-key/${peerUserId}`);
    const peerPublicKeyBase64 = res.data.publicKey;
    if (!peerPublicKeyBase64) return null;

    const peerPublicKey = await importPublicKey(peerPublicKeyBase64);
    const sharedKey = await deriveSharedKey(keyPair.privateKey, peerPublicKey);

    sharedKeyCache.set(peerUserId, sharedKey);
    return sharedKey;
  } catch (err) {
    console.error("Failed to derive shared key for", peerUserId, err);
    return null;
  }
}

/**
 * Tries to decrypt a message's text field in-place.
 * If decryption fails (e.g. wrong key / not encrypted), returns the message unchanged.
 *
 * @param {object} msg  - raw message object from server
 * @param {CryptoKey} sharedKey
 * @returns {object} message with plaintext `text`
 */
async function decryptMsg(msg, sharedKey) {
  if (!msg.isEncrypted || !msg.text || !msg.iv || !sharedKey) return msg;
  try {
    const plaintext = await decryptMessage(sharedKey, msg.text, msg.iv);
    return { ...msg, text: plaintext };
  } catch {
    // Decryption error — keep ciphertext so the user at least sees something
    return { ...msg, text: "[encrypted message]" };
  }
}

// ---------------------------------------------------------------------------
// Zustand store
// ---------------------------------------------------------------------------
export const useChatStore = create((set, get) => ({
  allContacts: [],
  chats: [],
  messages: [],
  activeTab: "chats",
  selectedUser: null,
  isUsersLoading: false,
  isMessagesLoading: false,
  isSoundEnabled: JSON.parse(localStorage.getItem("isSoundEnabled")) === true,

  toggleSound: () => {
    localStorage.setItem("isSoundEnabled", !get().isSoundEnabled);
    set({ isSoundEnabled: !get().isSoundEnabled });
  },

  setActiveTab: (tab) => set({ activeTab: tab }),
  setSelectedUser: (selectedUser) => set({ selectedUser }),

  getAllContacts: async () => {
    set({ isUsersLoading: true });
    try {
      const res = await axiosInstance.get("/messages/contacts");
      set({ allContacts: res.data });
    } catch (error) {
      toast.error(error.response.data.message);
    } finally {
      set({ isUsersLoading: false });
    }
  },

  getMyChatPartners: async () => {
    set({ isUsersLoading: true });
    try {
      const res = await axiosInstance.get("/messages/chats");
      set({ chats: res.data });
    } catch (error) {
      toast.error(error.response.data.message);
    } finally {
      set({ isUsersLoading: false });
    }
  },

  getMessagesByUserId: async (userId) => {
    set({ isMessagesLoading: true });
    try {
      const res = await axiosInstance.get(`/messages/${userId}`);

      // Derive the shared key once, then decrypt all encrypted messages
      const sharedKey = await getOrDeriveSharedKey(userId);
      const decrypted = await Promise.all(res.data.map((msg) => decryptMsg(msg, sharedKey)));

      set({ messages: decrypted });
    } catch (error) {
      toast.error(error.response?.data?.message || "Something went wrong");
    } finally {
      set({ isMessagesLoading: false });
    }
  },

  sendMessage: async (messageData) => {
    const { selectedUser, messages } = get();
    const { authUser } = useAuthStore.getState();

    const tempId = `temp-${Date.now()}`;

    // Show the unencrypted text optimistically so the sender sees plaintext
    const optimisticMessage = {
      _id: tempId,
      senderId: authUser._id,
      receiverId: selectedUser._id,
      text: messageData.text,
      image: messageData.image,
      createdAt: new Date().toISOString(),
      isOptimistic: true,
    };
    set({ messages: [...messages, optimisticMessage] });

    try {
      let payload = { image: messageData.image };

      if (messageData.text) {
        // Attempt E2E encryption
        const sharedKey = await getOrDeriveSharedKey(selectedUser._id);

        if (sharedKey) {
          const { ciphertext, iv } = await encryptMessage(sharedKey, messageData.text);
          payload.text = ciphertext;
          payload.iv = iv;
          payload.isEncrypted = true;
        } else {
          // Fallback: send plaintext if key derivation failed
          payload.text = messageData.text;
          payload.isEncrypted = false;
        }
      }

      // POST to backend — returns 202 (queued via Kafka)
      await axiosInstance.post(`/messages/send/${selectedUser._id}`, payload);

      // The authoritative saved message arrives via the "messageSaved" socket event
      // (emitted by the Kafka consumer). We remove the optimistic message then.
      // The socket listener below handles reconciliation.
    } catch (error) {
      // Remove optimistic message on failure
      set({ messages });
      toast.error(error.response?.data?.message || "Something went wrong");
    }
  },

  subscribeToMessages: () => {
    const { selectedUser, isSoundEnabled } = get();
    if (!selectedUser) return;

    const socket = useAuthStore.getState().socket;

    // New message from the OTHER user (real-time delivery)
    socket.on("newMessage", async (newMessage) => {
      const isMessageSentFromSelectedUser = newMessage.senderId === selectedUser._id;
      if (!isMessageSentFromSelectedUser) return;

      const sharedKey = await getOrDeriveSharedKey(newMessage.senderId);
      const decrypted = await decryptMsg(newMessage, sharedKey);

      const currentMessages = get().messages;
      set({ messages: [...currentMessages, decrypted] });

      if (isSoundEnabled) {
        const notificationSound = new Audio("/sounds/notification.mp3");
        notificationSound.currentTime = 0;
        notificationSound.play().catch((e) => console.log("Audio play failed:", e));
      }
    });

    // Kafka consumer confirms the message was saved — reconcile optimistic UI
    socket.on("messageSaved", async (savedMessage) => {
      const { authUser } = useAuthStore.getState();

      // Only process confirmations for messages sent by ME in the current chat
      if (
        savedMessage.senderId !== authUser._id ||
        savedMessage.receiverId !== selectedUser._id
      ) {
        return;
      }

      // Decrypt if encrypted (sender can decrypt their own messages too)
      const sharedKey = sharedKeyCache.get(selectedUser._id) || null;
      const decrypted = await decryptMsg(savedMessage, sharedKey);

      // Replace the optimistic placeholder with the real saved message
      set((state) => ({
        messages: state.messages
          .filter((m) => !m.isOptimistic)
          .concat(decrypted),
      }));
    });
  },

  unsubscribeFromMessages: () => {
    const socket = useAuthStore.getState().socket;
    socket.off("newMessage");
    socket.off("messageSaved");
  },
}));
