// The few S3 calls the app makes to Backblaze B2, signed with Signature V4. The full AWS SDK is
// far too heavy for Cloudflare's 10 ms of CPU per request.
import { createHash, createHmac } from 'node:crypto';
import { current } from './context.js';

class Command { constructor(input) { this.input = input; } }
export class PutObjectCommand extends Command { method = 'PUT'; }
export class GetObjectCommand extends Command { method = 'GET'; }
export class DeleteObjectCommand extends Command { method = 'DELETE'; }
export class HeadBucketCommand extends Command { method = 'HEAD'; }

const encodeRfc3986 = (s) => encodeURIComponent(s).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const hmac = (key, data) => createHmac('sha256', key).update(data).digest();

/** A URL that lets its holder do exactly this one thing until it expires. */
export function presign(client, command, { expiresIn = 900, date = new Date() } = {}) {
  const { region, endpoint, credentials } = client.config;
  const { Bucket, Key, ContentType, ResponseContentDisposition, ResponseContentType } = command.input;
  const base = new URL(endpoint);
  const path = `/${encodeRfc3986(Bucket)}${Key === undefined ? '' : `/${String(Key).split('/').map(encodeRfc3986).join('/')}`}`;
  const stamp = date.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const scope = `${stamp.slice(0, 8)}/${region}/s3/aws4_request`;
  const headers = { host: base.host, ...(ContentType ? { 'content-type': ContentType.trim() } : {}) };
  const signed = Object.keys(headers).sort().join(';');
  const query = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Content-Sha256': 'UNSIGNED-PAYLOAD',
    'X-Amz-Credential': `${credentials.accessKeyId}/${scope}`,
    'X-Amz-Date': stamp,
    'X-Amz-Expires': String(expiresIn),
    'X-Amz-SignedHeaders': signed,
    ...(ResponseContentDisposition ? { 'response-content-disposition': ResponseContentDisposition } : {}),
    ...(ResponseContentType ? { 'response-content-type': ResponseContentType } : {}),
  };
  const canonicalQuery = Object.keys(query).sort().map(k => `${encodeRfc3986(k)}=${encodeRfc3986(query[k])}`).join('&');
  const canonical = [command.method, path, canonicalQuery, ...Object.keys(headers).sort().map(k => `${k}:${headers[k]}`), '', signed, 'UNSIGNED-PAYLOAD'].join('\n');
  const toSign = ['AWS4-HMAC-SHA256', stamp, scope, createHash('sha256').update(canonical).digest('hex')].join('\n');
  const key = [stamp.slice(0, 8), region, 's3', 'aws4_request'].reduce(hmac, `AWS4${credentials.secretAccessKey}`);
  return `${base.origin}${path}?${canonicalQuery}&X-Amz-Signature=${hmac(key, toSign).toString('hex')}`;
}

export class S3Client {
  constructor(config) { this.config = config; }
  async send(command) {
    const res = await current().http(presign(this, command, { expiresIn: 60 }), { method: command.method });
    // Deleting something already gone is a success, as it is with S3.
    if (!res.ok && !(command.method === 'DELETE' && res.status === 404)) {
      throw Object.assign(new Error(`Storage request failed (${res.status})`), { name: res.status === 404 ? 'NotFound' : res.status === 403 ? 'AccessDenied' : 'StorageError' });
    }
    return {};
  }
}
