import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, unlink } from 'node:fs/promises';
import { dirname, join, basename } from 'node:path';
import { GetObjectCommand, PutObjectCommand, S3Client, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '../config/env';
import { PRESIGNED_GET_TTL_SECONDS } from '@org/shared';

export interface StoredObject {
  key: string;
}

@Injectable()
export class StorageService {
  private s3: S3Client | null = null;

  private client(): S3Client {
    if (!this.s3) {
      this.s3 = new S3Client({
        region: env.S3_REGION,
        ...(env.S3_ENDPOINT ? { endpoint: env.S3_ENDPOINT, forcePathStyle: true } : {}),
        credentials: env.S3_ACCESS_KEY_ID
          ? { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY ?? '' }
          : undefined,
      });
    }
    return this.s3;
  }

  async put(prefix: string, body: Buffer, contentType: string, ext?: string): Promise<StoredObject> {
    const key = `${prefix}/${randomUUID()}${ext ? `.${ext}` : ''}`;
    if (env.STORAGE_PROVIDER === 's3') {
      await this.client().send(
        new PutObjectCommand({ Bucket: env.S3_BUCKET, Key: key, Body: body, ContentType: contentType }),
      );
      return { key };
    }
    const path = join(env.LOCAL_STORAGE_DIR, key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, body);
    return { key };
  }

  async get(key: string): Promise<Buffer> {
    if (env.STORAGE_PROVIDER === 's3') {
      const out = await this.client().send(new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
      const chunks: Buffer[] = [];
      for await (const chunk of out.Body as AsyncIterable<Uint8Array>) chunks.push(Buffer.from(chunk));
      return Buffer.concat(chunks);
    }
    return readFile(join(env.LOCAL_STORAGE_DIR, key));
  }

  async presignedGet(key: string): Promise<string> {
    if (env.STORAGE_PROVIDER === 's3') {
      return getSignedUrl(
        this.client(),
        new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }),
        { expiresIn: PRESIGNED_GET_TTL_SECONDS },
      );
    }
    // Local dev: served by a signed-ish route on the API itself.
    return `${env.API_URL}/api/files/${encodeURIComponent(key)}`;
  }

  async remove(key: string): Promise<void> {
    if (env.STORAGE_PROVIDER === 's3') {
      await this.client().send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
      return;
    }
    try {
      await unlink(join(env.LOCAL_STORAGE_DIR, key));
    } catch {
      /* already gone */
    }
  }

  localPath(key: string): string {
    return join(env.LOCAL_STORAGE_DIR, basename(key));
  }
}
