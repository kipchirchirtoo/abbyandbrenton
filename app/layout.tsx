import type { Metadata, Viewport } from 'next';
import './globals.css';
import './site.css';
import './rsvp.css';

// Deliberately minimal: this applies to EVERY page, including the private-access screen.
// Event details (date, venue) are added only by the (site) layout when the site is public.
// metadataBase makes the link-preview image URL absolute (required by WhatsApp/Facebook/etc).
// A localhost value left in NEXT_PUBLIC_SITE_URL is ignored in production (same rule as the QR codes).
const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
const usable = configured && !(process.env.NODE_ENV === 'production' && /localhost|127\.0\.0\.1/.test(configured));
const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
const base = usable ? configured : vercelHost ? `https://${vercelHost}` : 'http://localhost:3000';

export const metadata: Metadata = {
  metadataBase: new URL(base),
  title: 'Abigael & Brenton',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,300;0,400;0,600;1,400&family=Great+Vibes&family=Jost:wght@300;400;500&family=Playfair+Display:wght@400;600;700&family=Pinyon+Script&family=Monsieur+La+Doulaise&family=Mrs+Saint+Delafield&family=DM+Mono:wght@400;500&display=swap"
          rel="stylesheet"
          crossOrigin="anonymous"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
