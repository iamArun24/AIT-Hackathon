export const ATTACHMENT_BUCKET = 'request-attachments';
export const ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;
export const ATTACHMENT_TYPES = {
  'application/pdf': { ext: 'pdf', magic: [0x25, 0x50, 0x44, 0x46] },
  'image/png': { ext: 'png', magic: [0x89, 0x50, 0x4e, 0x47] },
  'image/jpeg': { ext: 'jpg', magic: [0xff, 0xd8, 0xff] },
} as const;
export type AttachmentType = keyof typeof ATTACHMENT_TYPES;
/** Declared type and size, then the file's own leading bytes. A renamed .exe is rejected. */
export function checkAttachment(type: string, bytes: Uint8Array) {
  if (!(type in ATTACHMENT_TYPES)) return 'Upload a PDF, PNG or JPEG document.';
  if (bytes.length === 0 || bytes.length > ATTACHMENT_MAX_BYTES)
    return 'Documents must be between 1 byte and 5 MB.';
  const { magic } = ATTACHMENT_TYPES[type as AttachmentType];
  if (!magic.every((b, i) => bytes[i] === b)) return 'The file content does not match its type.';
  return null;
}
