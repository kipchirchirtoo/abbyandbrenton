'use client';

import { useEffect, useRef, useState } from 'react';
import { toPng } from 'html-to-image';
import type { CardData } from '@/lib/rsvp/types';
import EventIcon from '@/components/site/EventIcon';
import { couple, dressCode, venue, weddingDay } from '@/lib/content';

type Props = {
  card: CardData;
  /** The guest's secret link to this card (shown with a copy button when present). */
  viewUrl?: string | null;
};

const PAGE_COUNT = 5;
/** A watercolour-style cluster of roses, eucalyptus and sprigs, used to frame the programme page. */
function Flora() {
  const leaf = (x: number, y: number, r: number, c: string, sx = 1) => (
    <ellipse cx={x} cy={y} rx={9 * sx} ry={22 * sx} fill={c} transform={`rotate(${r} ${x} ${y})`} opacity=".92" />
  );
  const rose = (x: number, y: number, k: number, c1: string, c2: string, c3: string) => (
    <g transform={`translate(${x} ${y}) scale(${k})`}>
      <circle r="30" fill={c1} />
      <circle r="23" fill={c2} />
      <path d="M-18 -4 C-10 -22,12 -22,18 -4 C10 -12,-8 -12,-18 -4 Z" fill={c1} opacity=".8" />
      <circle r="14" fill={c1} opacity=".85" />
      <path d="M-10 2 C-6 -12,8 -12,10 2 C4 -4,-4 -4,-10 2 Z" fill={c3} opacity=".7" />
      <circle r="6" fill={c3} opacity=".85" />
    </g>
  );
  return (
    <g>
      <g stroke="#6d7d63" strokeWidth="1.2" fill="none" opacity=".8">
        <path d="M20 240 C60 190,110 150,170 60" /><path d="M10 200 C50 170,100 120,130 40" /><path d="M60 250 C110 220,170 170,240 110" />
      </g>
      {leaf(70, 60, -30, '#7f9484')}{leaf(40, 120, 20, '#9bb09f', 1.1)}{leaf(150, 30, 35, '#6f8577')}
      {leaf(200, 80, 60, '#8da294')}{leaf(110, 200, -60, '#7f9484', 1.1)}{leaf(210, 170, 70, '#9bb09f')}
      {leaf(30, 200, 10, '#6f8577', 1.1)}
      {rose(90, 110, 1.15, '#f7e5d8', '#f0cfbe', '#e2a998')}
      {rose(170, 70, .9, '#f6e8dd', '#efd5c6', '#dfb3a2')}
      {rose(55, 190, .8, '#f4ddd0', '#ebc2b1', '#d8998a')}
      {rose(190, 160, .75, '#f8eee6', '#f1dccd', '#e3bba9')}
      <g transform="translate(130 150)"><circle r="20" fill="#B56346" opacity=".9" /><circle r="12" fill="#C5898E" /><circle r="5" fill="#e8b3ba" /></g>
      <g fill="#fff" opacity=".9"><circle cx="40" cy="40" r="4" /><circle cx="210" cy="30" r="3.4" /><circle cx="230" cy="130" r="4" /><circle cx="20" cy="150" r="3.4" /></g>
    </g>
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
  const [welcome, setWelcome] = useState(false);
  const first = card.fullName.trim().split(/\s+/)[0] ?? '';

  // A welcome pop-up the first time this invitation is opened in a browser session.
  useEffect(() => {
    try {
      const key = `ab-welcome-${card.reference}`;
      if (!sessionStorage.getItem(key)) {
        setWelcome(true);
        sessionStorage.setItem(key, '1');
      }
    } catch {
      setWelcome(true);
    }
  }, [card.reference]);

  useEffect(() => {
    if (!welcome) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setWelcome(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [welcome]);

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
        const opts = { pixelRatio: 1200 / node.offsetWidth, cacheBust: true, backgroundColor: '#E7D2B5' };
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
        {/* 1 · Cover: photo, flourished names */}
        <section className="pk-page pk-cover" aria-label="Invitation cover">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="pk-full-photo" src="/photos/hero1.jpg" alt="" crossOrigin="anonymous" />
          <div className="pk-cover-shade" aria-hidden="true" />
          <p className="pk-kindly">kindly join us<br />for the wedding of</p>
          <p className="pk-flourish a">{couple.bride} &amp; {couple.groom}</p>
          <p className="pk-cover-date"><b>15.01.2027</b><span>AT 2 PM</span></p>
          <p className="pk-cover-venue">{venue.name}, {venue.area}, {venue.country}</p>
        </section>

        {/* 2 · Hexagon: the guest's own invitation */}
        <section className="pk-page pk-hex-page" aria-label="Your invitation">
          <svg className="pk-defs" width="0" height="0" aria-hidden="true">
            <defs>
              <g id="pkLineFlower" fill="none" stroke="#8F6B56" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M0 0 C-14 -4,-22 -18,-14 -30 C-6 -36,0 -30,0 -22 C0 -30,6 -36,14 -30 C22 -18,14 -4,0 0 Z" />
                <path d="M0 0 C-20 6,-34 -2,-34 -14 C-30 -24,-18 -20,-14 -12 M0 0 C20 6,34 -2,34 -14 C30 -24,18 -20,14 -12" />
                <path d="M0 -8 V-20 M-4 -12 L-6 -18 M4 -12 L6 -18" />
                <path d="M0 0 C-4 14,-2 28,6 40 M-4 18 C-14 14,-22 18,-24 26 M2 26 C12 20,22 24,24 32" />
              </g>
            </defs>
          </svg>
          <svg className="pk-linework" viewBox="0 0 400 560" aria-hidden="true">
            <use href="#pkLineFlower" transform="translate(70 95) rotate(-28) scale(1.15)" />
            <use href="#pkLineFlower" transform="translate(330 95) rotate(28) scale(-1.15 1.15)" />
            <use href="#pkLineFlower" transform="translate(40 290) rotate(-80) scale(1.3)" />
            <use href="#pkLineFlower" transform="translate(360 290) rotate(80) scale(-1.3 1.3)" />
            <use href="#pkLineFlower" transform="translate(70 470) rotate(-150) scale(1.15)" />
            <use href="#pkLineFlower" transform="translate(330 470) rotate(150) scale(-1.15 1.15)" />
            <use href="#pkLineFlower" transform="translate(150 40) rotate(-8) scale(.9)" />
            <use href="#pkLineFlower" transform="translate(250 40) rotate(8) scale(-.9 .9)" />
            <use href="#pkLineFlower" transform="translate(150 525) rotate(188) scale(.9)" />
            <use href="#pkLineFlower" transform="translate(250 525) rotate(172) scale(-.9 .9)" />
          </svg>
          <div className="pk-hex">
            <p className="pk-caps">With great joy and pride</p>
            <p className="pk-serif-name">{couple.bride}</p>
            <p className="pk-amp">&amp;</p>
            <p className="pk-serif-name">{couple.groom}</p>
            <p className="pk-hex-line">request the honour of the presence of</p>
            <p className="pk-guest">{card.fullName}</p>
            {card.companions.length > 0 && <p className="pk-companions">with {card.companions.map((c) => c.fullName).join(', ')}</p>}
            <p className="pk-hex-line">{party > 1 ? `and your party of ${party} ` : ''}at their wedding on<br />Friday, 15 January 2027 at 2 PM<br />{venue.name}, {venue.area}</p>
            <p className="pk-caps small">Kindly RSVP by 30 December 2026</p>
          </div>
        </section>

        {/* 3 · Arches: programme */}
        <section className="pk-page pk-arches" aria-label="Programme">
          <svg className="pk-flora tl" viewBox="0 0 260 260" aria-hidden="true"><Flora /></svg>
          <svg className="pk-flora tr" viewBox="0 0 260 260" aria-hidden="true"><Flora /></svg>
          <svg className="pk-flora bl" viewBox="0 0 260 260" aria-hidden="true"><Flora /></svg>
          <div className="pk-arch-main">
            <p className="pk-arch-small">Wedding invitation</p>
            <p className="pk-arch-names">{couple.bride}<i>&amp;</i>{couple.groom}</p>
            <div className="pk-arch-when">
              <p className="pk-arch-date"><span>JAN</span><b>15</b><span>2027</span></p>
              <p className="pk-arch-place"><b>2:00 PM</b><br />{venue.name.toUpperCase()}<br />KIKAMBALA</p>
            </div>
          </div>
          <div className="pk-arch-side">
            <ol>
              {weddingDay.events.map((e) => (
                <li key={e.time + e.title}>
                  <p><b>{e.title.toUpperCase()}</b><br />{e.time}</p>
                  <EventIcon title={e.title} />
                </li>
              ))}
            </ol>
            <p className="pk-arch-addr">{venue.name}, {venue.area}, {venue.country}</p>
          </div>
        </section>

        {/* 4 · Diary page: gifts and dress code */}
        <section className="pk-page pk-diary" aria-label="Gifts and dress code">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="pk-full-photo" src="/photos/proposal/hero-3.jpg" alt="" crossOrigin="anonymous" />
          <div className="pk-diary-shade" aria-hidden="true" />
          <div className="pk-diary-body">
            <p className="pk-caps burg">Pop it in your diary</p>
            <p className="pk-diary-names">{couple.bride} &amp; {couple.groom}</p>
            <p className="pk-caps burg small">Fri 15 January 2027 · Kikambala</p>
            <hr />
            <p className="pk-diary-h">Gifts</p>
            <p className="pk-diary-copy">All gifts are welcome, but your presence is the most precious gift to us.</p>
            <p className="pk-diary-h">Dress code</p>
            <p className="pk-diary-copy">{dressCode.headline}</p>
            <ul className="pk-swatches">
              {dressCode.palette.map((p) => (
                <li key={p.name}><i style={{ background: p.color }} /><span>{p.name}</span></li>
              ))}
            </ul>
            <p className="pk-diary-copy small">Kindly avoid white, olive green, black and beige.</p>
          </div>
        </section>

        {/* 5 · Photo with handwriting, and the guest's entry pass */}
        <section className="pk-page pk-mono" aria-label="Your entry pass">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="pk-full-photo bw" src="/photos/gallery/groom-6.jpg" alt="" crossOrigin="anonymous" />
          <div className="pk-mono-shade" aria-hidden="true" />
          <p className="pk-mono-date">15.01.2027</p>
          <p className="pk-mono-time">AT 2 <b>PM</b></p>
          <p className="pk-hand a">abigael</p>
          <p className="pk-hand plus">+</p>
          <p className="pk-hand b">brenton</p>
          <div className="pk-welcome">
            <p className="pk-welcome-script">Welcome to our wedding</p>
            <p className="pk-welcome-text">{first}, we are so happy you will celebrate with us. Please show this pass at the entrance.</p>
          </div>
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

      {welcome && (
        <div className="pk-modal no-print" role="dialog" aria-modal="true" aria-labelledby="pk-welcome-title" onClick={() => setWelcome(false)}>
          <div className="pk-modal-card" onClick={(e) => e.stopPropagation()}>
            <p className="pk-modal-small">You are invited</p>
            <h2 id="pk-welcome-title">Welcome, {first}!</h2>
            <p>
              Abigael &amp; Brenton are delighted to welcome {party > 1 ? `you and your party of ${party}` : 'you'} to their wedding on {weddingDay.weekday}, {weddingDay.date} at {venue.name}, {venue.area}.
            </p>
            <p className="pk-modal-hint">Your personal invitation has five pages. Swipe to turn them, and keep the last page, your entry pass, ready on the day.</p>
            <button type="button" className="btn solid" onClick={() => setWelcome(false)} autoFocus>Open my invitation</button>
          </div>
        </div>
      )}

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
