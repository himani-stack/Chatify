import express from "express";
import { signup, login, logout, updateProfile, storePublicKey } from "../controllers/auth.controller.js";
import { protectRoute } from "../middleware/auth.middleware.js";
import { arcjetProtection } from "../middleware/arcjet.middleware.js";

const router = express.Router();

router.use(arcjetProtection);

router.post("/signup", signup);
router.post("/login", login);
router.post("/logout", logout);

router.put("/update-profile", protectRoute, updateProfile);

// E2E Encryption: store the authenticated user's ECDH public key
router.put("/public-key", protectRoute, storePublicKey);

router.get("/check", protectRoute, (req, res) => res.status(200).json(req.user));

export default router;
