import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, normalize, resolve, sep } from "node:path";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { FILE_RULES, type FilePurpose } from "@taskora/shared";
import type { Config } from "./config.js";
import { DomainError } from "./errors.js";

/**
 * Aucun fichier n'a d'adresse publique : justificatifs et pièces jointes sont
 * relus par l'API, après contrôle du droit d'accès.
 */
export interface Storage {
  put(key: string, body: Buffer, mime: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
}

/** Adresse du stockage objet : explicite (tout service compatible S3), sinon celle de R2. */
export function objectStorageEndpoint(config: Pick<Config, "S3_ENDPOINT" | "R2_ACCOUNT_ID">): string | undefined {
  if (config.S3_ENDPOINT) return config.S3_ENDPOINT;
  return config.R2_ACCOUNT_ID ? `https://${config.R2_ACCOUNT_ID}.r2.cloudflarestorage.com` : undefined;
}

export function createStorage(config: Config): Storage {
  const endpoint = objectStorageEndpoint(config);
  if (config.R2_BUCKET && endpoint && config.R2_ACCESS_KEY_ID && config.R2_SECRET_ACCESS_KEY) {
    const client = new S3Client({
      region: config.S3_REGION,
      endpoint,
      forcePathStyle: config.S3_FORCE_PATH_STYLE === "true",
      credentials: { accessKeyId: config.R2_ACCESS_KEY_ID, secretAccessKey: config.R2_SECRET_ACCESS_KEY },
    });
    const Bucket = config.R2_BUCKET;
    return {
      async put(key, body, mime) {
        await client.send(new PutObjectCommand({ Bucket, Key: key, Body: body, ContentType: mime }));
      },
      async get(key) {
        const answer = await client.send(new GetObjectCommand({ Bucket, Key: key }));
        return Buffer.from(await answer.Body!.transformToByteArray());
      },
      async delete(key) {
        await client.send(new DeleteObjectCommand({ Bucket, Key: key }));
      },
    };
  }
  const root = resolve(config.LOCAL_STORAGE_DIR);
  const locate = (key: string) => {
    const path = normalize(join(root, key));
    if (!path.startsWith(root + sep)) throw new DomainError("BAD_PATH", "Chemin refusé");
    return path;
  };
  return {
    async put(key, body) {
      const path = locate(key);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, body);
    },
    get: (key) => readFile(locate(key)),
    delete: (key) => rm(locate(key), { force: true }),
  };
}

const SIGNATURES: Array<{ mime: string; test: (data: Buffer) => boolean }> = [
  { mime: "image/png", test: (data) => data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: "image/jpeg", test: (data) => data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff },
  { mime: "image/webp", test: (data) => data.subarray(0, 4).toString("latin1") === "RIFF" && data.subarray(8, 12).toString("latin1") === "WEBP" },
  { mime: "application/pdf", test: (data) => data.subarray(0, 5).toString("latin1") === "%PDF-" },
];

/**
 * Le type annoncé par le navigateur est déclaratif : on lit l'en-tête du
 * fichier. Un SVG ou une page HTML renommés en image sont ainsi écartés.
 */
export function inspectFile(purpose: FilePurpose, data: Buffer): string {
  const rule = FILE_RULES[purpose];
  if (data.length === 0) throw new DomainError("FILE_EMPTY", "Fichier vide", 422);
  if (data.length > rule.maxBytes) throw new DomainError("FILE_TOO_LARGE", "Fichier trop volumineux", 413, { maxBytes: rule.maxBytes });
  const mime = SIGNATURES.find((signature) => signature.test(data))?.mime;
  if (!mime || !(rule.mimes as readonly string[]).includes(mime)) throw new DomainError("FILE_TYPE", "Format de fichier non accepté", 415);
  return mime;
}
