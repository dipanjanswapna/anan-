/**
 * Content-type helpers for the general media library.
 *
 * Product and store images stay image-only, but the admin media library
 * accepts any file type: images, video, audio, PDF, Office files, archives,
 * code, text and so on. These helpers turn a declared Content-Type into a safe
 * storage extension and flag types that must be downloaded, never opened
 * inline in the site origin.
 */

export const IMAGE_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/gif": "gif",
  "image/bmp": "bmp",
  "image/svg+xml": "svg",
};

export const EXTENSION_CONTENT_TYPES: Record<string, string> = {
  ...Object.fromEntries(Object.entries(IMAGE_EXTENSIONS).map(([type, ext]) => [ext, type])),
  jpeg: "image/jpeg",
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  json: "application/json",
  xml: "application/xml",
  html: "text/html",
  htm: "text/html",
  css: "text/css",
  js: "text/javascript",
  zip: "application/zip",
  rar: "application/vnd.rar",
  "7z": "application/x-7z-compressed",
  gz: "application/gzip",
  tar: "application/x-tar",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  m4a: "audio/mp4",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  avi: "video/x-msvideo",
  mkv: "video/x-matroska",
  apk: "application/vnd.android.package-archive",
};

const CONTENT_TYPE_EXTENSIONS: Record<string, string> = {
  ...IMAGE_EXTENSIONS,
  "application/pdf": "pdf",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.ms-powerpoint": "ppt",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  "text/plain": "txt",
  "text/markdown": "md",
  "text/csv": "csv",
  "application/json": "json",
  "application/xml": "xml",
  "text/xml": "xml",
  "text/html": "html",
  "application/xhtml+xml": "html",
  "text/css": "css",
  "text/javascript": "js",
  "application/javascript": "js",
  "application/zip": "zip",
  "application/x-zip-compressed": "zip",
  "application/vnd.rar": "rar",
  "application/x-rar-compressed": "rar",
  "application/x-7z-compressed": "7z",
  "application/gzip": "gz",
  "application/x-tar": "tar",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "video/x-msvideo": "avi",
  "video/x-matroska": "mkv",
  "application/vnd.android.package-archive": "apk",
};

/** Lower-case MIME type without parameters, or application/octet-stream. */
export function normalizeContentType(raw: string | null | undefined): string {
  const value = (raw ?? "").split(";")[0].trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/.test(value)) {
    return "application/octet-stream";
  }
  return value;
}

/** Safe lower-case file extension (no dot) from a file name, or null. */
export function safeFileExtension(fileName: string | null | undefined): string | null {
  const base = (fileName ?? "").split(/[\\/]/).pop() ?? "";
  const match = /\.([a-zA-Z0-9]{1,10})$/.exec(base);
  return match ? match[1].toLowerCase() : null;
}

/** Pick the stored extension from the content type first, then the file name. */
export function extensionForUpload(contentType: string, fileName?: string | null): string {
  return CONTENT_TYPE_EXTENSIONS[contentType] ?? safeFileExtension(fileName) ?? "bin";
}

export function contentTypeForExtension(extension: string): string {
  return EXTENSION_CONTENT_TYPES[extension.toLowerCase()] ?? "application/octet-stream";
}

const ACTIVE_TYPES = new Set([
  "text/html",
  "application/xhtml+xml",
  "image/svg+xml",
  "text/xml",
  "application/xml",
  "text/javascript",
  "application/javascript",
  "application/ecmascript",
  "text/css",
]);

/**
 * Types that can run script when a browser opens them inline. They may be
 * stored and downloaded, but the media route serves them as an attachment in
 * a sandbox so a file upload cannot run code on the ANAN origin.
 */
export function isActiveContentType(contentType: string): boolean {
  const type = normalizeContentType(contentType);
  return ACTIVE_TYPES.has(type) || type.endsWith("+xml");
}
