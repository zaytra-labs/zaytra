export const ALLOWED_IMAGE_UPLOAD_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
]);

export const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  ...ALLOWED_IMAGE_UPLOAD_MIME_TYPES,
  "video/mp4",
  "video/webm",
  "model/gltf-binary",
  "model/gltf+json",
  "model/vnd.usdz+zip",
  "application/pdf",
]);
