import { requireAdminApi } from '@/lib/admin-auth';
import { getAllResponses } from '@/lib/rsvp/store';
import { buildGuestReport } from '@/lib/rsvp/report-pdf';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Admin: the guest list and RSVP report as a branded PDF. */
export async function GET(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  const pdf = buildGuestReport(await getAllResponses());
  return new Response(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'attachment; filename="Abigael-Brenton-Guest-List.pdf"',
      'Cache-Control': 'no-store',
    },
  });
}
