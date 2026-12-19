import { randomBytes } from 'node:crypto';
import { requireAdminApi } from '@/lib/admin-auth';
import { parseSubmission } from '@/lib/rsvp/validation';
import { createRsvp, linkGuestInvite, RsvpError } from '@/lib/rsvp/store';

export const dynamic = 'force-dynamic';

/**
 * Admin: create a confirmed invitation for someone who has not used the RSVP form (a guest you add yourself).
 * It goes through the same validation and database function as a normal RSVP, so it gets a reference and QR code.
 */
export async function POST(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b) return Response.json({ error: 'Invalid request.' }, { status: 400 });

  const parsed = parseSubmission({ ...b, attending: true, stay: null, idempotencyKey: `admin-${randomBytes(12).toString('hex')}` });
  if (!parsed.ok) return Response.json({ error: parsed.error, field: parsed.field }, { status: 400 });

  try {
    const created = await createRsvp(parsed.value, { guestId: null });
    // Generated from a companion listed on someone else's RSVP: remember that they now have their own invitation.
    if (typeof b.fromGuestRowId === 'string') await linkGuestInvite(b.fromGuestRowId, created.id).catch(() => {});
    return Response.json({ ok: true, id: created.id, reference: created.reference });
  } catch (e) {
    if (e instanceof RsvpError) {
      if (e.code === 'closed') return Response.json({ error: 'RSVPs are closed. Reopen RSVPs (above) first, then generate the invitation.' }, { status: 403 });
      if (e.code === 'duplicate_email') return Response.json({ error: 'That email address already has an invitation. Find it in the list below.' }, { status: 409 });
    }
    return Response.json({ error: 'Could not create the invitation. Please try again.' }, { status: 503 });
  }
}
