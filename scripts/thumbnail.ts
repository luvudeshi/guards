/**
 * Renders the project thumbnail (3:2) with the game's own visibility engine, so
 * every lit area and shadow is exact. Writes assets/thumbnail.svg + .html; the
 * PNG is made with headless Chrome (see README).
 *
 *   node scripts/thumbnail.ts
 */
import { writeFileSync } from 'node:fs';
import {
  type Pt,
  buildSamples,
  coverageFromMasks,
  displayPercent,
  galleryFromJson,
  normalizeGallery,
  pointInGallery,
  validateGallery,
  visibilityPolygon,
  visibleMask,
  visContains,
} from '../src/geometry/index.ts';

const W = 1500;
const H = 1000;
const S = 48; // px per unit
const OX = 650;
const OY = 212;

// A small museum: main hall, east wing, south gallery, south-east room.
const gallery = normalizeGallery(
  galleryFromJson({
    outer: [
      [0, 0], [8, 0], [8, 2], [10, 2], [10, 0], [16, 0], [16, 5], [14, 5], [14, 7], [16, 7],
      [16, 12], [8, 12], [8, 7], [12, 7], [12, 5], [10, 5], [10, 4], [8, 4], [8, 6], [4, 6],
      [4, 8], [5, 8], [5, 12], [0, 12], [0, 8], [2, 8], [2, 6], [0, 6],
    ],
    holes: [
      [[5, 2], [6, 2], [6, 3], [5, 3]],
      [[12.5, 9], [13.5, 9], [13.5, 10], [12.5, 10]],
    ],
  }),
);
const problems = validateGallery(gallery);
if (problems.length) throw new Error(problems.join('; '));

const cams: Pt[] = [
  { x: 1.3, y: 1.1 },
  { x: 9.2, y: 10.6 },
];
const tap: Pt = { x: 13.6, y: 2.4 };
for (const c of [...cams, tap]) if (!pointInGallery(c, gallery, 0.12)) throw new Error(`camera outside ${c.x},${c.y}`);

const vps = cams.map((c) => visibilityPolygon(gallery, c));
const samples = buildSamples(gallery);
const pct = displayPercent(coverageFromMasks(vps.map((vp) => visibleMask(vp, samples)), samples));

const X = (x: number) => +(OX + x * S).toFixed(2);
const Y = (y: number) => +(OY + y * S).toFixed(2);
const path = (ring: Pt[]) => `M${ring.map((p) => `${X(p.x)} ${Y(p.y)}`).join(' L')} Z`;
const floorPath = [gallery.outer, ...gallery.holes].map(path).join(' ');

const lit = (p: Pt) => vps.some((vp) => visContains(vp, p));

// Framed paintings hung just inside the walls: [x1, y1, x2, y2] in units.
const PAINT = ['#8A3A34', '#B8914A', '#3E7A72', '#3A568F', '#7C8F5C', '#94627E'];
const paintings: [number, number, number, number][] = [
  [2.6, 0.16, 4.2, 0.42],
  [6.2, 0.16, 7.3, 0.42],
  [11.0, 0.16, 12.6, 0.42],
  [14.0, 0.16, 15.3, 0.42],
  [15.58, 1.4, 15.84, 3.2],
  [0.16, 9.0, 0.42, 10.8],
  [9.4, 11.58, 11.2, 11.84],
  [13.2, 11.58, 14.9, 11.84],
  [1.4, 11.58, 3.6, 11.84],
];
const paintingSvg = paintings
  .map(([x1, y1, x2, y2], i) => {
    const c = { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
    const dim = lit(c) ? '' : ' opacity="0.38"';
    return `<g${dim}><rect x="${X(x1) - 3}" y="${Y(y1) - 3}" width="${(x2 - x1) * S + 6}" height="${(y2 - y1) * S + 6}" rx="2" fill="#C9A76A"/>` +
      `<rect x="${X(x1)}" y="${Y(y1)}" width="${(x2 - x1) * S}" height="${(y2 - y1) * S}" fill="${PAINT[i % PAINT.length]}"/></g>`;
  })
  .join('\n    ');

const lightDefs = cams
  .map(
    (c, i) => `<radialGradient id="l${i}" cx="${X(c.x)}" cy="${Y(c.y)}" r="${S * 11}" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#FFE6B8"/>
      <stop offset="0.18" stop-color="#FFC273"/>
      <stop offset="0.55" stop-color="#E0924D"/>
      <stop offset="1" stop-color="#8E5634"/>
    </radialGradient>`,
  )
  .join('\n    ');
const lightSvg = vps.map((vp, i) => `<path d="${path(vp.pts)}" fill="url(#l${i})"/>`).join('\n    ');
const overlapSvg = vps
  .map((vp) => `<path d="${path(vp.pts)}" fill="#FFD9A0" opacity="0.22" style="mix-blend-mode:screen"/>`)
  .join('\n    ');

const camera = (c: Pt, r = 21) => `<g>
      <circle cx="${X(c.x)}" cy="${Y(c.y) + 5}" r="${r + 2}" fill="#050A16" opacity="0.55"/>
      <circle cx="${X(c.x)}" cy="${Y(c.y)}" r="${r}" fill="#EFE4CC"/>
      <circle cx="${X(c.x)}" cy="${Y(c.y)}" r="${r * 0.62}" fill="#1A2540"/>
      <circle cx="${X(c.x)}" cy="${Y(c.y)}" r="${r * 0.3}" fill="#FFB65C"/>
      <circle cx="${X(c.x) - r * 0.1}" cy="${Y(c.y) - r * 0.12}" r="${r * 0.1}" fill="#FFF3DC"/>
    </g>`;

// Pips: two cameras used, par 3.
const pip = (x: number, y: number, on: boolean) =>
  on
    ? `<circle cx="${x}" cy="${y}" r="15" fill="#EFE4CC"/><circle cx="${x}" cy="${y}" r="9" fill="#1A2540"/><circle cx="${x}" cy="${y}" r="4.5" fill="#FFB65C"/>`
    : `<circle cx="${x}" cy="${y}" r="13.5" fill="none" stroke="#EFE4CC" stroke-width="3" stroke-dasharray="5 4.4" opacity="0.7"/>`;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <radialGradient id="bg" cx="${W * 0.62}" cy="${H * 0.5}" r="${W * 0.75}" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#15223F"/>
      <stop offset="1" stop-color="#080F1F"/>
    </radialGradient>
    <pattern id="hatch" width="18" height="18" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
      <rect width="18" height="18" fill="#14223D"/>
      <rect width="18" height="6.5" fill="#060C1B"/>
    </pattern>
    <filter id="soft" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="14"/>
    </filter>
    <clipPath id="floor"><path d="${floorPath}" clip-rule="evenodd"/></clipPath>
    ${lightDefs}
  </defs>

  <rect width="${W}" height="${H}" fill="url(#bg)"/>

  <!-- floor plan shadow, then floor -->
  <path d="${floorPath}" fill-rule="evenodd" fill="#02050D" opacity="0.7" transform="translate(0 18)" filter="url(#soft)"/>
  <path d="${floorPath}" fill-rule="evenodd" fill="url(#hatch)"/>

  <!-- light: exact visibility polygons from the game's geometry engine -->
  <g clip-path="url(#floor)">
    ${lightSvg}
    ${overlapSvg}
  </g>

  <!-- paintings -->
  <g>
    ${paintingSvg}
  </g>

  <!-- walls: a darker extrusion under the cream line gives the clip-art depth -->
  <path d="${floorPath}" fill="none" stroke="#8C7C5E" stroke-width="15" stroke-linejoin="round" stroke-linecap="round" transform="translate(0 6)"/>
  <path d="${floorPath}" fill="none" stroke="#EFE4CC" stroke-width="15" stroke-linejoin="round" stroke-linecap="round"/>
  ${gallery.holes.map((h) => `<path d="${path(h)}" fill="#1E2C4B"/>`).join('\n  ')}

  <!-- cameras -->
  ${cams.map((c) => camera(c)).join('\n  ')}

  <!-- a camera being placed in the dark wing -->
  <g>
    <circle cx="${X(tap.x)}" cy="${Y(tap.y)}" r="58" fill="none" stroke="#EFE4CC" stroke-width="2.5" opacity="0.22"/>
    <circle cx="${X(tap.x)}" cy="${Y(tap.y)}" r="40" fill="none" stroke="#EFE4CC" stroke-width="3" opacity="0.45"/>
    <circle cx="${X(tap.x)}" cy="${Y(tap.y)}" r="21" fill="#0C1426" stroke="#EFE4CC" stroke-width="3.5" stroke-dasharray="7 5.5"/>
    <circle cx="${X(tap.x)}" cy="${Y(tap.y)}" r="5" fill="#EFE4CC"/>
  </g>

  <!-- wordmark and copy -->
  <g font-family="'Iowan Old Style', 'Charter', Georgia, serif" fill="#EFE4CC">
    <text x="86" y="332" font-size="148" font-weight="700" letter-spacing="-2">Guards</text>
  </g>
  <g font-family="'Avenir Next', Avenir, 'Helvetica Neue', sans-serif" font-weight="500" fill="#C9BA9C" font-size="33">
    <text x="92" y="404">Light every corner of the</text>
    <text x="92" y="446">museum with the fewest</text>
    <text x="92" y="488">cameras you can.</text>
  </g>

  <g transform="translate(92 572)">
    ${pip(15, 0, true)}${pip(55, 0, true)}${pip(95, 0, false)}
    <text x="130" y="11" font-family="'Avenir Next', Avenir, sans-serif" font-weight="600" font-size="30" fill="#EFE4CC">par 3</text>
  </g>
  <g transform="translate(92 630)">
    <rect width="360" height="14" rx="7" fill="#1C2A4A"/>
    <rect width="${(360 * pct) / 100}" height="14" rx="7" fill="#FFB65C"/>
    <text y="58" font-family="'Avenir Next', Avenir, sans-serif" font-weight="600" font-size="30" fill="#FFB65C">${pct}% lit</text>
  </g>

  <text x="92" y="788" font-family="'Avenir Next', Avenir, sans-serif" font-weight="500" font-size="25" fill="#7F8DAD">A new gallery every day on Reddit</text>
</svg>
`;

writeFileSync('assets/thumbnail.svg', svg);
writeFileSync(
  'assets/thumbnail.html',
  `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#080F1F}svg{display:block}</style>${svg}`,
);
console.log(`coverage ${pct}%`);
