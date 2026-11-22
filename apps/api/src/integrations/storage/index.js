import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

/**
 * File storage adapters (owner decision 2026-11-22: cheapest object storage, never PostgreSQL).
 * Business code calls put / get / remove / downloadUrl with an opaque key and never talks to a vendor.
 *
 * - s3:     any S3-compatible service (Oracle Object Storage, Cloudflare R2, AWS S3, MinIO). Private
 *           bucket; downloads use links that expire after 60 seconds.
 * - local:  development only; files under LOCAL_STORAGE_DIR.
 * - memory: tests.
 * Keys never contain names, phone numbers or other personal data.
 */
export class StorageNotConfiguredError extends Error {
  constructor(message = 'File storage is not configured') {
    super(message);
    this.name = 'StorageNotConfiguredError';
  }
}

export function createMemoryStorage() {
  const files = new Map();
  return {
    provider: 'memory',
    files,
    async put(key, body, contentType) {
      files.set(key, { body: Buffer.from(body), contentType });
    },
    async get(key) {
      const f = files.get(key);
      if (!f) throw new Error('not found');
      return f;
    },
    async remove(key) {
      files.delete(key);
    },
    async downloadUrl() {
      return null; // stream through the API
    },
  };
}

function createLocalStorage(dir) {
  const full = (key) => {
    const p = path.resolve(dir, key);
    if (!p.startsWith(path.resolve(dir) + path.sep)) throw new Error('invalid key');
    return p;
  };
  return {
    provider: 'local',
    async put(key, body, contentType) {
      await mkdir(path.dirname(full(key)), { recursive: true });
      await writeFile(full(key), body);
      await writeFile(`${full(key)}.type`, contentType);
    },
    async get(key) {
      return {
        body: await readFile(full(key)),
        contentType: (await readFile(`${full(key)}.type`, 'utf8')).trim(),
      };
    },
    async remove(key) {
      await rm(full(key), { force: true });
      await rm(`${full(key)}.type`, { force: true });
    },
    async downloadUrl() {
      return null;
    },
  };
}

function createS3Storage(config) {
  const client = new S3Client({
    region: config.S3_REGION,
    endpoint: config.S3_ENDPOINT || undefined,
    forcePathStyle: config.S3_FORCE_PATH_STYLE,
    credentials: {
      accessKeyId: config.S3_ACCESS_KEY_ID,
      secretAccessKey: config.S3_SECRET_ACCESS_KEY,
    },
  });
  const Bucket = config.S3_BUCKET;
  return {
    provider: 's3',
    async put(key, body, contentType) {
      await client.send(
        new PutObjectCommand({ Bucket, Key: key, Body: body, ContentType: contentType }),
      );
    },
    async get(key) {
      const r = await client.send(new GetObjectCommand({ Bucket, Key: key }));
      return { body: Buffer.from(await r.Body.transformToByteArray()), contentType: r.ContentType };
    },
    async remove(key) {
      await client.send(new DeleteObjectCommand({ Bucket, Key: key }));
    },
    async downloadUrl(key, { fileName, contentType }) {
      return getSignedUrl(
        client,
        new GetObjectCommand({
          Bucket,
          Key: key,
          ResponseContentType: contentType,
          ResponseContentDisposition: `inline; filename="${fileName}"`,
        }),
        { expiresIn: 60 },
      );
    },
  };
}

function notConfigured(reason) {
  const fail = async () => {
    throw new StorageNotConfiguredError(reason);
  };
  return { provider: 'none', reason, put: fail, get: fail, remove: fail, downloadUrl: fail };
}

export function createStorage(config) {
  switch (config.STORAGE_PROVIDER) {
    case 's3':
      if (!config.S3_BUCKET || !config.S3_ACCESS_KEY_ID || !config.S3_SECRET_ACCESS_KEY) {
        return notConfigured('S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY are required');
      }
      return createS3Storage(config);
    case 'local':
      if (!['development', 'test'].includes(config.APP_ENV)) {
        return notConfigured('Local file storage is only allowed in development');
      }
      return createLocalStorage(config.LOCAL_STORAGE_DIR);
    default:
      return notConfigured('STORAGE_PROVIDER is not set');
  }
}
