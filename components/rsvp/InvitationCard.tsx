'use client';

import { useRef, useState } from 'react';
import { toPng } from 'html-to-image';
import type { CardData } from '@/lib/rsvp/types';
import { couple, dressCode, venue, weddingDay } from '@/lib/content';

type Props = {
  card: CardData;
  /** The guest's secret link to this card (shown with a copy button when present). */
  viewUrl?: string | null;
};

const PAGE_COUNT = 5;
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** January 2027 as rows of weeks (Monday first). 1 Jan 2027 is a Friday. */
function januaryCells(): (number | null)[] {
  const offset = (new Date(Date.UTC(2027, 0, 1)).getUTCDay() + 6) % 7;
  const cells: (number | null)[] = Array(offset).fill(null);
  for (let d = 1; d <= 31; d++) cells.push(d);
  while (cells.length % 7) cells.push(null);
  return cells;
}

/** Soft embossed flourish used on the cover (drawn once, mirrored four ways). */
function Flourish() {
  return (
    <g fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round">
      <path d="M0 0 C 28 6, 52 30, 48 62 C 45 86, 22 96, 18 78 C 15 64, 34 58, 38 70" />
      <path d="M0 24 C 20 26, 36 40, 36 58" />
      <path d="M48 62 C 66 58, 88 66, 96 88 C 102 106, 90 118, 78 110" />
      <path d="M18 78 C 4 90, 6 112, 24 120 C 42 128, 62 118, 66 140" />
      <path d="M96 88 C 112 80, 132 86, 138 104" />
      <circle cx="70" cy="30" r="2.4" />
      <circle cx="104" cy="62" r="2" />
      <circle cx="30" cy="120" r="2" />
      <path d="M52 8 C 62 0, 78 4, 80 16 C 82 28, 68 30, 66 22" />
      <path d="M8 52 C 0 62, 4 78, 16 80" />
    </g>
  );
}

function Seal() {
  return (
    <svg className="pk-seal" viewBox="0 0 100 100" aria-hidden="true">
      <path d="M50 4c9 0 12 8 20 9s14 7 13 16 6 14 5 22-9 13-9 22-8 13-16 14-12 9-21 9-13-8-21-9-14-5-16-14-8-14-9-22 5-13 5-22 5-15 13-16S41 4 50 4z" fill="#7a1f32" />
      <circle cx="50" cy="50" r="31" fill="none" stroke="#a63a4e" strokeWidth="1.6" />
      <text x="50" y="58" textAnchor="middle" fontFamily="Great Vibes, cursive" fontSize="26" fill="#e9c0c6">A&amp;B</text>
    </svg>
  );
}

function Envelope() {
  return (
    <svg className="pk-envelope" viewBox="0 0 300 200" aria-hidden="true">
      <defs>
        <linearGradient id="pkEnvBack" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#efe0c9" /><stop offset="1" stopColor="#e3cfb1" /></linearGradient>
        <linearGradient id="pkEnvFront" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f4e8d4" /><stop offset="1" stopColor="#e7d5b9" /></linearGradient>
      </defs>
      <rect x="6" y="6" width="288" height="188" rx="6" fill="url(#pkEnvBack)" />
      <path d="M6 12 L150 118 L294 12" fill="#e9d8bd" />
      <path d="M6 194 L150 98 L294 194 Z" fill="url(#pkEnvFront)" />
      <path d="M6 12 L6 194 L150 100 Z" fill="#f0e2cb" />
      <path d="M294 12 L294 194 L150 100 Z" fill="#ecdcc2" />
    </svg>
  );
}

/**
 * A personalised, downloadable five-page wedding invitation: cover, envelope with the guest's own name and party,
 * programme, gifts and dress code, and a closing page with the guest's unique QR code.
 */
export default function InvitationCard({ card, viewUrl }: Props) {
  const pagesRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState<'' | 'images' | 'pdf' | 'share'>('');
  const [note, setNote] = useState('');

  const cells = januaryCells();
  const party = card.total;
  const fileBase = `Abigael-Brenton-Invitation-${card.reference}`;

  /** Renders each page to a PNG data URL at a fixed 1200×1680 resolution. */
  async function renderPages(): Promise<string[]> {
    const root = pagesRef.current;
    if (!root) throw new Error('no pages');
    const nodes = Array.from(root.querySelectorAll<HTMLElement>('.pk-page'));
    root.classList.add('capturing');
    try {
      await document.fonts?.ready;
      await new Promise((r) => setTimeout(r, 120));
      const out: string[] = [];
      for (const node of nodes) {
        const opts = { pixelRatio: 1200 / node.offsetWidth, cacheBust: true, backgroundColor: '#5a1a2b' };
        try {
          out.push(await toPng(node, opts));
        } catch {
          out.push(await toPng(node, { ...opts, skipFonts: true })); // fall back if the web fonts cannot be embedded
        }
      }
      return out;
    } finally {
      root.classList.remove('capturing');
    }
  }

  function save(href: string, name: string) {
    const a = document.createElement('a');
    a.href = href;
    a.download = name;
    a.click();
  }

  async function downloadPdf() {
    setBusy('pdf');
    setNote('');
    try {
      const pages = await renderPages();
      const { jsPDF } = await import('jspdf');
      const pdf = new jsPDF({ unit: 'pt', format: [297.75, 419.25], orientation: 'portrait', compress: true });
      pages.forEach((p, i) => {
        if (i > 0) pdf.addPage([297.75, 419.25], 'portrait');
        pdf.addImage(p, 'PNG', 0, 0, 297.75, 419.25, undefined, 'FAST');
      });
      pdf.save(`${fileBase}.pdf`);
    } catch {
      setNote('Sorry, the PDF could not be created. Please try “Download pictures” instead.');
    } finally {
      setBusy('');
    }
  }

  async function downloadImages() {
    setBusy('images');
    setNote('');
    try {
      const pages = await renderPages();
      pages.forEach((p, i) => setTimeout(() => save(p, `${fileBase}-page-${i + 1}.png`), i * 350));
      setNote('Your five invitation pictures are downloading. On a phone, open them and choose “Add to Photos”.');
    } catch {
      setNote('Sorry, the pictures could not be created. Please take a screenshot of each page instead.');
    } finally {
      setBusy('');
    }
  }

  async function shareToPhone() {
    setBusy('share');
    setNote('');
    try {
      const pages = await renderPages();
      const files = await Promise.all(
        pages.map(async (p, i) => new File([await (await fetch(p)).blob()], `${fileBase}-page-${i + 1}.png`, { type: 'image/png' })),
      );
      if (navigator.canShare?.({ files })) {
        await navigator.share({ files, title: 'Our wedding invitation' });
      } else {
        pages.forEach((p, i) => setTimeout(() => save(p, `${fileBase}-page-${i + 1}.png`), i * 350));
        setNote('Saved to your downloads. On a phone, open them and choose “Add to Photos”.');
      }
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') setNote('Sorry, we could not share it. Please use “Download PDF”.');
    } finally {
      setBusy('');
    }
  }

  async function copyLink() {
    if (!viewUrl) return;
    try {
      await navigator.clipboard.writeText(viewUrl);
      setNote('Link copied. Keep it private: anyone with it can see your invitation.');
    } catch {
      setNote('Could not copy automatically. Please select and copy the link.');
    }
  }

  function scrollToPage(i: number) {
    const el = pagesRef.current?.querySelectorAll('.pk-page')[i] as HTMLElement | undefined;
    el?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }

  return (
    <div className="inv-wrap pk-wrap">
      <div className="pk-track" ref={pagesRef} aria-label="Your wedding invitation, five pages. Swipe to turn the page.">
        {/* 1 · Cover */}
        <section className="pk-page pk-cover" aria-label="Invitation cover">
          <svg className="pk-emboss" viewBox="0 0 400 560" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
            <g color="#7b2f41" opacity=".95">
              <g transform="translate(12 12)"><Flourish /></g>
              <g transform="translate(388 12) scale(-1 1)"><Flourish /></g>
              <g transform="translate(12 548) scale(1 -1)"><Flourish /></g>
              <g transform="translate(388 548) scale(-1 -1)"><Flourish /></g>
              <g transform="translate(200 12)" opacity=".7"><path d="M0 0 C-30 10,-34 40,-10 46 M0 0 C30 10,34 40,10 46" fill="none" stroke="currentColor" strokeWidth="1.1" /></g>
              <g transform="translate(200 548) scale(1 -1)" opacity=".7"><path d="M0 0 C-30 10,-34 40,-10 46 M0 0 C30 10,34 40,10 46" fill="none" stroke="currentColor" strokeWidth="1.1" /></g>
            </g>
          </svg>
          <div className="pk-cover-body">
            <p className="pk-monogram"><span>{couple.bride[0]}</span><i>&amp;</i><span>{couple.groom[0]}</span></p>
            <p className="pk-cover-names">{couple.bride} &amp; {couple.groom}</p>
            <p className="pk-cover-date">15.01.2027</p>
          </div>
        </section>

        {/* 2 · Envelope, guest name, save the date */}
        <section className="pk-page pk-envelope-page" aria-label="Your invitation">
          <div className="pk-env-wrap">
            <div className="pk-letter">
              <p className="pk-tiny">Dear</p>
              <p className="pk-guest">{card.fullName}</p>
              {card.companions.length > 0 && (
                <p className="pk-companions">
                  with {card.companions.map((c) => c.fullName).join(', ')}
                </p>
              )}
              <p className="pk-body">
                {party > 1 ? `you and your party of ${party} are` : 'you are'} cordially invited to celebrate the marriage of
              </p>
            </div>
            <Envelope />
          </div>
          <p className="pk-names-script">{couple.bride}<em>&amp;</em>{couple.groom}</p>
          <div className="pk-cal">
            <p className="pk-cal-title">Save the date</p>
            <p className="pk-cal-month">January 2027</p>
            <div className="pk-cal-grid">
              {DAYS.map((d) => <b key={d}>{d}</b>)}
              {cells.map((d, i) => <span key={i} className={d === 15 ? 'is-day' : ''}>{d ?? ''}</span>)}
            </div>
          </div>
        </section>

        {/* 3 · Programme */}
        <section className="pk-page pk-programme" aria-label="Programme">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="pk-hero-photo" src="/photos/gallery/groom-5.jpg" alt="" crossOrigin="anonymous" />
          <div className="pk-arch">
            <h3 className="pk-script-title">Ceremony</h3>
            <p className="pk-venue-line">{venue.name.toUpperCase()}<br />{venue.area.toUpperCase()}</p>
            <p className="pk-time-line">{weddingDay.weekday}, {weddingDay.date}<br />2:00 PM · guests welcome from 1:30 PM</p>
            <h3 className="pk-script-title">Reception</h3>
            <p className="pk-venue-line">{venue.name.toUpperCase()}<br />{venue.country.toUpperCase()}</p>
            <p className="pk-time-line">Dinner and dancing from 5:00 PM</p>
          </div>
          <div className="pk-events">
            <h3 className="pk-script-title dark">Order<br />of events</h3>
            <ol>
              {weddingDay.events.map((e) => (
                <li key={e.time + e.title}><b>{e.time}</b><span>{e.title}</span></li>
              ))}
            </ol>
          </div>
        </section>

        {/* 4 · Gifts and dress code */}
        <section className="pk-page pk-paper" aria-label="Gifts and dress code">
          <div className="pk-paper-inner">
            <h3 className="pk-script-title dark">Gifts</h3>
            <p className="pk-copy">All gifts are welcome, but your presence is the most precious gift to us.</p>
            <svg className="pk-bow" viewBox="0 0 120 30" aria-hidden="true">
              <g fill="none" stroke="#8a9a6a" strokeWidth="1.4" strokeLinecap="round">
                <path d="M4 15 H46 M74 15 H116" />
                <path d="M60 15 C48 2, 36 4, 40 15 C36 26, 50 28, 60 15 C70 28, 84 26, 80 15 C84 4, 72 2, 60 15 Z" />
              </g>
            </svg>
            <h3 className="pk-script-title dark">Dress code</h3>
            <p className="pk-copy">{dressCode.headline}. Please dress in the colours of our palette.</p>
            <ul className="pk-swatches">
              {dressCode.palette.map((p) => (
                <li key={p.name}><i style={{ background: p.color }} /><span>{p.name}</span></li>
              ))}
            </ul>
            <p className="pk-copy small">Kindly avoid white, olive green, black and beige.</p>
          </div>
          <Seal />
        </section>

        {/* 5 · Closing page with the guest's own entry pass */}
        <section className="pk-page pk-closing" aria-label="Your entry pass">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="pk-full-photo" src="/photos/proposal/story-1.jpg" alt="" crossOrigin="anonymous" />
          <div className="pk-shade" aria-hidden="true" />
          <p className="pk-names-script top">{couple.bride}<em>&amp;</em>{couple.groom}</p>
          <p className="pk-verse">“And over all these virtues put on love, which binds them all together in perfect unity.”<br /><small>Colossians 3:14</small></p>
          <div className="pk-pass">
            {card.qrDataUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={card.qrDataUrl} alt={`Check-in QR code for invitation ${card.reference}`} width={168} height={168} />
            )}
            <div className="pk-pass-text">
              <p className="pk-pass-label">Admit</p>
              <p className="pk-pass-count">{party} {party === 1 ? 'guest' : 'guests'}</p>
              <p className="pk-pass-name">{card.fullName}</p>
              <p className="pk-pass-ref">{card.reference}</p>
              <p className="pk-pass-sub">{weddingDay.date} · {venue.name}</p>
              <p className="pk-pass-sub">Show this code at the entrance</p>
              {card.accommodation && (
                <p className="pk-pass-sub">Stay: {card.accommodation.roomName} × {card.accommodation.units} ({card.accommodation.status})</p>
              )}
            </div>
          </div>
        </section>
      </div>

      <div className="pk-dots no-print" role="group" aria-label="Go to page">
        {Array.from({ length: PAGE_COUNT }, (_, i) => (
          <button key={i} type="button" onClick={() => scrollToPage(i)} aria-label={`Page ${i + 1}`}>{i + 1}</button>
        ))}
      </div>

      <div className="inv-actions no-print">
        <button type="button" className="btn solid" onClick={downloadPdf} disabled={busy !== ''}>
          {busy === 'pdf' ? 'Preparing…' : 'Download PDF'}
        </button>
        <button type="button" className="btn" onClick={downloadImages} disabled={busy !== ''}>
          {busy === 'images' ? 'Preparing…' : 'Download pictures'}
        </button>
        <button type="button" className="btn" onClick={shareToPhone} disabled={busy !== ''}>
          {busy === 'share' ? 'Preparing…' : 'Save to my phone'}
        </button>
        {viewUrl && <button type="button" className="btn" onClick={copyLink}>Copy my private link</button>}
      </div>
      {note && <p className="notice no-print" role="status">{note}</p>}
    </div>
  );
}
