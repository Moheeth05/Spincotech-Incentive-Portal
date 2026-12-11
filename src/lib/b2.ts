import 'server-only';
import { S3Client } from '@aws-sdk/client-s3';

// Shared Backblaze B2 (S3-compatible) client. Server-only: the keys never reach the browser.
// The bucket is private; the browser only ever gets short-lived presigned URLs.

function env(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

declare global {
  var _b2Client: S3Client | undefined;
}

export function b2(): S3Client {
  if (!global._b2Client) {
    global._b2Client = new S3Client({
      endpoint: env('B2_ENDPOINT'),
      region: env('B2_REGION'),
      credentials: { accessKeyId: env('B2_KEY_ID'), secretAccessKey: env('B2_APPLICATION_KEY') },
      // B2 doesn't support the newer default request checksums on presigned PUTs.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }
  return global._b2Client;
}

export function bucket(): string {
  return env('B2_BUCKET_NAME');
}

export const EXCEL_PREFIX = 'excel/';
export const DOCUMENTS_PREFIX = 'documents/';
