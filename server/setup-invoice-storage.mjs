/**
 * setup-invoice-storage.mjs
 * Creates the PRIVATE Supabase Storage bucket that holds invoice PDFs.
 *
 * Invoices contain customer names, phone numbers and addresses, so the bucket
 * is never public: files can only be read with the service-role key or a
 * short-lived signed URL issued by the backend.
 *
 * Safe to re-run: if the bucket already exists it is checked (and made private
 * again if someone switched it to public) instead of being recreated.
 *
 * Run from: server/
 *   node setup-invoice-storage.mjs
 */

import { createClient } from "@supabase/supabase-js";
import * as dotenv from "dotenv";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: join(rootDir, ".env") });

const bucketName = process.env.SUPABASE_INVOICE_BUCKET || "aaspass-invoices";
const supabaseUrl = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceRoleKey) {
  console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Add them to server/.env.");
  process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const bucketOptions = {
  public: false,
  allowedMimeTypes: ["application/pdf"],
  fileSizeLimit: "5MB",
};

const { data: existing, error: getError } = await supabase.storage.getBucket(bucketName);

if (existing) {
  if (existing.public) {
    const { error } = await supabase.storage.updateBucket(bucketName, bucketOptions);
    if (error) throw new Error(`Bucket "${bucketName}" is PUBLIC and could not be made private: ${error.message}`);
    console.log(`Bucket "${bucketName}" was public; it is now private.`);
  } else {
    console.log(`Bucket "${bucketName}" already exists and is private. Nothing to do.`);
  }
} else {
  if (getError && !/not found/i.test(getError.message)) {
    throw new Error(`Could not check bucket "${bucketName}": ${getError.message}`);
  }
  const { error } = await supabase.storage.createBucket(bucketName, bucketOptions);
  if (error) throw new Error(`Could not create bucket "${bucketName}": ${error.message}`);
  console.log(`Created private bucket "${bucketName}" (PDF only, max 5 MB per file).`);
}

// Verify the final state.
const { data: bucket, error: verifyError } = await supabase.storage.getBucket(bucketName);
if (verifyError || !bucket) throw new Error(`Verification failed: ${verifyError?.message}`);
console.log(
  `Verified: public=${bucket.public}, allowed types=${JSON.stringify(bucket.allowed_mime_types)}, size limit=${bucket.file_size_limit} bytes`,
);
