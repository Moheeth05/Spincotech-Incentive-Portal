import 'server-only';
import { NextResponse } from 'next/server';
import { AuthError } from './auth';

/** Turns thrown errors into JSON responses with a message a person can act on. */
export function errorResponse(err: unknown) {
  if (err instanceof AuthError) {
    return NextResponse.json({ message: err.message }, { status: err.status });
  }
  const e = err as { name?: string; message?: string; $metadata?: { httpStatusCode?: number } };
  const storageAuth = ['InvalidAccessKeyId', 'SignatureDoesNotMatch', 'AccessDenied', 'InvalidAccessKey', 'Unauthorized'];
  if (e?.name && storageAuth.includes(e.name)) {
    console.error('B2 credentials rejected:', e.name, e.message);
    return NextResponse.json(
      { message: 'File storage rejected the server’s credentials. Check B2_KEY_ID / B2_APPLICATION_KEY in .env.local.' },
      { status: 502 }
    );
  }
  if (e?.name === 'NoSuchBucket') {
    return NextResponse.json({ message: 'The B2 bucket in B2_BUCKET_NAME was not found.' }, { status: 502 });
  }
  if (e?.message?.endsWith('is not set')) {
    return NextResponse.json({ message: `Server is missing configuration: ${e.message}.` }, { status: 500 });
  }
  console.error(err);
  return NextResponse.json({ message: 'Something went wrong on the server. Please try again.' }, { status: 500 });
}
