import { StreamableFile, UseInterceptors, applyDecorators } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiBody, ApiConsumes } from "@nestjs/swagger";
import type { Response } from "express";
import { memoryStorage } from "multer";
import { DomainError } from "@taskora/core";
import { FILE_RULES, type FilePurpose } from "@taskora/shared";

/** Fichier reçu en mémoire : le cœur vérifie son contenu réel avant de le stocker. */
export interface Upload {
  originalname: string;
  buffer: Buffer;
  size: number;
}

export function Uploaded(purpose: FilePurpose) {
  return applyDecorators(
    UseInterceptors(FileInterceptor("file", { storage: memoryStorage(), limits: { fileSize: FILE_RULES[purpose].maxBytes, files: 1, fields: 5 } })),
    ApiConsumes("multipart/form-data"),
    ApiBody({ schema: { type: "object", required: ["file"], properties: { file: { type: "string", format: "binary" } } } }),
  );
}

export function required(file: Upload | undefined): { name: string; data: Buffer } {
  if (!file) throw new DomainError("FILE_REQUIRED", "Joignez un fichier", 422, { field: "file" });
  return { name: file.originalname.slice(0, 200), data: file.buffer };
}

/**
 * Téléchargement : jamais mis en cache par un intermédiaire, et le navigateur
 * ne devine pas le type (un justificatif ne doit pas s'exécuter comme une page).
 */
export function download(response: Response, file: { name: string; mime: string; data: Buffer }, inline = false): StreamableFile {
  response.setHeader("Cache-Control", "private, no-store");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Content-Security-Policy", "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
  return new StreamableFile(file.data, {
    type: file.mime,
    length: file.data.length,
    disposition: `${inline ? "inline" : "attachment"}; filename="${file.name.replace(/[^\w.-]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(file.name)}`,
  });
}
