import { applyPayHeroGiftResult, getGiftByReference } from '@/lib/gifts';
import { verifyPayHeroTransaction, payheroConfigured } from '@/lib/payhero';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const url = new URL(req.url);
  const ref = (url.searchParams.get('reference') || '').trim();
  if (!ref || (!ref.startsWith('GF-') && !ref.startsWith('GIFT-'))) {
    return Response.json({ error: 'Invalid reference' }, { status: 400 });
  }

  let gift = await getGiftByReference(ref);
  if (!gift) {
    return Response.json({ error: 'Gift not found' }, { status: 404 });
  }

  if (gift.status === 'pending' && payheroConfigured()) {
    const ph = await verifyPayHeroTransaction(ref).catch(() => null);
    if (ph && ph.success) {
      await applyPayHeroGiftResult(ref, {
        success: true,
        receipt: ph.receipt || ref,
      });
      gift = (await getGiftByReference(ref)) ?? gift;
    }
  }

  return Response.json({
    status: gift.status,
    amount: gift.amount,
    giverName: gift.giver_name || 'Generous Friend',
    receipt: gift.mpesa_receipt || gift.checkout_request_id,
  });
}
