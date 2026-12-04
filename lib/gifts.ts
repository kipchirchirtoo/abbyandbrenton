import 'server-only';
import { randomBytes } from 'node:crypto';
import { getAdminClient } from '@/lib/supabase/admin';
import { initiatePayHeroStk, normalizeKenyanPhone, payheroConfigured } from '@/lib/payhero';

export type WeddingGiftRow = {
  id: string;
  checkout_request_id: string;
  merchant_request_id: string | null;
  amount: number;
  phone_masked: string;
  giver_name: string | null;
  guest_id: string | null;
  status: 'pending' | 'success' | 'failed' | 'cancelled';
  mpesa_receipt: string | null;
  result_desc: string | null;
  created_at: string;
  updated_at: string;
};

/** Generates a human-friendly unique gift reference used as PayHero external_reference. */
export const newGiftReference = () => `GF-${randomBytes(6).toString('hex').toUpperCase()}`;

/** Masks a phone number (e.g. 254712345678 -> 2547****5678) */
export function maskPhone(phone: string): string {
  const clean = phone.replace(/\D/g, '');
  if (clean.length < 7) return 'M-Pesa';
  const head = clean.slice(0, 4);
  const tail = clean.slice(-4);
  return `${head}****${tail}`;
}

/** Fetches a gift row by reference. */
export async function getGiftByReference(reference: string): Promise<WeddingGiftRow | null> {
  const db = getAdminClient();
  const { data } = await db
    .from('wedding_gifts')
    .select('*')
    .eq('checkout_request_id', reference)
    .maybeSingle<WeddingGiftRow>();
  return data;
}

/** Marks a PayHero gift confirmed in the database. Idempotent. */
export async function applyPayHeroGiftResult(
  reference: string,
  result: { success: boolean; receipt?: string; note?: string },
): Promise<'success' | 'failed' | 'ignored'> {
  const db = getAdminClient();
  const gift = await getGiftByReference(reference);
  if (!gift) return 'ignored';
  if (gift.status === 'success') return 'success';

  const now = new Date().toISOString();
  if (!result.success) {
    if (gift.status === 'pending') {
      await db
        .from('wedding_gifts')
        .update({
          status: 'failed',
          result_desc: result.note || gift.result_desc,
          updated_at: now,
        })
        .eq('checkout_request_id', reference)
        .eq('status', 'pending');
    }
    return 'failed';
  }

  await db
    .from('wedding_gifts')
    .update({
      status: 'success',
      mpesa_receipt: result.receipt || reference,
      updated_at: now,
    })
    .eq('checkout_request_id', reference)
    .neq('status', 'success');

  return 'success';
}

/**
 * Initiates an internal M-Pesa STK push via PayHero directly without external redirect.
 */
export async function chargePayHeroMpesaGift(opts: {
  amount: number;
  phone: string;
  name?: string;
  notes?: string;
  guestId?: string | null;
  req?: Request;
}): Promise<{
  ok: boolean;
  reference: string;
  status: 'success' | 'pending' | 'failed';
  message: string;
}> {
  if (!payheroConfigured()) {
    throw new Error('M-Pesa STK prompt is currently unavailable. Please use the Paybill details.');
  }

  const amount = Math.round(Number(opts.amount));
  if (!Number.isFinite(amount) || amount < 10) {
    throw new Error('Please enter a valid gift amount (minimum KES 10).');
  }

  const normalizedPhone = normalizeKenyanPhone(opts.phone);
  if (normalizedPhone.replace(/\D/g, '').length < 9) {
    throw new Error('Please enter a valid Safaricom phone number (e.g. 0712 345 678).');
  }

  const reference = newGiftReference();
  const db = getAdminClient();
  const giverName = (opts.name || '').trim().slice(0, 80) || null;
  const resultDesc = (opts.notes || '').trim().slice(0, 300) || 'Wedding gift via PayHero M-Pesa';

  const { error: insertError } = await db.from('wedding_gifts').insert({
    checkout_request_id: reference,
    merchant_request_id: 'payhero',
    amount,
    phone_masked: maskPhone(normalizedPhone),
    giver_name: giverName,
    guest_id: opts.guestId || null,
    status: 'pending',
    result_desc: resultDesc,
  });

  if (insertError) {
    throw new Error('We could not save your gift request. Please try again.');
  }

  const payheroRes = await initiatePayHeroStk({
    amount,
    phone: normalizedPhone,
    reference,
    customerName: giverName || 'Wedding Guest',
    req: opts.req,
  });

  if (payheroRes.success) {
    return {
      ok: true,
      reference,
      status: 'pending',
      message: 'M-Pesa STK prompt sent to your phone. Please enter your PIN to complete.',
    };
  }

  const failMsg = payheroRes.message || 'Could not send M-Pesa prompt. Please try again or use the Paybill details.';
  await db
    .from('wedding_gifts')
    .update({ status: 'failed', result_desc: failMsg, updated_at: new Date().toISOString() })
    .eq('checkout_request_id', reference);

  return {
    ok: false,
    reference,
    status: 'failed',
    message: failMsg,
  };
}
