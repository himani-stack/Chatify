<h1 align="center">✨ Enterprise-Grade Chat App ✨</h1>

<p align="center">
  A highly scalable, secure, and real-time chat application built with modern web technologies. Designed to demonstrate enterprise architecture patterns including End-to-End Encryption (E2E), Message Queuing, and WebSockets.
</p>

## 🚀 Key Architectural Features

- **🔐 End-to-End Encryption (E2E)**
  - Messages are encrypted on the sender's device and decrypted only on the receiver's device.
  - Built purely with the native **Web Crypto API** (no third-party crypto libraries).
  - Uses **ECDH (P-256)** for secure key exchange and **AES-GCM (256-bit)** for symmetric encryption.
  - Ephemeral keys are generated per-user and safely persisted in IndexedDB/localStorage.
  - The server only stores Base64 ciphertext, ensuring zero-knowledge privacy.

- **📨 Distributed Message Queue (Apache Kafka)**
  - Implemented a highly scalable Kafka event streaming architecture.
  - `chat-messages` topic efficiently handles high-throughput message ingestion.
  - Automatic fallback to direct MongoDB inserts if Kafka is unavailable.
  - Kafka broker orchestrated locally via **Docker Compose**.

- **🚦 Advanced Security & Rate Limiting**
  - Custom JWT Authentication (HttpOnly cookies).
  - **Arcjet** integration to prevent bot attacks, spam, and brute-force login attempts.

- **⚡ Real-time Communication**
  - **Socket.io** integration for instant message delivery and online/offline presence indicators.
  - Optimistic UI updates for a lightning-fast user experience.

- **🗂️ Media & Notifications**
  - Seamless image uploads via **Cloudinary**.
  - Welcome emails triggered asynchronously via **Resend**.
  - Notification and typing sounds for an engaging UI.

- **🎨 Modern Frontend Stack**
  - Built with **React**, **Zustand** (state management), **Tailwind CSS**, and **DaisyUI**.

---

## 🏗️ System Architecture

1. **User A** generates an ECDH key pair and publishes the public key to the server.
2. **User A** writes a message, fetches **User B's** public key, and derives a shared secret.
3. The message is encrypted with **AES-GCM** and sent to the Node.js/Express backend.
4. The backend pushes the ciphertext into an **Apache Kafka** queue and returns a `202 Accepted`.
5. A Kafka consumer pulls the message, saves it to **MongoDB**, and broadcasts a real-time event via **Socket.io**.
6. **User B** receives the ciphertext via WebSocket, derives the same shared secret, and decrypts the message locally.

---

## 🧪 Local Setup

### 1. Start Kafka (Docker)
```bash
docker-compose up -d
```

### 2. Configure Backend (`backend/.env`)
```env
PORT=3000
NODE_ENV=development

# Database
MONGO_URI=your_mongo_uri_here

# Auth
JWT_SECRET=your_jwt_secret

# Emails
RESEND_API_KEY=your_resend_api_key
EMAIL_FROM=your_email@example.com
EMAIL_FROM_NAME=Chatify

# Frontend
CLIENT_URL=http://localhost:5173

# Images
CLOUDINARY_CLOUD_NAME=your_cloudinary_cloud_name
CLOUDINARY_API_KEY=your_cloudinary_api_key
CLOUDINARY_API_SECRET=your_cloudinary_api_secret

# Rate Limiting
ARCJET_KEY=your_arcjet_key
ARCJET_ENV=development

# Kafka
KAFKA_BROKER=localhost:9092
```

### 3. Run the Backend
```bash
cd backend
npm install
npm run dev
```

### 4. Run the Frontend
```bash
cd frontend
npm install
npm run dev
```
