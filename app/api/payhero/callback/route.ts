import { getAdminClient } from '@/lib/supabase/admin';
import { applyPayHeroBookingResult } from '@/lib/bookings';

export const dynamic = 'force-dynamic';

/**
 * PayHero webhook callback for BOTH room bookings and wedding gifts. The reference is looked up in
 * wedding_bookings first, then in wedding_gifts; nothing is routed by prefix.
 * PayHero posts transaction outcomes here once a guest enters or cancels their M-Pesa PIN.
 */
export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const payload = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const response = (payload.response && typeof payload.response === 'object'
    ? payload.response
    : payload) as Record<string, unknown>;

  const externalRef = String(response.ExternalReference || payload.external_reference || '').trim();
  const receipt = String(response.MpesaReceiptNumber || payload.mpesa_receipt || '').trim();
  const statusStr = String(response.Status || payload.status || '').toLowerCase();
  const resultCode = Number(response.ResultCode ?? payload.result_code);
  const amount = Number(response.Amount ?? payload.amount ?? 0);
  const resultDesc = String(response.ResultDesc || payload.result_desc || 'PayHero M-Pesa transaction');

  if (!externalRef) {
    return Response.json({ ok: true, message: 'No reference' });
  }

  const isSuccess = statusStr === 'success' || resultCode === 0;

  const db = getAdminClient();
  // Room booking callback: the reference is a booking reference.
  const { data: isBooking } = await db.from('wedding_bookings').select('id').eq('reference', externalRef).maybeSingle();
  if (isBooking) {
    await applyPayHeroBookingResult(externalRef, {
      success: isSuccess,
      amount: Number.isFinite(amount) ? amount : 0,
      receipt: receipt || externalRef,
      note: resultDesc,
    });
    return Response.json({ status: 'success', received: true });
  }

  // Otherwise a wedding gift.
  if (isSuccess) {
    await db
      .from('wedding_gifts')
      .update({
        status: 'success',
        mpesa_receipt: receipt || externalRef,
        result_desc: resultDesc,
        updated_at: new Date().toISOString(),
      })
      .eq('checkout_request_id', externalRef)
      .neq('status', 'success');
  } else {
    await db
      .from('wedding_gifts')
      .update({
        status: 'failed',
        result_desc: resultDesc,
        updated_at: new Date().toISOString(),
      })
      .eq('checkout_request_id', externalRef)
      .eq('status', 'pending');
  }

  return Response.json({ status: 'success', received: true });
}
