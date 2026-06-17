import { Kafka, logLevel } from "kafkajs";
import { ENV } from "./env.js";

// ---------------------------------------------------------------------------
// Kafka client
// ---------------------------------------------------------------------------
const kafka = new Kafka({
  clientId: "chatify",
  brokers: [ENV.KAFKA_BROKER || "localhost:9092"],
  logLevel: logLevel.WARN,
  retry: {
    initialRetryTime: 300,
    retries: 8,
  },
});

export const CHAT_TOPIC = "chat-messages";

// Tracks whether the producer successfully connected
let producerReady = false;

// ---------------------------------------------------------------------------
// Producer
// ---------------------------------------------------------------------------
const producer = kafka.producer();

export async function connectKafkaProducer() {
  await producer.connect();
  producerReady = true;
  console.log("✅ Kafka producer connected");
}

/** Returns true only when the producer is connected and ready. */
export function isKafkaReady() {
  return producerReady;
}

/**
 * Publish a JSON-serialisable payload to a Kafka topic.
 * @param {string} topic
 * @param {object} payload
 */
export async function publishMessage(topic, payload) {
  await producer.send({
    topic,
    messages: [{ value: JSON.stringify(payload) }],
  });
}

// ---------------------------------------------------------------------------
// Consumer
// ---------------------------------------------------------------------------
const consumer = kafka.consumer({ groupId: "chatify-group" });

export async function connectKafkaConsumer() {
  await consumer.connect();
  await consumer.subscribe({ topic: CHAT_TOPIC, fromBeginning: false });
  console.log("✅ Kafka consumer connected and subscribed to:", CHAT_TOPIC);
}

/**
 * Start consuming messages. The provided callback receives each parsed payload.
 * @param {(payload: object) => Promise<void>} onMessage
 */
export async function startConsuming(onMessage) {
  await consumer.run({
    eachMessage: async ({ message }) => {
      try {
        const payload = JSON.parse(message.value.toString());
        await onMessage(payload);
      } catch (err) {
        console.error("Kafka consumer error processing message:", err);
      }
    },
  });
}
