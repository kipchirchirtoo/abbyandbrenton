import 'server-only';

/**
 * PayHero Kenya helper for direct M-Pesa STK Push payments (Gifts & Room Bookings).
 * Directly routes funds to Paybill 862862 (LIPWA SOLUTIONS — BRENTON KIPRUTO).
 */

const PAYHERO_API = 'https://backend.payhero.co.ke/api/v2';

// PayHero credentials come ONLY from the environment (PAYHERO_BASIC_AUTH and PAYHERO_CHANNEL_ID, in Production and
// Preview on Vercel). There is deliberately no fallback in code: when they are missing, payments are reported as
// unavailable rather than silently using some other login.
export function getPayHeroAuth(): string {
  const custom = (process.env.PAYHERO_BASIC_AUTH || '').trim();
  if (!custom) return '';
  return custom.startsWith('Basic ') ? custom : `Basic ${custom}`;
}

export function getPayHeroChannelId(): number {
  const n = Number(process.env.PAYHERO_CHANNEL_ID);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

export function payheroConfigured(): boolean {
  return Boolean(getPayHeroAuth() && getPayHeroChannelId());
}

/** Dynamically detects the site origin so callbacks work on Vercel and localhost. */
export function getSiteUrl(req?: Request): string {
  if (process.env.NEXT_PUBLIC_SITE_URL) {
    return process.env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, '');
  }
  if (req) {
    const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
    const proto = req.headers.get('x-forwarded-proto') || (host?.includes('localhost') ? 'http' : 'https');
    if (host) return `${proto}://${host}`;
  }
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return 'https://abigaelandbrenton.vercel.app';
}

/** Normalizes a Kenyan mobile number into 07XXXXXXXX / 01XXXXXXXX / 254XXXXXXXXX format for PayHero. */
export function normalizeKenyanPhone(phone: string): string {
  const raw = phone.replace(/[\s\-()]/g, '');
  if (/^\+254[17]\d{8}$/.test(raw)) return '254' + raw.slice(4);
  if (/^254[17]\d{8}$/.test(raw)) return raw;
  if (/^0[17]\d{8}$/.test(raw)) return raw;
  if (/^[17]\d{8}$/.test(raw)) return '0' + raw;
  return raw.replace(/^\+/, '');
}

export type PayHeroInitiateResult = {
  success: boolean;
  status: 'pending' | 'failed';
  reference: string;
  checkoutRequestId?: string;
  message: string;
};

/**
 * Initiates an M-Pesa STK push via PayHero Kenya.
 */
export async function initiatePayHeroStk({
  amount,
  phone,
  reference,
  customerName,
  callbackUrl,
  req,
}: {
  amount: number;
  phone: string;
  reference: string;
  customerName?: string;
  callbackUrl?: string;
  req?: Request;
}): Promise<PayHeroInitiateResult> {
  if (!payheroConfigured()) return { success: false, status: 'failed', reference, message: 'Payments are unavailable right now.' };
  const auth = getPayHeroAuth();
  const channelId = getPayHeroChannelId();
  const cleanPhone = normalizeKenyanPhone(phone);

  const payload = {
    amount: Math.round(amount),
    phone_number: cleanPhone,
    channel_id: channelId,
    provider: 'm-pesa',
    external_reference: reference,
    customer_name: (customerName || 'Wedding Guest').slice(0, 50),
    callback_url: callbackUrl || `${getSiteUrl(req)}/api/payhero/callback`,
  };

  const res = await fetch(`${PAYHERO_API}/payments`, {
    method: 'POST',
    headers: {
      Authorization: auth,
      'Content-Type': 'application/json',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
    },
    cache: 'no-store',
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => ({}));

  if (
    res.ok &&
    (data.status === 'Success' ||
      data.status === 'QUEUED' ||
      data.success === true ||
      data.status_code === 200 ||
      data.status_code === 201)
  ) {
    return {
      success: true,
      status: 'pending',
      reference,
      checkoutRequestId: typeof data.CheckoutRequestID === 'string' ? data.CheckoutRequestID : undefined,
      message: data.message || 'M-Pesa STK prompt sent to your phone. Please enter your PIN.',
    };
  }

  const errMsg =
    data.error_message ||
    data.message ||
    (data.error_code === 'permission_denied' && String(data.error_message || '').includes('inactive')
      ? 'Payment channel is currently inactive on PayHero. Please activate it in your dashboard.'
      : 'Could not send M-Pesa prompt. Please check your phone number and try again.');

  return {
    success: false,
    status: 'failed',
    reference,
    message: errMsg,
  };
}

/**
 * Checks PayHero recent inbound transactions for real-time status polling.
 * Explicitly matches `transaction_type === 'inbound_payment'` so we never confuse
 * the `service_charge` ledger row with the guest's actual M-Pesa payment.
 */
export async function verifyPayHeroTransaction(reference: string): Promise<{
  success: boolean;
  status: string;
  receipt?: string;
  amount?: number;
} | null> {
  if (!payheroConfigured()) return null;
  const auth = getPayHeroAuth();
  try {
    const res = await fetch(`${PAYHERO_API}/transactions?per=25`, {
      headers: {
        Authorization: auth,
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (!data?.transactions || !Array.isArray(data.transactions)) return null;

    // Prefer the inbound_payment record (ignoring service_charge fee rows)
    const tx = data.transactions.find(
      (t: Record<string, unknown>) =>
        t.transaction_type === 'inbound_payment' &&
        (t.external_reference === reference || t.transaction_reference === reference),
    );
    if (!tx) return null;

    return {
      success: true,
      status: 'success',
      receipt: String(tx.provider_reference || tx.transaction_reference || reference),
      amount: Number(tx.amount || 0),
    };
  } catch {
    return null;
  }
}
