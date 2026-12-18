import { requireAdminApi } from '@/lib/admin-auth';
import { getAdminClient } from '@/lib/supabase/admin';
import { getAllResponses } from '@/lib/rsvp/store';
import { buildBookingsReport } from '@/lib/bookings-report-pdf';
import type { BookingRow } from '@/lib/bookings';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const LABEL: Record<string, string> = { paid: 'Confirmed bookings', pending: 'Awaiting payment', review: 'Under review', failed: 'Payment failed', cancelled: 'Cancelled' };

/** Admin: room bookings and payments as a branded PDF. ?status=paid|pending|review|failed|cancelled filters it (omit for all). */
export async function GET(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  const status = new URL(req.url).searchParams.get('status') || '';
  let q = getAdminClient().from('wedding_bookings').select('*').order('created_at', { ascending: false });
  if (LABEL[status]) q = q.eq('status', status);
  const { data, error } = await q;
  if (error) return Response.json({ error: 'Export failed.' }, { status: 500 });
  const rsvps = Object.fromEntries((await getAllResponses().catch(() => [])).map((r) => [r.id, { reference: r.reference, name: r.fullName }]));
  const pdf = buildBookingsReport((data ?? []) as BookingRow[], { rsvps, filterLabel: LABEL[status] ?? 'All bookings' });
  return new Response(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'attachment; filename="Abigael-Brenton-Room-Bookings.pdf"',
      'Cache-Control': 'no-store',
    },
  });
}
