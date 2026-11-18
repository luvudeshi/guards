/**
 * The "Guards" wordmark (same treatment as the thumbnail), baked to a transparent
 * PNG so the game never depends on the slab face being installed.
 *
 *   node scripts/wordmark.ts
 *   "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --hide-scrollbars \
 *     --default-background-color=00000000 --window-size=680,220 --force-device-scale-factor=1 \
 *     --screenshot="$PWD/src/client/assets/wordmark.png" "file://$PWD/assets/wordmark.html"
 */
import { writeFileSync } from 'node:fs';

const W = 680;
const H = 220;
const OUT = '#0A1124';
const WX = 44;
const WY = 166;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="word" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FFF8E6"/>
      <stop offset="1" stop-color="#FFD98A"/>
    </linearGradient>
  </defs>
  <g transform="rotate(-4 ${W / 2} ${H / 2})" font-family="Rockwell, serif" font-weight="800" font-size="160" letter-spacing="-3">
    <text x="${WX + 14}" y="${WY + 18}" fill="${OUT}" stroke="${OUT}" stroke-width="20" stroke-linejoin="round">Guards</text>
    <text x="${WX}" y="${WY}" fill="${OUT}" stroke="${OUT}" stroke-width="20" stroke-linejoin="round">Guards</text>
    ${Array.from({ length: 14 }, (_, k) => 14 - k).map((d) => `<text x="${WX + d}" y="${WY + d * 1.2}" fill="${d > 10 ? '#A9471A' : '#D9682A'}">Guards</text>`).join('\n    ')}
    <text x="${WX}" y="${WY}" fill="url(#word)" stroke="${OUT}" stroke-width="5" stroke-linejoin="round" paint-order="stroke">Guards</text>
  </g>
</svg>
`;

writeFileSync(
  'assets/wordmark.html',
  `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:transparent}svg{display:block}</style>${svg}`,
);
console.log('ok');
