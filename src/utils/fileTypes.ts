import path from "path";
import { FILE_TYPE_REGISTRY, type FileCategory, type FileTypeRule } from "../constants/index.js";

export interface ResolvedFileType {
  category: FileCategory;
  mime: string;
  defaultExtension: string;
  folder: FileTypeRule["folder"];
  disposition: FileTypeRule["disposition"];
}

export const getFileExtension = (filename?: string): string =>
  path.extname(filename || "").toLowerCase();

const isGenericMime = (mime: string): boolean =>
  !mime || mime === "application/octet-stream";

/**
 * Resolves a file's category, normalized MIME type, storage folder, and Content-Disposition
 * from the declarative `FILE_TYPE_REGISTRY`. Supports exact MIME match, extension fallback
 * for generic/missing MIME types, and MIME prefix match (e.g. `image/*`, `audio/*`, `video/*`).
 */
export const resolveFileType = (input: { mimetype?: string; filename?: string }): ResolvedFileType | null => {
  const mime = input.mimetype?.trim().toLowerCase() ?? "";
  const ext = getFileExtension(input.filename);

  const exactMime = mime
    ? FILE_TYPE_REGISTRY.find((rule) => rule.mime === mime)
    : undefined;
  if (exactMime) {
    return { category: exactMime.category, mime, defaultExtension: exactMime.defaultExtension, folder: exactMime.folder, disposition: exactMime.disposition };
  }

  const byExtension = ext
    ? FILE_TYPE_REGISTRY.find((rule) => rule.extensions.includes(ext))
    : undefined;
  if (byExtension && (isGenericMime(mime) || mime.startsWith(`${byExtension.category}/`))) {
    return { category: byExtension.category, mime: isGenericMime(mime) ? byExtension.mime : mime, defaultExtension: byExtension.defaultExtension, folder: byExtension.folder, disposition: byExtension.disposition };
  }

  const byPrefix = mime
    ? FILE_TYPE_REGISTRY.find((rule) => rule.mimePrefixes?.some((prefix) => mime.startsWith(prefix)))
    : undefined;
  if (byPrefix) {
    return { category: byPrefix.category, mime, defaultExtension: byPrefix.defaultExtension, folder: byPrefix.folder, disposition: byPrefix.disposition };
  }

  return null;
};

export const getContentDispositionForMime = (mimeType: string, filename?: string): "inline" | "attachment" | undefined =>
  resolveFileType({ mimetype: mimeType, filename })?.disposition;
