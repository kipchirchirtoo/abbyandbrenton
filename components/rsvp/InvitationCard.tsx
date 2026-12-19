'use client';

import { useEffect, useRef, useState } from 'react';
import { toJpeg, toPng } from 'html-to-image';
import type { CardData } from '@/lib/rsvp/types';
import EventIcon from '@/components/site/EventIcon';
import { couple, dressCode, venue, weddingDay } from '@/lib/content';

type Props = {
  card: CardData;
  /** The guest's secret link to this card (shown with a copy button when present). */
  viewUrl?: string | null;
  /** Right after an RSVP: also email the guest their PDF (needs their secret link token). */
  emailPdfToken?: string;
  /** Admin mode: no welcome pop-up, plus buttons to email the PDF or send the link on WhatsApp. */
  admin?: { responseId: string; email: string; whatsapp: string; name: string };
};

const PAGE_COUNT = 5;
/** The address the PDF's "click this link" button opens. */
const PUBLIC_SITE_LINK = 'https://abigaelandbrenton.vercel.app/';
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** January 2027 as rows of weeks (Monday first). 1 Jan 2027 is a Friday. */
function januaryCells(): (number | null)[] {
  const offset = (new Date(Date.UTC(2027, 0, 1)).getUTCDay() + 6) % 7;
  const cells: (number | null)[] = Array(offset).fill(null);
  for (let d = 1; d <= 31; d++) cells.push(d);
  while (cells.length % 7) cells.push(null);
  return cells;
}

/** Tone-on-tone embossed vine ornament (one quarter, mirrored four ways), like a blind-embossed invitation cover. */
function Damask() {
  const quad = (
    <g>
      <path d="M110.6 88.7 Q103.7 96.5 95.6 102.5 Q86.7 106.6 77.4 108.6 Q68.2 108.7 59.5 106.9 Q51.6 103.5 44.8 98.7 Q39.3 92.7 35.3 85.9 Q32.9 78.7 32.1 71.4 Q32.7 64.3 34.8 57.6 Q38.1 51.8 42.4 46.9 Q47.5 43.2 53.1 40.6 Q58.9 39.3 64.6 39.3 Q70.1 40.4 75.0 42.5 Q79.3 45.6 82.7 49.3 Q85.2 53.5 86.7 58.0 Q87.2 62.6 86.8 67.1 Q85.5 71.2 83.4 74.9 Q80.7 77.9 77.6 80.3 Q74.1 81.9 70.5 82.7 Q66.9 82.7 63.5 82.0 Q60.4 80.7 57.7 78.8 Q55.5 76.5 54.0 73.8 Q53.0 71.0 52.7 68.1 Q53.0 65.3 53.8 62.7 Q55.1 60.4 56.8 58.5 Q58.8 57.1 60.9 56.1 M37.4 127.2 Q33.0 126.9 28.8 127.5 Q24.9 128.8 21.4 130.7 Q18.4 133.1 15.9 135.9 Q14.1 139.1 12.9 142.4 Q12.4 145.8 12.5 149.1 Q13.1 152.2 14.3 155.1 Q15.9 157.6 18.0 159.8 Q20.2 161.4 22.7 162.6 Q25.3 163.3 27.9 163.5 Q30.3 163.2 32.7 162.6 Q34.8 161.5 36.6 160.1 Q38.1 158.5 39.2 156.7 Q39.9 154.7 40.3 152.8 Q40.3 150.8 39.9 149.0 Q39.3 147.2 38.4 145.7 Q37.2 144.5 35.9 143.4 Q34.5 142.7 33.0 142.3 Q31.5 142.1 30.0 142.2 Q28.6 142.6 27.4 143.2 Q26.3 144.0 25.4 144.9 Q24.7 145.9 24.2 147.1 Q24.0 148.2 24.0 149.4 Q24.1 150.5 24.5 151.5 Q25.0 152.4 25.7 153.1 M127.2 37.4 Q126.9 33.0 127.5 28.8 Q128.8 24.9 130.7 21.4 Q133.1 18.4 135.9 15.9 Q139.1 14.1 142.4 12.9 Q145.8 12.4 149.1 12.5 Q152.2 13.1 155.1 14.3 Q157.6 15.9 159.8 18.0 Q161.4 20.2 162.6 22.7 Q163.3 25.3 163.5 27.9 Q163.2 30.3 162.6 32.7 Q161.5 34.8 160.1 36.6 Q158.5 38.1 156.7 39.2 Q154.7 39.9 152.8 40.3 Q150.8 40.3 149.0 39.9 Q147.2 39.3 145.7 38.4 Q144.5 37.2 143.4 35.9 Q142.7 34.5 142.3 33.0 Q142.1 31.5 142.2 30.0 Q142.6 28.6 143.2 27.4 Q144.0 26.3 144.9 25.4 Q145.9 24.7 147.1 24.2 Q148.2 24.0 149.4 24.0 Q150.5 24.1 151.5 24.5 Q152.4 25.0 153.1 25.7 M88.8 99.1 Q90.2 97.0 91.8 95.2 Q93.7 93.7 95.7 92.6 Q97.8 91.8 99.9 91.4 Q102.0 91.3 104.0 91.5 Q105.9 92.1 107.6 92.9 Q109.2 93.9 110.5 95.1 Q111.5 96.5 112.4 97.9 Q112.9 99.5 113.2 101.0 Q113.3 102.5 113.1 104.0 Q112.7 105.4 112.1 106.6 Q111.4 107.8 110.5 108.7 Q109.5 109.5 108.4 110.1 Q107.3 110.5 106.2 110.8 Q105.1 110.8 104.0 110.7 Q103.0 110.4 102.1 110.0 Q101.2 109.4 100.5 108.8 Q100.0 108.0 99.5 107.3 Q99.2 106.4 99.1 105.6 Q99.0 104.8 99.1 104.0 Q99.3 103.3 99.6 102.6 Q100.0 102.0 100.5 101.5 Q101.0 101.0 101.6 100.7 Q102.2 100.5 102.8 100.4 Q103.4 100.4 104.0 100.4 M118 52 C 138 40, 150 62, 172 48 S 196 40, 200 44 M176.0 40.0 Q178.3 39.4 180.4 38.4 Q182.2 37.1 183.8 35.6 Q185.0 33.9 185.9 32.1 Q186.4 30.2 186.7 28.3 Q186.6 26.4 186.2 24.7 Q185.5 23.1 184.6 21.6 Q183.5 20.4 182.2 19.4 Q180.9 18.7 179.5 18.2 Q178.0 18.0 176.6 18.0 Q175.3 18.3 174.1 18.8 Q173.0 19.4 172.0 20.2 Q171.2 21.1 170.6 22.1 Q170.3 23.2 170.0 24.2 Q170.0 25.3 170.2 26.3 Q170.5 27.2 170.9 28.1 Q171.5 28.8 172.2 29.4 Q172.9 29.9 173.7 30.3 Q174.5 30.4 175.3 30.5 Q176.1 30.4 176.8 30.2 Q177.4 29.9 178.0 29.5 Q178.5 29.0 178.9 28.4 Q179.1 27.9 179.3 27.3 Q179.4 26.7 179.3 26.1 Q179.2 25.5 179.0 25.0 M52 118 C 40 140, 62 152, 48 174 S 40 198, 44 202 M40.0 214.0 Q39.4 216.3 38.4 218.4 Q37.1 220.2 35.6 221.8 Q33.9 223.0 32.1 223.9 Q30.2 224.4 28.3 224.7 Q26.4 224.6 24.7 224.2 Q23.1 223.5 21.6 222.6 Q20.4 221.5 19.4 220.2 Q18.7 218.9 18.2 217.5 Q18.0 216.0 18.0 214.6 Q18.3 213.3 18.8 212.1 Q19.4 211.0 20.2 210.0 Q21.1 209.2 22.1 208.6 Q23.2 208.3 24.2 208.0 Q25.3 208.0 26.3 208.2 Q27.2 208.5 28.1 208.9 Q28.8 209.5 29.4 210.2 Q29.9 210.9 30.3 211.7 Q30.4 212.5 30.5 213.3 Q30.4 214.1 30.2 214.8 Q29.9 215.4 29.5 216.0 Q29.0 216.5 28.4 216.9 Q27.9 217.1 27.3 217.3 Q26.7 217.4 26.1 217.3 Q25.5 217.2 25.0 217.0 M22.0 262.0 Q22.5 264.0 23.4 265.8 Q24.5 267.3 25.8 268.7 Q27.2 269.7 28.8 270.5 Q30.4 271.0 32.1 271.1 Q33.6 271.1 35.1 270.7 Q36.5 270.1 37.7 269.3 Q38.8 268.4 39.6 267.3 Q40.2 266.2 40.6 265.0 Q40.8 263.7 40.8 262.5 Q40.6 261.4 40.2 260.3 Q39.7 259.4 39.0 258.6 Q38.2 257.9 37.3 257.4 Q36.4 257.1 35.5 256.9 Q34.6 256.9 33.7 257.0 Q32.9 257.3 32.2 257.7 Q31.6 258.1 31.0 258.7 Q30.6 259.4 30.4 260.0 Q30.2 260.7 30.2 261.4 Q30.2 262.0 30.4 262.7 Q30.7 263.2 31.0 263.7 Q31.4 264.1 31.9 264.5 Q32.4 264.7 32.9 264.8 Q33.4 264.9 33.9 264.8 Q34.4 264.7 34.8 264.5" fill="none" strokeWidth="3.2" strokeLinecap="round" />
      <path d="M68.2 108.7 Q67.9 117.7 58.9 118.3 Q59.3 109.3 68.2 108.7 Z M32.9 78.7 Q34.2 70.4 42.6 70.8 Q41.3 79.1 32.9 78.7 Z M47.5 43.2 Q43.1 36.6 49.2 31.5 Q53.6 38.1 47.5 43.2 Z M79.3 45.6 Q82.7 52.1 76.5 56.2 Q73.1 49.6 79.3 45.6 Z M85.5 71.2 Q91.9 73.6 90.3 80.2 Q83.8 77.9 85.5 71.2 Z M66.9 82.7 Q61.2 79.9 63.5 74.0 Q69.1 76.8 66.9 82.7 Z M53.0 71.0 Q47.5 72.6 45.3 67.2 Q50.9 65.6 53.0 71.0 Z M18.4 133.1 Q13.1 136.7 8.9 131.8 Q14.2 128.2 18.4 133.1 Z M13.1 152.2 Q18.3 149.1 22.0 153.8 Q16.8 157.0 13.1 152.2 Z M25.3 163.3 Q30.6 165.2 29.3 170.7 Q23.9 168.8 25.3 163.3 Z M38.1 158.5 Q33.2 156.5 34.7 151.4 Q39.5 153.4 38.1 158.5 Z M39.3 147.2 Q37.9 142.5 42.5 140.7 Q43.8 145.4 39.3 147.2 Z M31.5 142.1 Q32.5 146.5 28.3 148.0 Q27.2 143.6 31.5 142.1 Z M24.7 145.9 Q22.2 149.2 18.7 147.0 Q21.2 143.8 24.7 145.9 Z M133.1 18.4 Q128.2 14.2 131.8 8.9 Q136.7 13.1 133.1 18.4 Z M152.2 13.1 Q157.0 16.8 153.8 22.0 Q149.1 18.3 152.2 13.1 Z M163.3 25.3 Q168.8 23.9 170.7 29.3 Q165.2 30.6 163.3 25.3 Z M158.5 38.1 Q153.4 39.5 151.4 34.7 Q156.5 33.2 158.5 38.1 Z M147.2 39.3 Q145.4 43.8 140.7 42.5 Q142.5 37.9 147.2 39.3 Z M142.1 31.5 Q143.6 27.2 148.0 28.3 Q146.5 32.5 142.1 31.5 Z M145.9 24.7 Q143.8 21.2 147.0 18.7 Q149.2 22.2 145.9 24.7 Z M97.8 91.8 Q96.0 87.0 100.6 84.7 Q102.4 89.5 97.8 91.8 Z M109.2 93.9 Q111.7 98.0 107.9 101.0 Q105.3 96.9 109.2 93.9 Z M113.3 102.5 Q117.8 102.3 118.5 106.8 Q114.0 107.0 113.3 102.5 Z M109.5 109.5 Q105.4 110.5 104.0 106.6 Q108.1 105.5 109.5 109.5 Z M103.0 110.4 Q101.9 114.2 98.1 113.5 Q99.1 109.7 103.0 110.4 Z M99.2 106.4 Q99.5 102.8 103.1 102.7 Q102.8 106.3 99.2 106.4 Z M100.0 102.0 Q97.3 100.2 98.8 97.2 Q101.6 99.0 100.0 102.0 Z M185.0 33.9 Q188.4 30.0 192.6 33.0 Q189.2 36.9 185.0 33.9 Z M185.5 23.1 Q181.9 26.3 178.3 23.0 Q181.9 19.8 185.5 23.1 Z M178.0 18.0 Q173.6 16.9 174.3 12.4 Q178.7 13.5 178.0 18.0 Z M171.2 21.1 Q175.2 22.6 174.1 26.7 Q170.1 25.2 171.2 21.1 Z M170.5 27.2 Q171.3 31.1 167.6 32.3 Q166.8 28.5 170.5 27.2 Z M174.5 30.4 Q174.1 26.8 177.7 26.1 Q178.0 29.7 174.5 30.4 Z M178.5 29.0 Q181.0 26.9 183.4 29.2 Q180.9 31.3 178.5 29.0 Z M140.0 50.0 Q139.6 43.3 146.2 42.2 Q146.6 48.9 140.0 50.0 Z M160.0 56.0 Q166.6 57.1 166.2 63.8 Q159.6 62.7 160.0 56.0 Z M185.0 46.0 Q184.6 40.0 190.6 39.0 Q191.0 45.0 185.0 46.0 Z M33.9 223.0 Q36.9 227.2 33.0 230.6 Q30.0 226.4 33.9 223.0 Z M23.1 223.5 Q19.8 219.9 23.0 216.3 Q26.3 219.9 23.1 223.5 Z M18.0 216.0 Q13.5 216.7 12.4 212.3 Q16.9 211.6 18.0 216.0 Z M21.1 209.2 Q25.2 208.1 26.7 212.1 Q22.6 213.2 21.1 209.2 Z M27.2 208.5 Q28.5 204.8 32.3 205.6 Q31.1 209.3 27.2 208.5 Z M30.4 212.5 Q29.7 216.0 26.1 215.7 Q26.8 212.1 30.4 212.5 Z M29.0 216.5 Q31.3 218.9 29.2 221.4 Q26.9 219.0 29.0 216.5 Z M27.2 269.7 Q30.6 272.7 28.0 276.3 Q24.6 273.4 27.2 269.7 Z M36.5 270.1 Q33.7 267.0 36.5 263.8 Q39.4 267.0 36.5 270.1 Z M40.8 263.7 Q41.8 259.9 45.7 260.5 Q44.8 264.3 40.8 263.7 Z M38.2 257.9 Q36.9 261.4 33.3 260.4 Q34.6 257.0 38.2 257.9 Z M32.9 257.3 Q29.6 258.0 28.5 254.8 Q31.8 254.0 32.9 257.3 Z M30.2 260.7 Q33.3 260.4 34.0 263.5 Q30.8 263.8 30.2 260.7 Z M31.4 264.1 Q33.3 266.4 31.3 268.4 Q29.4 266.2 31.4 264.1 Z M50.0 140.0 Q56.5 138.4 58.8 144.8 Q52.2 146.3 50.0 140.0 Z M52.0 166.0 Q54.2 159.7 60.8 161.2 Q58.5 167.6 52.0 166.0 Z M46.0 190.0 Q51.9 188.6 53.9 194.3 Q48.0 195.7 46.0 190.0 Z" />
    </g>
  );
  const layer = (dx: number, dy: number, color: string) => (
    <g transform={`translate(${dx} ${dy})`} fill={color} stroke={color}>
      <g>{quad}</g>
      <g transform="translate(400 0) scale(-1 1)">{quad}</g>
      <g transform="translate(0 560) scale(1 -1)">{quad}</g>
      <g transform="translate(400 560) scale(-1 -1)">{quad}</g>
    </g>
  );
  return (
    <svg className="pk-damask" viewBox="0 0 400 560" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      {layer(-1.1, -1.1, '#4a3225')}
      {layer(1.1, 1.1, '#a8856a')}
      {layer(0, 0, '#7a5744')}
    </svg>
  );
}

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
export default function InvitationCard({ card, viewUrl, emailPdfToken, admin }: Props) {
  const pagesRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState<'' | 'images' | 'pdf' | 'share' | 'wa'>('');
  const [note, setNote] = useState('');
  const [welcome, setWelcome] = useState(false);
  const autoSent = useRef(false);
  const cells = januaryCells();
  const first = card.fullName.trim().split(/\s+/)[0] ?? '';

  // A welcome pop-up the first time this invitation is opened in a browser session.
  useEffect(() => {
    if (admin) return;
    try {
      const key = `ab-welcome-${card.reference}`;
      if (!sessionStorage.getItem(key)) {
        setWelcome(true);
        sessionStorage.setItem(key, '1');
      }
    } catch {
      setWelcome(true);
    }
  }, [card.reference, admin]);

  useEffect(() => {
    if (!welcome) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setWelcome(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [welcome]);

  const party = card.total;
  const fileBase = `Abigael-Brenton-Invitation-${card.reference}`;

  /** Renders each page to a PNG data URL at a fixed 1200×1680 resolution. */
  async function renderPages(format: 'png' | 'jpeg' = 'png'): Promise<string[]> {
    const root = pagesRef.current;
    if (!root) throw new Error('no pages');
    const nodes = Array.from(root.querySelectorAll<HTMLElement>('.pk-page'));
    root.classList.add('capturing');
    try {
      await document.fonts?.ready;
      await new Promise((r) => setTimeout(r, 120));
      const out: string[] = [];
      for (const node of nodes) {
        // No backgroundColor option: it would paint over each page's own background colour.
        const opts: { pixelRatio: number; cacheBust: boolean; skipFonts?: boolean } = { pixelRatio: 1200 / node.offsetWidth, cacheBust: true };
        const draw = format === 'jpeg' ? (o: typeof opts) => toJpeg(node, { ...o, quality: 0.86 }) : (o: typeof opts) => toPng(node, o);
        try {
          out.push(await draw(opts));
        } catch {
          out.push(await draw({ ...opts, skipFonts: true })); // fall back if the web fonts cannot be embedded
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

  /** Builds the five-page PDF in the browser (JPEG pages keep it small enough to email). */
  async function buildPdf() {
    const pages = await renderPages('jpeg');
    const { jsPDF } = await import('jspdf');
    const pdf = new jsPDF({ unit: 'pt', format: [297.75, 419.25], orientation: 'portrait', compress: true });
    pages.forEach((p, i) => {
      if (i > 0) pdf.addPage([297.75, 419.25], 'portrait');
      pdf.addImage(p, 'JPEG', 0, 0, 297.75, 419.25, undefined, 'FAST');
    });
    // Make the "click this link" button on the last page a real, working link in the PDF.
    const allPages = Array.from(pagesRef.current?.querySelectorAll<HTMLElement>('.pk-page') ?? []);
    pagesRef.current?.querySelectorAll<HTMLElement>('[data-pk-link]').forEach((btn) => {
      const page = btn.closest<HTMLElement>('.pk-page');
      const idx = page ? allPages.indexOf(page) : -1;
      if (!page || idx < 0) return;
      const b = btn.getBoundingClientRect();
      const g = page.getBoundingClientRect();
      const k = 297.75 / g.width;
      pdf.setPage(idx + 1);
      pdf.link((b.left - g.left) * k, (b.top - g.top) * k, b.width * k, b.height * k, { url: PUBLIC_SITE_LINK });
    });
    return pdf;
  }

  async function pdfBase64(): Promise<string> {
    const uri = (await buildPdf()).output('datauristring');
    return uri.slice(uri.indexOf('base64,') + 7);
  }

  // Right after an RSVP: email the guest their invitation PDF (once).
  useEffect(() => {
    if (!emailPdfToken || autoSent.current) return;
    autoSent.current = true;
    (async () => {
      try {
        await new Promise((r) => setTimeout(r, 1800)); // let fonts and photos finish loading
        const pdf = await pdfBase64();
        const res = await fetch('/api/rsvp/email-pdf', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: emailPdfToken, pdf }) });
        const data = await res.json().catch(() => ({}));
        if (data.status === 'sent') setNote('Your invitation PDF has also been emailed to you.');
        if (data.whatsapp === 'sent') setNote((n) => (n ? n + ' ' : '') + 'We have also sent it to you on WhatsApp.');
      } catch {
        /* the guest still has the card on screen and can download it */
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emailPdfToken]);

  async function adminEmail() {
    if (!admin) return;
    setBusy('pdf');
    setNote('');
    try {
      const pdf = await pdfBase64();
      const res = await fetch('/api/admin/rsvp/email-pdf', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ responseId: admin.responseId, pdf }) });
      const data = await res.json().catch(() => ({}));
      setNote(res.ok ? `Emailed to ${admin.email}.` : data.error || 'The email could not be sent.');
    } catch {
      setNote('Could not build or send the PDF. Please try again.');
    } finally {
      setBusy('');
    }
  }

  async function adminWhatsApp() {
    if (!admin) return;
    setNote('');
    const win = window.open('about:blank', '_blank');
    try {
      const res = await fetch('/api/admin/rsvp/link', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ responseId: admin.responseId }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'failed');
      const text = [
        'Greetings!',
        '',
        'You are warmly invited to celebrate the wedding of *Abigael & Brenton on Friday, 15th January 2027 at Sultan Palace, Kikambala, Coast.*',
        '',
        'Please find your personal invitation and the full details through the link below;',
        `👉 ${data.viewUrl}`,
        '',
        '🔒 *This invitation is private and personal to you. Please do not forward or share this link with anyone.*',
        '',
        'We look forward to celebrating our special day with you!',
        '',
        'Kind regards',
        '*Abigael & Brenton*',
      ].join('\n');
      const url = `https://wa.me/${String(data.whatsapp).replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
      if (win) win.location.href = url;
      else window.location.href = url;
      setNote('WhatsApp opened with the message. Any link sent earlier no longer works.');
    } catch (e) {
      win?.close();
      setNote(e instanceof Error && e.message !== 'failed' ? e.message : 'Could not create the link.');
    }
  }

  async function adminWhatsAppApi() {
    if (!admin) return;
    setNote('');
    setBusy('wa');
    try {
      setNote('Building this guest’s invitation PDF…');
      const pdf = await pdfBase64();
      const res = await fetch('/api/admin/rsvp/whatsapp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ responseId: admin.responseId, pdf }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'failed');
      setNote(`Sent on WhatsApp to ${data.to} using template “${data.template}” (message id ${data.id ?? 'n/a'}). Any link sent earlier no longer works.`);
    } catch (e) {
      setNote(e instanceof Error && e.message !== 'failed' ? e.message : 'Could not send on WhatsApp.');
    } finally {
      setBusy('');
    }
  }

  async function downloadPdf() {
    setBusy('pdf');
    setNote('');
    try {
      (await buildPdf()).save(`${fileBase}.pdf`);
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
          <p className="pk-cover-link" data-pk-link>Click this link to open your invitation online<span>abigaelandbrenton.vercel.app</span></p>
          <p className="pk-kindly">kindly join us<br />for the wedding of</p>
          <p className="pk-flourish a">{couple.bride} &amp; {couple.groom}</p>
          <p className="pk-cover-date"><b>15.01.2027</b><span>FROM 11 AM</span></p>
          <p className="pk-cover-venue">{venue.name}, {venue.area}, {venue.country}</p>
        </section>

        {/* 2 · Envelope with the guest's letter, and the save-the-date calendar */}
        <section className="pk-page pk-env-page" aria-label="Your invitation">
          <Damask />
          <div className="pk-env-stack">
          <div className="pk-env">
            <svg className="pk-env-back" viewBox="0 -45 300 255" aria-hidden="true">
              <rect x="6" y="0" width="288" height="204" rx="4" fill="#e3cfae" />
              <path d="M6 2 L150 -44 L294 2 Z" fill="#f4e8d2" />
            </svg>
            <div className="pk-letter">
              <p className="pk-tiny">The family of</p>
              <p className="pk-hosts-name">Mr and Mrs Daniel Ronoh</p>
            <p className="pk-hosts-and">and</p>
            <p className="pk-hosts-name">Mr and Mrs Kenneth Tonui</p>
              <p className="pk-hosts-sub">(of the Famous Gates Hotels – FG)</p>
              <p className="pk-body">invite you to celebrate the beautiful marriage of</p>
            </div>
            <svg className="pk-env-front" viewBox="0 -45 300 255" aria-hidden="true">
              <path d="M6 78 L150 152 L6 204 Z" fill="#ead8b9" />
              <path d="M294 78 L150 152 L294 204 Z" fill="#e6d3b2" />
              <path d="M6 204 L150 124 L294 204 Z" fill="#f6ecd9" />
              <path d="M6 204 L150 124 L294 204" fill="none" stroke="#d9c39c" strokeWidth="1" />
            </svg>
            <p className="pk-env-names">{couple.bride}<i>&amp;</i>{couple.groom}</p>
          </div>
          <div className="pk-cal">
            <p className="pk-cal-title">Save the date</p>
            <p className="pk-cal-month">January 2027</p>
            <div className="pk-cal-grid">
              {DAYS.map((d) => <b key={d}>{d}</b>)}
              {cells.map((d, i) => <span key={i} className={d === 15 ? 'is-day' : ''}>{d ?? ''}</span>)}
            </div>
            <p className="pk-cal-rsvp">Kindly RSVP by 30 December 2026</p>
          </div>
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
              <p className="pk-arch-place"><b>11:00 AM</b><br />{venue.name.toUpperCase()}<br />KIKAMBALA</p>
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
            <p className="pk-diary-copy small">Kindly avoid white, green, black and beige. No guest should wear green.</p>
          </div>
        </section>

        {/* 5 · Photo with handwriting, and the guest's entry pass */}
        <section className="pk-page pk-mono" aria-label="Welcome">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="pk-full-photo bw" src="/photos/invite-pass.jpg" alt="" crossOrigin="anonymous" />
          <div className="pk-mono-shade" aria-hidden="true" />
          <p className="pk-mono-date">15.01.2027</p>
          <p className="pk-mono-time">FROM 11 <b>AM</b></p>
          <p className="pk-hand a">abigael</p>
          <p className="pk-hand plus">+</p>
          <p className="pk-hand b">brenton</p>
          <div className="pk-welcome">
            <p className="pk-welcome-script">Welcome to our wedding</p>
            <p className="pk-welcome-text">We are so happy you will celebrate with us. We cannot wait to share this day with you.</p>
          </div>
          <div className="pk-pass pk-pass-general">
            <div className="pk-pass-text">
              <p className="pk-pass-label">Join us</p>
              <p className="pk-pass-count">{weddingDay.weekday}, {weddingDay.date}</p>
              <p className="pk-pass-ref">From 11 AM</p>
              <p className="pk-pass-sub">{venue.name} · {venue.area}</p>
              <p className="pk-pass-sub">Kindly RSVP by 30 December 2026</p>
              <p className="pk-pass-link" data-pk-link>Click this link to open your invitation online<span>abigaelandbrenton.vercel.app</span></p>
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
            <p className="pk-modal-hint">Your personal invitation has five pages. Swipe to turn the pages.</p>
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
        {admin && <button type="button" className="btn solid" onClick={adminEmail} disabled={busy !== ''}>{busy === 'pdf' ? 'Working…' : `Email PDF to ${admin.email}`}</button>}
        {admin && <button type="button" className="btn solid" onClick={adminWhatsAppApi} disabled={busy !== ''}>{busy === 'wa' ? 'Sending…' : 'Send via WhatsApp (automatic)'}</button>}
        {admin && <button type="button" className="btn" onClick={adminWhatsApp}>Send on WhatsApp</button>}
      </div>
      {note && <p className="notice no-print" role="status">{note}</p>}
    </div>
  );
}
