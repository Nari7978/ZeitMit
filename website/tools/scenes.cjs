// Draws the website's scene illustrations (same style as people.js): Berlin over the Spree, two friends at a café,
// the team at work, and Lena at a café window for the app mock-up. Usage (in website/): node tools/scenes.cjs src/assets/scenes
const fs = require('fs');
const path = require('path');
const { figure, PEOPLE, C, INK, SW, ol, line } = require('./people.cjs');
const out = process.argv[2];
fs.mkdirSync(out, { recursive: true });
const who = (id) => PEOPLE.find((p) => p.id === id);
const place = (id, x, y, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})">${figure(who(id))}</g>`;
const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>\n`;

const cloud = (x, y, s = 1) => `<path transform="translate(${x} ${y}) scale(${s})" d="M0 40C0 22 16 12 30 16C36 2 56 -4 70 6C80 -4 104 0 106 20C122 20 130 32 126 44C124 52 116 56 108 56L12 56C4 56 0 50 0 40Z" ${ol('#fff')}/>`;
const steam = (x, y) => `<path d="M${x} ${y}C${x - 10} ${y - 14} ${x + 10} ${y - 24} ${x} ${y - 38}M${x + 18} ${y}C${x + 8} ${y - 14} ${x + 28} ${y - 24} ${x + 18} ${y - 38}" ${line(7)} opacity=".55"/>`;
const cup = (x, y, color) => `<ellipse cx="${x}" cy="${y + 52}" rx="58" ry="12" ${ol('#fff')}/>`
  + `<path d="M${x - 40} ${y}L${x - 34} ${y + 44}Q${x} ${y + 58} ${x + 34} ${y + 44}L${x + 40} ${y}Z" ${ol(color)}/>`
  + `<path d="M${x + 38} ${y + 10}C${x + 64} ${y + 8} ${x + 64} ${y + 36} ${x + 34} ${y + 36}" ${line(9)}/>`
  + `<ellipse cx="${x}" cy="${y}" rx="40" ry="9" ${ol('#7A4A2C')}/>`;

// Berlin: the TV tower, the Brandenburg Gate and the Spree (16:10)
function berlin() {
  const b = [];
  b.push(`<rect width="800" height="500" fill="${C.mints}"/>`);
  b.push(`<circle cx="660" cy="96" r="48" ${ol(C.sun)}/>`);
  b.push(cloud(80, 70, 1), cloud(470, 120, 0.8));
  // Houses
  const houses = [[20, 290, 110, 110, C.blush], [120, 250, 90, 150, C.butter], [520, 270, 100, 130, C.lilac], [700, 240, 110, 160, C.blush]];
  for (const [x, y, w, h, c] of houses) {
    b.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" ${ol(c)}/>`);
    for (let wy = y + 22; wy < y + h - 30; wy += 34) for (let wx = x + 16; wx < x + w - 24; wx += 28) b.push(`<rect x="${wx}" y="${wy}" width="14" height="18" rx="3" fill="${INK}" opacity=".75"/>`);
  }
  // TV tower
  b.push(`<path d="M258 40L262 40L262 112L258 112Z" ${ol('#fff')}/>`);
  b.push(`<path d="M253 72L267 72M253 92L267 92" ${line(7, '#D9435F')}/>`);
  b.push(`<path d="M246 170L274 170L284 400L236 400Z" ${ol(C.cream)}/>`);
  b.push(`<circle cx="260" cy="150" r="44" ${ol(C.lilac)}/>`);
  b.push(`<path d="M218 140Q260 156 302 140" ${line(7)}/>`);
  b.push(`<rect x="246" y="104" width="28" height="12" rx="3" ${ol('#fff')}/>`);
  b.push(`<rect x="240" y="196" width="40" height="14" rx="4" ${ol('#fff')}/>`);
  // Brandenburg Gate
  b.push(`<rect x="330" y="236" width="190" height="34" ${ol(C.cream)}/>`);
  b.push(`<rect x="398" y="208" width="54" height="28" ${ol(C.amber)}/>`);
  for (let i = 0; i < 6; i++) b.push(`<rect x="${340 + i * 33}" y="270" width="16" height="122" ${ol(C.cream)}/>`);
  b.push(`<rect x="322" y="388" width="206" height="18" ${ol(C.cream)}/>`);
  // Trees
  for (const [x, r] of [[150, 40], [600, 34]]) b.push(`<rect x="${x - 6}" y="${370 - r}" width="12" height="${r + 30}" ${ol('#7A4A2C')}/><circle cx="${x}" cy="${360 - r}" r="${r}" ${ol(C.mint)}/>`);
  // The Spree
  b.push(`<path d="M-10 400L810 400L810 510L-10 510Z" ${ol(C.violet)}/>`);
  for (const [x, y] of [[60, 432], [250, 460], [470, 430], [650, 466], [720, 424], [140, 482]]) b.push(`<path d="M${x} ${y}q15 -12 30 0t30 0" ${line(7, '#fff')} opacity=".8"/>`);
  // Boat
  b.push(`<path d="M520 436L640 436L622 466L540 466Z" ${ol(C.pink)}/><rect x="548" y="412" width="60" height="24" rx="6" ${ol('#fff')}/>`);
  return svg(800, 500, b.join(''));
}

// Two friends at a café table (4:3)
function cafe() {
  const b = [];
  b.push(`<rect width="800" height="600" fill="${C.butter}"/>`);
  b.push(`<rect x="70" y="60" width="250" height="230" rx="18" ${ol(C.mints)}/><path d="M195 60L195 290M70 175L320 175" ${line(9)}/>`);
  b.push(cloud(110, 90, 0.7));
  b.push(`<path d="M410 0L410 40" ${line(7)}/><path d="M378 82Q410 26 442 82Z" ${ol(C.pink)}/>`);
  b.push(`<rect x="700" y="170" width="64" height="72" rx="10" ${ol(C.amber)}/><path d="M732 170C720 126 696 116 686 92M732 170C736 128 754 116 770 104M732 170C734 136 732 112 734 82" ${line(9, '#12704E')}/>`);
  b.push(place('lena', 70, 66, 1), place('amara', 390, 66, 1));
  b.push(`<rect x="-10" y="470" width="820" height="140" ${ol(C.amber)}/><path d="M-10 500L810 500" ${line(7)} opacity=".35"/>`);
  b.push(cup(200, 440, C.pink), steam(190, 420), cup(612, 440, C.mint), steam(602, 420));
  b.push(`<ellipse cx="400" cy="486" rx="70" ry="14" ${ol('#fff')}/><path d="M352 476Q400 420 448 476Q400 490 352 476Z" ${ol('#E2B856')}/><path d="M384 446L392 480M408 446L404 480" ${line(6)} opacity=".5"/>`);
  return svg(800, 600, b.join(''));
}

// The team at work (16:10)
function team() {
  const b = [];
  b.push(`<rect width="800" height="500" fill="${C.lilac}"/>`);
  const notes = [[60, 50, C.blush, -4], [140, 70, C.sun, 3], [90, 140, C.mints, 2], [620, 46, C.mints, -3], [700, 80, C.blush, 4]];
  for (const [x, y, c, r] of notes) b.push(`<g transform="rotate(${r} ${x + 34} ${y + 34})"><rect x="${x}" y="${y}" width="68" height="68" ${ol(c)}/><path d="M${x + 14} ${y + 24}L${x + 54} ${y + 24}M${x + 14} ${y + 40}L${x + 44} ${y + 40}" ${line(6)} opacity=".6"/></g>`);
  b.push(place('kai', 50, 96, 0.82), place('priya', 238, 80, 0.82), place('jonas', 426, 96, 0.82));
  b.push(`<rect x="-10" y="390" width="820" height="120" ${ol(C.cream)}/>`);
  for (const x of [139, 327, 515]) b.push(`<path d="M${x} 300L${x + 150} 300L${x + 160} 396L${x - 10} 396Z" ${ol('#E9E6F2')}/><circle cx="${x + 75}" cy="346" r="12" ${ol(C.pink)}/>`);
  b.push(`<path d="M712 336L752 336L747 392L717 392Z" ${ol(C.pink)}/><path d="M752 348C770 348 770 374 750 374" ${line(8)}/>`);
  b.push(`<rect x="24" y="330" width="58" height="62" rx="10" ${ol(C.amber)}/><path d="M53 330C44 292 28 282 18 264M53 330C58 292 74 280 86 270M53 330C54 298 52 278 54 250" ${line(9, '#12704E')}/>`);
  return svg(800, 500, b.join(''));
}

// Lena at a café window, for the profile card in the app mock-up (3:2)
function lenaCafe() {
  const b = [];
  b.push(`<rect width="600" height="400" fill="${C.blush}"/>`);
  b.push(`<rect x="40" y="40" width="170" height="200" rx="16" ${ol(C.mints)}/><path d="M125 40L125 240M40 140L210 140" ${line(9)}/>`);
  b.push(cloud(60, 70, 0.55));
  b.push(`<rect x="512" y="150" width="56" height="64" rx="10" ${ol(C.amber)}/><path d="M540 150C530 112 510 104 500 84M540 150C544 114 560 104 574 94M540 150C542 120 540 100 542 72" ${line(9, '#12704E')}/>`);
  b.push(place('lena', 120, 30, 0.95));
  b.push(`<rect x="-10" y="350" width="620" height="60" ${ol(C.amber)}/>`);
  b.push(cup(500, 306, C.mint), steam(490, 286));
  return svg(600, 400, b.join(''));
}

const files = { 'berlin.svg': berlin(), 'cafe.svg': cafe(), 'team.svg': team(), 'lena-cafe.svg': lenaCafe() };
for (const [f, s] of Object.entries(files)) fs.writeFileSync(path.join(out, f), s);
console.log(`${Object.keys(files).length} scenes → ${out}`);
