/**
 * Refreshes one report's public page right after a hide, take-down or release, so the check that
 * follows reads the page readers now get (Mike, 27 Dec). Admin only (gated in proxy.ts).
 */
import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';

export async function POST(req: Request) {
  const { slug } = await req.json().catch(() => ({ slug: null })) as { slug?: unknown };
  if (typeof slug !== 'string' || !/^[a-z0-9-]{1,200}$/.test(slug)) return NextResponse.json({ error: 'bad slug' }, { status: 400 });
  revalidatePath(`/topics/${slug}`);
  return NextResponse.json({ ok: true });
}
