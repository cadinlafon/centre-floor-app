import { S3Client, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { deleteRecordingObject, storageConfigured } from './liveCore.js';

// File deleters for Élan Admin → Data: the main bucket (videos, thumbnails, chat files — same
// settings as the media function) and the recordings key. null when that storage isn't set up.
let s3 = null;
function mainStorage() {
  const { B2_KEY_ID, B2_APPLICATION_KEY, B2_BUCKET_NAME, B2_S3_ENDPOINT } = process.env;
  if (!B2_KEY_ID || !B2_APPLICATION_KEY || !B2_BUCKET_NAME || !B2_S3_ENDPOINT) return null;
  s3 ||= new S3Client({
    region: B2_S3_ENDPOINT.match(/s3\.([^.]+)\.backblazeb2\.com/)?.[1] || 'us-west-004', endpoint: B2_S3_ENDPOINT, forcePathStyle: true,
    credentials: { accessKeyId: B2_KEY_ID, secretAccessKey: B2_APPLICATION_KEY },
    requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED',
  });
  return (key) => s3.send(new DeleteObjectCommand({ Bucket: B2_BUCKET_NAME, Key: key }));
}

export function fileDeleters() {
  return { main: mainStorage(), recording: storageConfigured() ? deleteRecordingObject : null };
}
