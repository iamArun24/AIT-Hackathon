import { NextResponse } from 'next/server';
import { identity } from '@/lib/auth';
import { fail } from '@/lib/api';
import { uuid } from '@/lib/validations';
import { ATTACHMENT_BUCKET } from '@/lib/attachments';
export const dynamic = 'force-dynamic';
/** RLS decides visibility; the object itself is reachable only through a 60-second signed URL. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const id = uuid.parse((await params).id);
    const { db } = await identity();
    const { data, error } = await db
      .from('request_attachments')
      .select('object_path,file_name')
      .eq('id', id)
      .single<{ object_path: string; file_name: string }>();
    if (error || !data) throw new Error('NOT_FOUND: Document is unavailable.');
    const signed = await db.storage
      .from(ATTACHMENT_BUCKET)
      .createSignedUrl(data.object_path, 60, { download: data.file_name });
    if (signed.error || !signed.data)
      throw new Error('NOT_FOUND: Document could not be opened. Check storage setup.');
    return NextResponse.redirect(signed.data.signedUrl, {
      status: 303,
      headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' },
    });
  } catch (error) {
    return fail(error);
  }
}
