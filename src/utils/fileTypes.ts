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

const getBaseNameLower = (filename?: string): string =>
  path.basename(filename || "").trim().toLowerCase();

const isGenericMime = (mime: string): boolean =>
  !mime || mime === "application/octet-stream";

const toResolved = (rule: FileTypeRule, mime?: string): ResolvedFileType => ({
  category: rule.category,
  mime: mime || rule.mime,
  defaultExtension: rule.defaultExtension,
  folder: rule.folder,
  disposition: rule.disposition,
});

/**
 * Resolves a file's category, normalized MIME type, storage folder, and Content-Disposition
 * from the declarative `FILE_TYPE_REGISTRY`. Supports known basenames (e.g. `README`),
 * exact MIME + alternate MIME matches, extension fallback for generic/missing MIME types,
 * and MIME prefix matching (e.g. `image/*`, `audio/*`, `video/*`).
 */
export const resolveFileType = (input: { mimetype?: string; filename?: string }): ResolvedFileType | null => {
  const mime = input.mimetype?.trim().toLowerCase() ?? "";
  const ext = getFileExtension(input.filename);
  const baseName = getBaseNameLower(input.filename);

  const byExtension = ext
    ? FILE_TYPE_REGISTRY.find((rule) => rule.extensions.includes(ext))
    : undefined;
  if (
    byExtension &&
    (isGenericMime(mime) ||
      mime === byExtension.mime ||
      byExtension.alternateMimes?.includes(mime) ||
      mime.startsWith(`${byExtension.category}/`))
  ) {
    // Prefer canonical MIME for extension-matched files like `.md` arriving as `text/plain` or `text/x-markdown`.
    return toResolved(byExtension, isGenericMime(mime) || byExtension.alternateMimes?.includes(mime) ? byExtension.mime : mime);
  }

  const byBasename = baseName
    ? FILE_TYPE_REGISTRY.find((rule) => rule.basenames?.includes(baseName))
    : undefined;
  if (
    byBasename &&
    (isGenericMime(mime) ||
      mime === byBasename.mime ||
      byBasename.alternateMimes?.includes(mime))
  ) {
    return toResolved(byBasename, byBasename.mime);
  }

  const exactMime = mime
    ? FILE_TYPE_REGISTRY.find((rule) => rule.mime === mime) ??
      FILE_TYPE_REGISTRY.find((rule) => rule.alternateMimes?.includes(mime))
    : undefined;
  if (exactMime) {
    return toResolved(exactMime, mime);
  }

  const byPrefix = mime
    ? FILE_TYPE_REGISTRY.find((rule) => rule.mimePrefixes?.some((prefix) => mime.startsWith(prefix)))
    : undefined;
  if (byPrefix) {
    return toResolved(byPrefix, mime);
  }

  return null;
};

export const getContentDispositionForMime = (mimeType: string, filename?: string): "inline" | "attachment" | undefined =>
  resolveFileType({ mimetype: mimeType, filename })?.disposition;
