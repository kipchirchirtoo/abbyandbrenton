import type { Metadata } from 'next';
import PageHero from '@/components/site/PageHero';
import GiftForm from '@/components/site/GiftForm';
import PrivateAccess from '@/components/PrivateAccess';
import { getSiteAccess } from '@/lib/guest-session';
import { payheroConfigured, verifyPayHeroTransaction } from '@/lib/payhero';
import { applyPayHeroGiftResult, getGiftByReference } from '@/lib/gifts';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Wedding Gift — Abigael & Brenton' };

export default async function Gift({
  searchParams,
}: {
  searchParams: Promise<{ reference?: string }>;
}) {
  const access = await getSiteAccess();
  if (!access.allowed) return <PrivateAccess reason={access.reason} />;

  const { reference } = await searchParams;
  let verifiedGift: { amount: number; giverName: string; receipt: string } | null = null;

  if (reference && (reference.startsWith('GF-') || reference.startsWith('GIFT-')) && payheroConfigured()) {
    const ph = await verifyPayHeroTransaction(reference).catch(() => null);
    if (ph && ph.success) {
      await applyPayHeroGiftResult(reference, {
        success: true,
        receipt: ph.receipt || reference,
      });
    }
    const g = await getGiftByReference(reference);
    if (g && g.status === 'success') {
      verifiedGift = {
        amount: g.amount,
        giverName: g.giver_name || 'Generous Friend',
        receipt: g.mpesa_receipt || reference,
      };
    }
  }

  return (
    <>
      <PageHero
        eyebrow="With gratitude"
        title="Send a gift"
        sub="Your presence is the greatest gift. If you wish to bless us further, you can do it here."
        image="/photos/g2.jpg"
        position="center 30%"
      />
      <section className="reveal section wide">
        <GiftForm
          payheroEnabled={payheroConfigured()}
          defaultName={access.guest?.name ?? ''}
          verifiedGift={verifiedGift}
        />
      </section>
    </>
  );
}
