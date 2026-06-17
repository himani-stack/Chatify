/**
 * crypto.js — End-to-End Encryption utilities using the browser's Web Crypto API.
 *
 * Encryption scheme:
 *   - Key exchange : ECDH (P-256 curve)
 *   - Symmetric    : AES-GCM (256-bit key derived via ECDH)
 *   - Encoding     : All binary values are Base64-encoded for JSON transport
 *
 * No third-party libraries are used — only the built-in window.crypto.subtle API.
 */

// ---------------------------------------------------------------------------
// Key Generation
// ---------------------------------------------------------------------------

/**
 * Generates an ephemeral ECDH P-256 key pair for this session.
 * @returns {Promise<CryptoKeyPair>}
 */
export async function generateKeyPair() {
  return window.crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,   // extractable — we need to export the public key for the server
    ["deriveKey", "deriveBits"]
  );
}

// ---------------------------------------------------------------------------
// Key Export / Import
// ---------------------------------------------------------------------------

/**
 * Exports a CryptoKey public key as a Base64 string (SPKI format).
 * @param {CryptoKey} publicKey
 * @returns {Promise<string>} Base64-encoded SPKI
 */
export async function exportPublicKey(publicKey) {
  const spki = await window.crypto.subtle.exportKey("spki", publicKey);
  return arrayBufferToBase64(spki);
}

/**
 * Imports a peer's Base64-encoded SPKI public key into a CryptoKey.
 * @param {string} base64Spki
 * @returns {Promise<CryptoKey>}
 */
export async function importPublicKey(base64Spki) {
  const spki = base64ToArrayBuffer(base64Spki);
  return window.crypto.subtle.importKey(
    "spki",
    spki,
    { name: "ECDH", namedCurve: "P-256" },
    false,  // not extractable on the receiver side
    []      // no usages on the imported public key — only used in deriveKey
  );
}

/**
 * Exports a private key to JWK format for local storage.
 */
export async function exportPrivateKey(privateKey) {
  return window.crypto.subtle.exportKey("jwk", privateKey);
}

/**
 * Imports a private key from JWK format from local storage.
 */
export async function importPrivateKey(jwk) {
  return window.crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "ECDH", namedCurve: "P-256" },
    true, // keep extractable so it can be re-saved if needed
    ["deriveKey", "deriveBits"]
  );
}

// ---------------------------------------------------------------------------
// Shared Key Derivation
// ---------------------------------------------------------------------------

/**
 * Derives a 256-bit AES-GCM shared key using ECDH.
 * Both sides arrive at the same key without ever transmitting it.
 *
 * @param {CryptoKey} privateKey  - caller's ECDH private key
 * @param {CryptoKey} peerPublicKey - the other party's ECDH public key
 * @returns {Promise<CryptoKey>} AES-GCM 256-bit symmetric key
 */
export async function deriveSharedKey(privateKey, peerPublicKey) {
  return window.crypto.subtle.deriveKey(
    { name: "ECDH", public: peerPublicKey },
    privateKey,
    { name: "AES-GCM", length: 256 },
    false,  // not extractable — keep it opaque in memory
    ["encrypt", "decrypt"]
  );
}

// ---------------------------------------------------------------------------
// Encrypt / Decrypt
// ---------------------------------------------------------------------------

/**
 * Encrypts a plaintext string with AES-GCM.
 *
 * @param {CryptoKey} sharedKey - AES-GCM key derived via deriveSharedKey()
 * @param {string} plaintext
 * @returns {Promise<{ ciphertext: string, iv: string }>} Both values are Base64.
 */
export async function encryptMessage(sharedKey, plaintext) {
  const iv = window.crypto.getRandomValues(new Uint8Array(12)); // 96-bit IV for AES-GCM
  const encoded = new TextEncoder().encode(plaintext);

  const ciphertextBuffer = await window.crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    sharedKey,
    encoded
  );

  return {
    ciphertext: arrayBufferToBase64(ciphertextBuffer),
    iv: arrayBufferToBase64(iv),
  };
}

/**
 * Decrypts an AES-GCM ciphertext back to a plaintext string.
 *
 * @param {CryptoKey} sharedKey - same AES-GCM key used to encrypt
 * @param {string} ciphertextBase64 - Base64 ciphertext
 * @param {string} ivBase64         - Base64 IV
 * @returns {Promise<string>} plaintext
 */
export async function decryptMessage(sharedKey, ciphertextBase64, ivBase64) {
  const ciphertext = base64ToArrayBuffer(ciphertextBase64);
  const iv = base64ToArrayBuffer(ivBase64);

  const decryptedBuffer = await window.crypto.subtle.decrypt(
    { name: "AES-GCM", iv },
    sharedKey,
    ciphertext
  );

  return new TextDecoder().decode(decryptedBuffer);
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return window.btoa(binary);
}

function base64ToArrayBuffer(base64) {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}
