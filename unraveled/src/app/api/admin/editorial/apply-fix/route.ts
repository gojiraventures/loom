import { requireAdmin } from '@/lib/auth';
import { applyFix } from '../apply';

export const maxDuration = 90;

export async function POST(req: Request) {
  const { error } = await requireAdmin();
  if (error) return error;
  return applyFix(await req.json());
}
