/**
 * Renders the project thumbnail (3:2): a clip-art museum with raised walls, lit by
 * the game's own visibility engine (every lit area and shadow is exact).
 * Writes assets/thumbnail.svg + .html; the PNG is made with headless Chrome (see README).
 *
 *   node scripts/thumbnail.ts
 */
import { writeFileSync } from 'node:fs';
import {
  type Pt,
  galleryFromJson,
  normalizeGallery,
  pointInGallery,
  validateGallery,
  visibilityPolygon,
  visContains,
} from '../src/geometry/index.ts';

const W = 1500;
const H = 1000;
const S = 58; // px per unit
const OX = 92;
const OY = 168;
const WALL_H = 34; // extrusion height in px
const T = 0.34; // outer wall thickness in units

const X = (x: number) => +(OX + x * S).toFixed(2);
const Y = (y: number) => +(OY + y * S).toFixed(2);

// An L-shaped museum; the empty notch top-left holds the wordmark.
// Free-standing partitions and plinths are holes in the floor polygon.
const box = (x1: number, y1: number, x2: number, y2: number): [number, number][] => [
  [x1, y1], [x2, y1], [x2, y2], [x1, y2],
];
const holes = [
  box(12, 6.2, 19, 6.7), // long partition across the big hall
  box(6.2, 8.2, 6.7, 11.6), // divider in the west gallery
  box(14.6, 9.0, 15.1, 12.2), // divider in the south gallery
  box(16.6, 2.2, 17.6, 3.2), // plinth
  box(2.6, 8.9, 3.6, 9.9), // plinth
];
const gallery = normalizeGallery(
  galleryFromJson({
    outer: [[10, 0], [22, 0], [22, 13], [0, 13], [0, 5.5], [10, 5.5]],
    holes,
  }),
);
const problems = validateGallery(gallery);
if (problems.length) throw new Error(problems.join('; '));

const cams: Pt[] = [
  { x: 11.5, y: 4.3 },
  { x: 4.3, y: 11.4 },
];
const tap: Pt = { x: 19.4, y: 10.6 };
for (const c of [...cams, tap]) if (!pointInGallery(c, gallery, 0.12)) throw new Error(`camera outside ${c.x},${c.y}`);
const vps = cams.map((c) => visibilityPolygon(gallery, c));
const lit = (p: Pt) => vps.some((vp) => visContains(vp, p));

const path = (ring: Pt[], dy = 0) => `M${ring.map((p) => `${X(p.x)} ${Y(p.y) + dy}`).join(' L')} Z`;
const floorPath = [gallery.outer, ...gallery.holes].map((r) => path(r)).join(' ');

// --- Walls as boxes: outer edges thickened, holes as they are. -------------------------------
type Box = { x1: number; y1: number; x2: number; y2: number };
const boxes: Box[] = [];
const ring = gallery.outer;
for (let i = 0; i < ring.length; i++) {
  const a = ring[i]!;
  const b = ring[(i + 1) % ring.length]!;
  boxes.push({
    x1: Math.min(a.x, b.x) - T / 2,
    x2: Math.max(a.x, b.x) + T / 2,
    y1: Math.min(a.y, b.y) - T / 2,
    y2: Math.max(a.y, b.y) + T / 2,
  });
}
for (const h of gallery.holes) {
  const xs = h.map((p) => p.x);
  const ys = h.map((p) => p.y);
  boxes.push({ x1: Math.min(...xs), x2: Math.max(...xs), y1: Math.min(...ys), y2: Math.max(...ys) });
}
// Back to front: a box whose front face is lower on screen is drawn later.
boxes.sort((p, q) => p.y2 - q.y2 || p.x1 - q.x1);
const OUT = '#0A1124';
const WX = 42;
const WY = 300;
const wallSvg = boxes
  .map((b) => {
    const x = X(b.x1);
    const w = (b.x2 - b.x1) * S;
    const front = `<rect x="${x}" y="${Y(b.y2) - WALL_H}" width="${w}" height="${WALL_H}" fill="url(#wallFront)" stroke="${OUT}" stroke-width="3" stroke-linejoin="round"/>`;
    const top = `<rect x="${x}" y="${Y(b.y1) - WALL_H}" width="${w}" height="${(b.y2 - b.y1) * S}" fill="#FFF4DC" stroke="${OUT}" stroke-width="3" stroke-linejoin="round"/>`;
    return front + top;
  })
  .join('\n  ');
// Second pass: tops only, without outlines, to hide seams where boxes meet.
const seamSvg = boxes
  .map((b) => `<rect x="${X(b.x1) + 1.5}" y="${Y(b.y1) - WALL_H + 1.5}" width="${(b.x2 - b.x1) * S - 3}" height="${(b.y2 - b.y1) * S - 3}" fill="#FFF4DC"/>`)
  .join('');

// --- Paintings on the inner faces of the north walls (visible in this view). -----------------
const PAINT = ['#E2483D', '#2FA39A', '#F2B233', '#4C6FE0', '#9B59B6', '#58B368'];
const paintings: [number, number, number][] = [
  // x1, x2, wall y (north wall of a room: painting hangs on its front face)
  [12.6, 14.2, 0], [15.2, 16.4, 0], [18.6, 20.6, 0],
  [1.2, 2.8, 5.5], [3.8, 5.4, 5.5], [7.0, 8.6, 5.5],
  [12.8, 14.4, 6.7], [16.0, 17.8, 6.7],
];
const paintingSvg = paintings
  .map(([x1, x2, wy], i) => {
    const yb = Y(wy + (wy === 6.7 ? 0 : T / 2)); // bottom of the wall's front face
    const h = WALL_H - 9;
    const lightOn = lit({ x: (x1 + x2) / 2, y: wy + 0.6 });
    return `<g${lightOn ? '' : ' opacity="0.45"'}><rect x="${X(x1)}" y="${yb - h - 4}" width="${(x2 - x1) * S}" height="${h}" rx="1.5" fill="#C99A4A" stroke="${OUT}" stroke-width="2"/>` +
      `<rect x="${X(x1) + 3.5}" y="${yb - h - 0.5}" width="${(x2 - x1) * S - 7}" height="${h - 7}" fill="${PAINT[i % PAINT.length]}"/></g>`;
  })
  .join('\n  ');

// --- Light. ------------------------------------------------------------------------------------
const lightDefs = cams
  .map(
    (c, i) => `<radialGradient id="l${i}" cx="${X(c.x)}" cy="${Y(c.y)}" r="${S * 12}" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#FFF9E0"/>
      <stop offset="0.1" stop-color="#FFE485"/>
      <stop offset="0.38" stop-color="#FFB53F"/>
      <stop offset="0.75" stop-color="#F07B2C"/>
      <stop offset="1" stop-color="#C9541F"/>
    </radialGradient>`,
  )
  .join('\n    ');
const lightSvg = vps.map((vp, i) => `<path d="${path(vp.pts)}" fill="url(#l${i})"/>`).join('\n    ');
const overlapSvg = vps
  .map((vp) => `<path d="${path(vp.pts)}" fill="#FFF0B0" opacity="0.28" style="mix-blend-mode:screen"/>`)
  .join('\n    ');

// --- Cameras: little dome cameras with a glowing lens. ------------------------------------------
const camera = (c: Pt) => {
  const x = X(c.x);
  const y = Y(c.y);
  return `<g transform="translate(${x} ${y}) scale(1.45) translate(${-x} ${-y})">
    <circle cx="${x}" cy="${y}" r="64" fill="url(#bloom)"/>
    <ellipse cx="${x}" cy="${y + 7}" rx="27" ry="11" fill="${OUT}" opacity="0.45"/>
    <ellipse cx="${x}" cy="${y + 2}" rx="25" ry="10" fill="#C9B48A" stroke="${OUT}" stroke-width="3"/>
    <path d="M${x - 21} ${y + 1} A21 21 0 0 1 ${x + 21} ${y + 1} Z" fill="#FFF4DC" stroke="${OUT}" stroke-width="3" stroke-linejoin="round"/>
    <circle cx="${x + 3}" cy="${y - 7}" r="9.5" fill="#1B2547" stroke="${OUT}" stroke-width="2.5"/>
    <circle cx="${x + 3}" cy="${y - 7}" r="5" fill="#FFC14D"/>
    <circle cx="${x + 1}" cy="${y - 9.5}" r="2.2" fill="#FFFFFF"/>
    <path d="M${x - 13} ${y - 9} A15 15 0 0 1 ${x - 4} ${y - 16}" fill="none" stroke="#FFFFFF" stroke-width="3" stroke-linecap="round" opacity="0.9"/>
  </g>`;
};

// --- Background sunburst and sparkles. --------------------------------------------------------
const CX = X(13);
const CY = Y(7);
const rays: string[] = [];
const N = 28;
for (let i = 0; i < N; i += 2) {
  const a0 = (i / N) * Math.PI * 2;
  const a1 = ((i + 1) / N) * Math.PI * 2;
  const R = 1600;
  rays.push(`M${CX} ${CY} L${(CX + Math.cos(a0) * R).toFixed(1)} ${(CY + Math.sin(a0) * R).toFixed(1)} L${(CX + Math.cos(a1) * R).toFixed(1)} ${(CY + Math.sin(a1) * R).toFixed(1)} Z`);
}
const sparkle = (x: number, y: number, r: number, c: string) =>
  `<path d="M${x} ${y - r} Q${x + r * 0.16} ${y - r * 0.16} ${x + r} ${y} Q${x + r * 0.16} ${y + r * 0.16} ${x} ${y + r} Q${x - r * 0.16} ${y + r * 0.16} ${x - r} ${y} Q${x - r * 0.16} ${y - r * 0.16} ${x} ${y - r} Z" fill="${c}"/>`;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <radialGradient id="bg" cx="${CX}" cy="${CY}" r="${W * 0.8}" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#2A3F7A"/>
      <stop offset="0.55" stop-color="#16244D"/>
      <stop offset="1" stop-color="#0A1230"/>
    </radialGradient>
    <radialGradient id="rayFade" cx="${CX}" cy="${CY}" r="${W * 0.75}" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#FFFFFF" stop-opacity="0.10"/>
      <stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="bloom">
      <stop offset="0" stop-color="#FFFBE6" stop-opacity="0.95"/>
      <stop offset="0.35" stop-color="#FFE08A" stop-opacity="0.45"/>
      <stop offset="1" stop-color="#FFC14D" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="wallFront" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#F1DDB4"/>
      <stop offset="1" stop-color="#D2B47F"/>
    </linearGradient>
    <linearGradient id="word" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FFF8E6"/>
      <stop offset="1" stop-color="#FFD98A"/>
    </linearGradient>
    <pattern id="hatch" width="16" height="16" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
      <rect width="16" height="16" fill="#22336A"/>
      <rect width="16" height="6" fill="#111B3D"/>
    </pattern>
    <filter id="soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="16"/></filter>
    <clipPath id="floor"><path d="${floorPath}" clip-rule="evenodd"/></clipPath>
    ${lightDefs}
  </defs>

  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  <path d="${rays.join(' ')}" fill="url(#rayFade)"/>
  ${sparkle(1405, 92, 22, '#FFE07A')}
  ${sparkle(1452, 150, 11, '#FFF4DC')}
  ${sparkle(718, 70, 13, '#FFF4DC')}
  ${sparkle(60, 560, 14, '#FFE07A')}

  <!-- building shadow -->
  <path d="${path(gallery.outer)}" fill="#030714" opacity="0.75" transform="translate(14 30)" filter="url(#soft)"/>
  <!-- outer plinth edge so the building reads as one sticker -->
  <path d="${path(gallery.outer)}" fill="none" stroke="${OUT}" stroke-width="${T * S + 16}" stroke-linejoin="round" transform="translate(0 ${-WALL_H / 2 + 4})"/>

  <!-- floor: dark hatch, then exact light -->
  <path d="${floorPath}" fill-rule="evenodd" fill="url(#hatch)"/>
  <g clip-path="url(#floor)">
    ${lightSvg}
    ${overlapSvg}
  </g>

  <!-- cameras sit on the floor, walls in front of them are drawn later -->
  ${cams.map(camera).join('\n  ')}

  <!-- tap ripple: placing one more camera -->
  <g>
    <circle cx="${X(tap.x)}" cy="${Y(tap.y)}" r="44" fill="none" stroke="#FFF4DC" stroke-width="3" opacity="0.3"/>
    <circle cx="${X(tap.x)}" cy="${Y(tap.y)}" r="30" fill="none" stroke="#FFF4DC" stroke-width="3.5" opacity="0.6"/>
    <circle cx="${X(tap.x)}" cy="${Y(tap.y)}" r="15" fill="#FFF4DC" stroke="${OUT}" stroke-width="3"/>
  </g>

  <!-- raised walls -->
  ${wallSvg}
  ${seamSvg}
  ${paintingSvg}

  <!-- wordmark: navy outline around a stacked amber extrusion, cream face -->
  <g transform="rotate(-4 340 260)" font-family="Rockwell, 'Iowan Old Style', serif" font-weight="800" font-size="160" letter-spacing="-3">
    <text x="${WX + 14}" y="${WY + 18}" fill="${OUT}" stroke="${OUT}" stroke-width="20" stroke-linejoin="round">Guards</text>
    <text x="${WX}" y="${WY}" fill="${OUT}" stroke="${OUT}" stroke-width="20" stroke-linejoin="round">Guards</text>
    ${Array.from({ length: 14 }, (_, k) => 14 - k).map((d) => `<text x="${WX + d}" y="${WY + d * 1.2}" fill="${d > 10 ? '#A9471A' : '#D9682A'}">Guards</text>`).join('\n    ')}
    <text x="${WX}" y="${WY}" fill="url(#word)" stroke="${OUT}" stroke-width="5" stroke-linejoin="round" paint-order="stroke">Guards</text>
  </g>
</svg>
`;

writeFileSync('assets/thumbnail.svg', svg);
writeFileSync(
  'assets/thumbnail.html',
  `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#0A1230}svg{display:block}</style>${svg}`,
);
console.log('ok');
