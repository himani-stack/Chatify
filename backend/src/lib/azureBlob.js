import { BlobServiceClient } from "@azure/storage-blob";
import { ENV } from "./env.js";
import { randomUUID } from "crypto";

// Lazily initialised so the server still starts even if Azure vars aren't set yet
let containerClient = null;

function getContainerClient() {
  if (!containerClient) {
    if (!ENV.AZURE_STORAGE_CONNECTION_STRING || !ENV.AZURE_STORAGE_CONTAINER_NAME) {
      throw new Error(
        "Azure Storage env vars are missing: AZURE_STORAGE_CONNECTION_STRING and AZURE_STORAGE_CONTAINER_NAME must be set."
      );
    }
    const blobServiceClient = BlobServiceClient.fromConnectionString(
      ENV.AZURE_STORAGE_CONNECTION_STRING
    );
    containerClient = blobServiceClient.getContainerClient(ENV.AZURE_STORAGE_CONTAINER_NAME);
  }
  return containerClient;
}

/**
 * Uploads a base64-encoded data URL to Azure Blob Storage.
 *
 * @param {string} base64DataUrl  - e.g. "data:image/png;base64,iVBORw0KGgo..."
 * @param {string} [prefix="img"] - optional prefix for the blob name
 * @returns {Promise<string>} - the public URL of the uploaded blob
 */
export async function uploadBase64Image(base64DataUrl, prefix = "img") {
  // Strip the "data:<mime>;base64," header
  const matches = base64DataUrl.match(/^data:([A-Za-z-+/]+);base64,(.+)$/);
  if (!matches) {
    throw new Error("Invalid base64 data URL format");
  }

  const mimeType = matches[1];
  const base64Data = matches[2];
  const buffer = Buffer.from(base64Data, "base64");

  // Derive extension from MIME type (e.g. "image/png" → "png")
  const ext = mimeType.split("/")[1] || "jpg";
  const blobName = `${prefix}/${randomUUID()}.${ext}`;

  const client = getContainerClient();
  const blockBlobClient = client.getBlockBlobClient(blobName);

  await blockBlobClient.uploadData(buffer, {
    blobHTTPHeaders: { blobContentType: mimeType },
  });

  return blockBlobClient.url;
}
