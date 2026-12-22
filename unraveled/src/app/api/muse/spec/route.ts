/**
 * GET /api/muse/spec — PUBLIC (no secret) connector spec, so Muse can auto-build
 * the connector by pointing at this URL.
 *   default        → Markdown
 *   ?format=openapi → OpenAPI 3 JSON
 * Describes the auth scheme but never the secret value.
 */
import { NextRequest, NextResponse } from 'next/server';
import { MUSE_SPEC_MARKDOWN, museOpenApi } from '@/lib/muse/spec';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const format = new URL(req.url).searchParams.get('format');
  if (format === 'openapi' || format === 'json') {
    return NextResponse.json(museOpenApi());
  }
  return new NextResponse(MUSE_SPEC_MARKDOWN, {
    status: 200,
    headers: { 'content-type': 'text/markdown; charset=utf-8' },
  });
}
