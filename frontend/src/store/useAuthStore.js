import { create } from "zustand";
import { axiosInstance } from "../lib/axios";
import toast from "react-hot-toast";
import { io } from "socket.io-client";
import { generateKeyPair, exportPublicKey, importPublicKey, exportPrivateKey, importPrivateKey } from "../lib/crypto";

const BASE_URL = import.meta.env.MODE === "development" ? "http://localhost:3000" : "/";

export const useAuthStore = create((set, get) => ({
  authUser: null,
  isCheckingAuth: true,
  isSigningUp: false,
  isLoggingIn: false,
  socket: null,
  onlineUsers: [],
  // E2E Encryption: in-memory ECDH key pair (regenerated each session)
  keyPair: null,

  checkAuth: async () => {
    try {
      const res = await axiosInstance.get("/auth/check");
      set({ authUser: res.data });
      get().connectSocket();
      await get()._initEncryption();
    } catch (error) {
      console.log("Error in authCheck:", error);
      set({ authUser: null });
    } finally {
      set({ isCheckingAuth: false });
    }
  },

  signup: async (data) => {
    set({ isSigningUp: true });
    try {
      const res = await axiosInstance.post("/auth/signup", data);
      set({ authUser: res.data });

      toast.success("Account created successfully!");
      get().connectSocket();
      await get()._initEncryption();
    } catch (error) {
      toast.error(error.response.data.message);
    } finally {
      set({ isSigningUp: false });
    }
  },

  login: async (data) => {
    set({ isLoggingIn: true });
    try {
      const res = await axiosInstance.post("/auth/login", data);
      set({ authUser: res.data });

      toast.success("Logged in successfully");

      get().connectSocket();
      await get()._initEncryption();
    } catch (error) {
      toast.error(error.response.data.message);
    } finally {
      set({ isLoggingIn: false });
    }
  },

  logout: async () => {
    try {
      await axiosInstance.post("/auth/logout");
      set({ authUser: null, keyPair: null });
      toast.success("Logged out successfully");
      get().disconnectSocket();
    } catch (error) {
      toast.error("Error logging out");
      console.log("Logout error:", error);
    }
  },

  updateProfile: async (data) => {
    try {
      const res = await axiosInstance.put("/auth/update-profile", data);
      set({ authUser: res.data });
      toast.success("Profile updated successfully");
    } catch (error) {
      console.log("Error in update profile:", error);
      toast.error(error.response.data.message);
    }
  },

  connectSocket: () => {
    const { authUser } = get();
    if (!authUser || get().socket?.connected) return;

    const socket = io(BASE_URL, {
      withCredentials: true, // this ensures cookies are sent with the connection
    });

    socket.connect();

    set({ socket });

    // listen for online users event
    socket.on("getOnlineUsers", (userIds) => {
      set({ onlineUsers: userIds });
    });
  },

  disconnectSocket: () => {
    if (get().socket?.connected) get().socket.disconnect();
  },

  /**
   * _initEncryption — internal helper called after every successful auth.
   * Checks localStorage for an existing ECDH key pair for this user.
   * If none exists, generates a new one and saves it.
   * Uploads the public key to the server so partners can derive a shared key.
   */
  _initEncryption: async () => {
    try {
      const { authUser } = get();
      if (!authUser) return;

      const storageKey = `chatify_e2e_keys_${authUser._id}`;
      const savedKeysStr = localStorage.getItem(storageKey);
      
      let keyPair;
      let publicKeyBase64;

      if (savedKeysStr) {
        // Load existing keys from local storage
        const savedKeys = JSON.parse(savedKeysStr);
        const privateKey = await importPrivateKey(savedKeys.privateJwk);
        const publicKey = await importPublicKey(savedKeys.publicSpkiBase64);
        keyPair = { privateKey, publicKey };
        publicKeyBase64 = savedKeys.publicSpkiBase64;
      } else {
        // Generate new keys
        keyPair = await generateKeyPair();
        publicKeyBase64 = await exportPublicKey(keyPair.publicKey);
        const privateJwk = await exportPrivateKey(keyPair.privateKey);
        
        // Save to local storage
        localStorage.setItem(storageKey, JSON.stringify({
          privateJwk,
          publicSpkiBase64: publicKeyBase64
        }));
      }

      // Always update server with the active public key
      await axiosInstance.put("/auth/public-key", { publicKey: publicKeyBase64 });

      set({ keyPair });
      console.log("🔐 E2E encryption initialised (keys persistent)");
    } catch (error) {
      console.error("⚠️  E2E encryption init failed:", error);
      // Non-fatal: the app works without encryption if the key upload fails
    }
  },
}));
