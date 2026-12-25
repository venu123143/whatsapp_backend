import crypto from "crypto";
import type { Readable } from "stream";
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetBucketPolicyCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  ListPartsCommand,
  PutBucketPolicyCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
  type PutObjectCommandInput,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import slugifyModule from "slugify";
import { env } from "../config/env.js";
import { S3_CONSTANTS } from "../constants/index.js";
import { getContentDispositionForMime } from "../utils/fileTypes.js";
import { logger } from "../utils/logger.js";

const slugify = (typeof slugifyModule === "function" ? slugifyModule : (slugifyModule as unknown as { default: typeof slugifyModule }).default);

export interface IFile {
  filename: string;
  mimetype: string;
  buffer: Buffer<ArrayBufferLike>;
  size: number;
  originalName: string;
}

export interface ChunkMetadata {
  chunkNumber: number;
  totalChunks: number;
  fileSize: number;
  originalFileName: string;
  mimeType: string;
  checksum: string;
}

export enum FolderNameEnum {
  FILES = "files",
  VIDEOS = "videos",
  AUDIOS = "audios",
  IMAGES = "images",
  DOCUMENTS = "documents",
  INVOICES = "invoices",
}

export class S3Service {
  private readonly s3Client: S3Client;

  constructor() {
    const { accessKey, secretKey, endpoint, region } = env.s3;
    this.s3Client = new S3Client({
      endpoint: endpoint || undefined,
      region: region || "auto",
      credentials: {
        accessKeyId: accessKey,
        secretAccessKey: secretKey,
      },
      forcePathStyle: true,
    });
  }

  private getPublicBaseUrl(): string {
    const publicBase = env.s3.publicUrl.trim().replace(/\/+$/, "");
    if (publicBase) return publicBase;
    const baseEndpoint = env.s3.endpoint.replace(/\/+$/, "");
    return `${baseEndpoint}/${env.s3.bucketName}`;
  }

  public buildCDNUrl(key: string): string {
    const cleanKey = key.startsWith("/") ? key.slice(1) : key;
    return `${this.getPublicBaseUrl()}/${cleanKey}`;
  }

  private getKnownBaseUrls(): string[] {
    const bases: string[] = [];
    const publicBase = env.s3.publicUrl.trim().replace(/\/+$/, "");
    if (publicBase) bases.push(publicBase);
    const endpoint = env.s3.endpoint.trim().replace(/\/+$/, "");
    const bucket = env.s3.bucketName.trim();
    if (endpoint && bucket) {
      const endpointBase = `${endpoint}/${bucket}`;
      if (!bases.includes(endpointBase)) bases.push(endpointBase);
    }
    return bases;
  }

  public keyFromCDNUrl(url: string): string | null {
    const cleanUrl = url.split(/[?#]/)[0]?.trim() ?? "";
    if (!cleanUrl) return null;
    for (const base of this.getKnownBaseUrls()) {
      const prefix = `${base}/`;
      if (cleanUrl.startsWith(prefix) && cleanUrl.length > prefix.length) {
        const rawKey = cleanUrl.slice(prefix.length);
        try {
          return decodeURIComponent(rawKey);
        } catch {
          return rawKey;
        }
      }
    }
    return null;
  }

  private sanitizeMetadataValue(value: string): string {
    return value
      .replace(/[^\x20-\x7E]/g, "")
      .replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")
      .substring(0, S3_CONSTANTS.METADATA_VALUE_MAX_LENGTH);
  }

  public async isBucketPublic(bucketName: string): Promise<boolean> {
    try {
      const response = await this.s3Client.send(new GetBucketPolicyCommand({ Bucket: bucketName }));
      if (!response.Policy) return false;

      const policy = JSON.parse(response.Policy) as { Statement?: Array<Record<string, unknown>> };
      const statements = Array.isArray(policy.Statement) ? policy.Statement : [];

      return statements.some((stmt) => {
        if (stmt.Effect !== "Allow") return false;
        const principal = stmt.Principal as string | { AWS?: string | string[] } | undefined;
        const isWildcardPrincipal =
          principal === "*" ||
          (typeof principal === "object" &&
            principal !== null &&
            (principal.AWS === "*" || (Array.isArray(principal.AWS) && principal.AWS.includes("*"))));
        if (!isWildcardPrincipal) return false;

        const actions = Array.isArray(stmt.Action) ? stmt.Action : [stmt.Action];
        if (!actions.includes("s3:GetObject") && !actions.includes("*")) return false;

        const resources = Array.isArray(stmt.Resource) ? stmt.Resource : [stmt.Resource];
        return resources.some((r) => r === `arn:aws:s3:::${bucketName}/*` || r === "*");
      });
    } catch (error: unknown) {
      const errObj = error as { name?: string; Code?: string };
      const code = errObj?.name || errObj?.Code;
      if (code === "NoSuchBucketPolicy") return false;
      throw error;
    }
  }

  public async ensureBucketPublic(bucketName: string): Promise<void> {
    const isPublic = await this.isBucketPublic(bucketName);
    if (isPublic) {
      logger.info("s3", `Bucket "${bucketName}" is already PUBLIC.`);
      return;
    }
    await this.makeBucketPublic(bucketName);
  }

  public async makeBucketPublic(bucketName: string): Promise<void> {
    try {
      const policy = {
        Version: "2012-10-17",
        Statement: [
          {
            Effect: "Allow",
            Principal: "*",
            Action: ["s3:GetObject"],
            Resource: [`arn:aws:s3:::${bucketName}/*`],
          },
        ],
      };

      await this.s3Client.send(
        new PutBucketPolicyCommand({
          Bucket: bucketName,
          Policy: JSON.stringify(policy),
        })
      );

      logger.info("s3", `Bucket "${bucketName}" is now PUBLIC.`);
    } catch (error: unknown) {
      logger.error("s3", "Failed to make bucket public", error);
      throw error;
    }
  }

  private calculateChunkChecksum(chunkBuffer: Buffer<ArrayBufferLike>): string {
    return crypto.createHash("sha256").update(chunkBuffer).digest("hex");
  }

  public async uploadFile(file: IFile): Promise<string> {
    const sanitizedOriginalName = this.sanitizeMetadataValue(file.originalName);
    const key = `${FolderNameEnum.FILES}/${file.filename}`;
    const contentDisposition = getContentDispositionForMime(file.mimetype, file.originalName);

    const params: PutObjectCommandInput = {
      Bucket: env.s3.bucketName,
      Key: key,
      Body: file.buffer,
      ContentType: file.mimetype,
      ...(contentDisposition && { ContentDisposition: contentDisposition }),
      Metadata: {
        originalName: sanitizedOriginalName,
        uploadedAt: new Date().toISOString(),
        size: file.size.toString(),
      },
      CacheControl: `public, max-age=${env.s3.defaultTtl}`,
    };

    await this.s3Client.send(new PutObjectCommand(params));
    return key;
  }

  public async uploadBuffer(key: string, buffer: Buffer, fileName: string, mimeType: string, folder: FolderNameEnum = FolderNameEnum.FILES): Promise<string> {
    const objectPath = `${folder}/${key}`;
    const sanitizedOriginalName = this.sanitizeMetadataValue(fileName);
    const contentDisposition = getContentDispositionForMime(mimeType, fileName);

    await this.s3Client.send(
      new PutObjectCommand({
        Bucket: env.s3.bucketName,
        Key: objectPath,
        Body: buffer,
        ContentType: mimeType,
        ...(contentDisposition && { ContentDisposition: contentDisposition }),
        Metadata: {
          originalName: sanitizedOriginalName,
          uploadedAt: new Date().toISOString(),
          size: buffer.length.toString(),
        },
        CacheControl: S3_CONSTANTS.PUBLIC_CACHE_CONTROL,
      })
    );
    return this.buildCDNUrl(objectPath);
  }

  public async uploadStream(key: string, stream: Readable | ReadableStream, fileName: string, mimeType: string, size: number, folder: FolderNameEnum = FolderNameEnum.FILES): Promise<string> {
    const objectPath = `${folder}/${key}`;
    const sanitizedOriginalName = this.sanitizeMetadataValue(fileName);
    const contentDisposition = getContentDispositionForMime(mimeType, fileName);

    await this.s3Client.send(
      new PutObjectCommand({
        Bucket: env.s3.bucketName,
        Key: objectPath,
        Body: stream,
        ContentType: mimeType,
        ContentLength: size,
        ...(contentDisposition && { ContentDisposition: contentDisposition }),
        Metadata: {
          originalName: sanitizedOriginalName,
          uploadedAt: new Date().toISOString(),
          size: size.toString(),
        },
        CacheControl: S3_CONSTANTS.PUBLIC_CACHE_CONTROL,
      })
    );
    return this.buildCDNUrl(objectPath);
  }

  public async getFileUrl(key: string, expiresIn: number = S3_CONSTANTS.SIGNED_URL_TTL_SECONDS): Promise<string> {
    const command = new GetObjectCommand({ Bucket: env.s3.bucketName, Key: key });
    return getSignedUrl(this.s3Client, command, { expiresIn });
  }

  public async getMetadata(key: string) {
    const response = await this.s3Client.send(new HeadObjectCommand({ Bucket: env.s3.bucketName, Key: key }));
    return {
      contentType: response.ContentType,
      contentLength: response.ContentLength,
      lastModified: response.LastModified,
      metadata: response.Metadata,
      etag: response.ETag,
    };
  }

  public async deleteFile(key: string): Promise<void> {
    await this.s3Client.send(new DeleteObjectCommand({ Bucket: env.s3.bucketName, Key: key }));
  }

  public async deleteFiles(keys: string[]): Promise<void> {
    if (keys.length === 0) return;
    await this.s3Client.send(
      new DeleteObjectsCommand({
        Bucket: env.s3.bucketName,
        Delete: {
          Objects: keys.map((Key) => ({ Key })),
          Quiet: true,
        },
      })
    );
  }

  public async listFiles(folder?: FolderNameEnum, maxKeys: number = S3_CONSTANTS.LIST_MAX_KEYS, continuationToken?: string) {
    const response = await this.s3Client.send(
      new ListObjectsV2Command({
        Bucket: env.s3.bucketName,
        Prefix: folder ? `${folder}/` : undefined,
        MaxKeys: maxKeys,
        ContinuationToken: continuationToken,
      })
    );

    return {
      files:
        response.Contents?.map((obj) => ({
          ...obj,
          key: obj.Key!,
          size: obj.Size!,
          lastModified: obj.LastModified!,
          etag: obj.ETag!,
          storageClass: obj.StorageClass,
          owner: obj.Owner ? { displayName: obj.Owner.DisplayName, id: obj.Owner.ID } : undefined,
          cdnUrl: this.buildCDNUrl(obj.Key!),
        })) ?? [],
      isTruncated: response.IsTruncated ?? false,
      nextContinuationToken: response.NextContinuationToken,
      keyCount: response.KeyCount,
      maxKeys: response.MaxKeys,
      prefix: response.Prefix,
      delimiter: response.Delimiter,
      encodingType: response.EncodingType,
      commonPrefixes: response.CommonPrefixes,
    };
  }

  public async getAllFiles(folder?: string, maxKeys: number = S3_CONSTANTS.LIST_DEFAULT_KEYS, continuationToken?: string) {
    const folderEnum = folder ? (folder as FolderNameEnum) : undefined;
    return this.listFiles(folderEnum, maxKeys, continuationToken);
  }

  public async initiateMultipartUpload(fileName: string, mimeType: string): Promise<{ uploadId: string | undefined; key: string }> {
    const safeName = slugify(fileName, {
      replacement: "_",
      remove: /[<>:"/\\|?*\x00-\x1F]/g,
      lower: false,
      strict: true,
    });
    const key = `${FolderNameEnum.VIDEOS}/${safeName}`;
    const { UploadId } = await this.s3Client.send(
      new CreateMultipartUploadCommand({
        Bucket: env.s3.bucketName,
        Key: key,
        ContentType: mimeType,
        Metadata: {
          originalName: safeName,
          uploadStarted: new Date().toISOString(),
        },
      })
    );

    return { uploadId: UploadId, key };
  }

  public async getUploadedParts(uploadId: string, key: string) {
    const response = await this.s3Client.send(new ListPartsCommand({ Bucket: env.s3.bucketName, Key: key, UploadId: uploadId }));

    return {
      parts:
        response.Parts?.map((part) => ({
          PartNumber: part.PartNumber!,
          ETag: part.ETag!,
          Size: part.Size!,
          LastModified: part.LastModified,
        })) ?? [],
      initiator: response.Initiator,
      owner: response.Owner,
      storageClass: response.StorageClass,
    };
  }

  public async uploadChunk(uploadId: string, key: string, chunkBuffer: Buffer<ArrayBufferLike>, metadata: ChunkMetadata) {
    const checksum = this.calculateChunkChecksum(chunkBuffer);
    const response = await this.s3Client.send(
      new UploadPartCommand({
        Bucket: env.s3.bucketName,
        Key: key,
        PartNumber: metadata.chunkNumber,
        UploadId: uploadId,
        Body: chunkBuffer,
      })
    );

    if (!response.ETag) throw new Error("Failed to upload chunk");

    return {
      ETag: response.ETag,
      PartNumber: metadata.chunkNumber,
      Checksum: checksum,
    };
  }

  public async completeMultipartUpload(uploadId: string, key: string, parts: { ETag: string; PartNumber: number }[]) {
    const response = await this.s3Client.send(
      new CompleteMultipartUploadCommand({
        Bucket: env.s3.bucketName,
        Key: key,
        UploadId: uploadId,
        MultipartUpload: {
          Parts: [...parts].sort((a, b) => a.PartNumber - b.PartNumber),
        },
      })
    );
    return response.Location;
  }

  public async abortMultipartUpload(uploadId: string, key: string): Promise<void> {
    await this.s3Client.send(new AbortMultipartUploadCommand({ Bucket: env.s3.bucketName, Key: key, UploadId: uploadId }));
  }
}

export default new S3Service();
