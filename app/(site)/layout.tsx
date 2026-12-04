import type { Metadata } from 'next';
import SiteShell from '@/components/site/SiteShell';
import PrivateAccess from '@/components/PrivateAccess';
import { getSiteAccess, isPrivateMode } from '@/lib/guest-session';

export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  // In private mode nothing about the event may appear in <head> (search/link previews).
  if (isPrivateMode()) {
    return { title: 'Private invitation', robots: { index: false, follow: false, nocache: true } };
  }
  const title = 'Abigael & Brenton — Wedding Invitation';
  const description = 'Join us as Abigael & Brenton get married on 15 January 2027 at Sultan Palace, Kikambala, Mtwapa.';
  const image = { url: '/photos/proposal/story-2.jpg', width: 1000, height: 1500, alt: 'Abigael & Brenton' };
  return {
    title,
    description,
    openGraph: { type: 'website', siteName: 'Abigael & Brenton', title, description, images: [image] },
    twitter: { card: 'summary_large_image', title, description, images: [image.url] },
  };
}

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const access = await getSiteAccess();
  // Private mode + no valid invitation: render only the neutral screen (no menu, no event details).
  // Each page ALSO checks access, because pages can be requested without this layout.
  if (!access.allowed) return <PrivateAccess reason={access.reason} />;
  return <SiteShell guestName={access.guest?.name}>{children}</SiteShell>;
}
