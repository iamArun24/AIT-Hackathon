import { identity } from '@/lib/auth';
import { fail, ok, sameOrigin } from '@/lib/api';
import { uuid } from '@/lib/validations';
import {
  ATTACHMENT_BUCKET,
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_TYPES,
  checkAttachment,
  type AttachmentType,
} from '@/lib/attachments';
export const dynamic = 'force-dynamic';
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    sameOrigin(request, ATTACHMENT_MAX_BYTES + 64 * 1024);
    const id = uuid.parse((await params).id);
    const { db } = await identity('STUDENT');
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) throw new Error('INVALID_INPUT: Choose a document to upload.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const problem = checkAttachment(file.type, bytes);
    if (problem) throw new Error(`INVALID_INPUT: ${problem}`);
    const type = file.type as AttachmentType;
    const path = `${id}/${crypto.randomUUID()}.${ATTACHMENT_TYPES[type].ext}`;
    // Storage RLS permits the upload only into a pending request owned by this student.
    const upload = await db.storage
      .from(ATTACHMENT_BUCKET)
      .upload(path, bytes, { contentType: type, upsert: false });
    if (upload.error)
      throw new Error('UPLOAD_FAILED: The document could not be stored. Check storage setup.');
    const { data, error } = await db.rpc('register_attachment', {
      request: id,
      object_path: path,
      file_name: file.name || `document.${ATTACHMENT_TYPES[type].ext}`,
      content_type: type,
      size_bytes: bytes.length,
    });
    if (error) {
      await db.storage.from(ATTACHMENT_BUCKET).remove([path]);
      throw new Error(error.message);
    }
    return ok({ id: data });
  } catch (error) {
    return fail(error);
  }
}
