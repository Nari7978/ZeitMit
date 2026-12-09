// Draws the website's illustrated people (head-and-shoulders portraits in the site's sticker style: flat brand colours,
// bold ink outlines) as SVG files. Usage (in website/): node tools/people.cjs src/assets/people
const fs = require('fs');
const path = require('path');
const out = process.argv[2];
if (out) fs.mkdirSync(out, { recursive: true });

const INK = '#111';
const SW = 11; // outline width in a 400×400 picture
const C = { pink: '#FF4F8B', violet: '#7B5CFF', mint: '#2ED19A', amber: '#E99A24', sun: '#FFE94D', blush: '#FFD6E5', lilac: '#E6DEFF', mints: '#C8F3E2', butter: '#FFF4B8', cream: '#FFF8D6', rose: '#B0124E' };
const ol = (fill, extra = '') => `fill="${fill}" stroke="${INK}" stroke-width="${SW}" stroke-linejoin="round" stroke-linecap="round"${extra}`;
const line = (w = SW, color = INK) => `fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;

// Hair: what goes behind the head (back) and over it (front)
const HAIR = {
  long: {
    back: (h) => `<path d="M106 200C98 118 140 76 200 76C262 76 304 118 296 200C292 262 306 318 320 358C272 380 128 380 80 358C94 318 108 262 106 200Z" ${ol(h)}/>`,
    front: (h) => `<path d="M112 216C100 128 146 80 204 80C262 80 302 128 290 214C284 170 266 140 238 126C214 152 170 164 128 160C120 176 114 196 112 216Z" ${ol(h)}/>`,
  },
  straight: {
    back: (h) => `<path d="M108 196C100 116 142 78 200 78C258 78 300 116 292 196L300 352C256 370 144 370 100 352Z" ${ol(h)}/>`,
    front: (h) => `<path d="M112 222C104 134 146 82 200 82C254 82 296 134 288 222C282 164 254 124 200 114C146 124 118 164 112 222Z" ${ol(h)}/>`,
  },
  bob: {
    back: (h) => `<path d="M102 190C98 112 142 78 200 78C258 78 302 112 298 190L302 276C302 290 292 298 278 296L122 296C108 298 98 290 98 276Z" ${ol(h)}/>`,
    front: (h) => `<path d="M110 200C104 124 146 86 200 86C254 86 296 124 290 200L290 162C252 146 148 146 110 162Z" ${ol(h)}/>`,
  },
  short: {
    front: (h) => `<path d="M116 192C104 118 148 80 206 80C264 80 300 118 286 190C278 160 264 146 242 140C216 156 168 158 134 146C124 158 118 174 116 192Z" ${ol(h)}/>`,
  },
  buzz: {
    front: (h) => `<path d="M120 176C116 120 154 92 200 92C246 92 284 120 280 176C268 142 236 128 200 128C164 128 132 142 120 176Z" ${ol(h)}/>`,
  },
  bun: {
    back: (h) => `<circle cx="200" cy="78" r="36" ${ol(h)}/>`,
    front: (h) => `<path d="M114 196C106 122 148 86 200 86C252 86 294 122 286 196C276 152 246 128 200 128C154 128 124 152 114 196Z" ${ol(h)}/>`,
  },
  afro: {
    // Overlapping round curls: outlined first, then filled again on top so only the outer edge shows.
    back: (h) => {
      const cs = [[112, 214, 40], [104, 160, 44], [128, 112, 46], [172, 84, 48], [228, 84, 48], [272, 112, 46], [296, 160, 44], [288, 214, 40]];
      return cs.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" ${ol(h)}/>`).join('')
        + cs.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r - SW / 2}" fill="${h}"/>`).join('')
        + `<ellipse cx="200" cy="160" rx="96" ry="80" fill="${h}"/>`;
    },
    front: (h) => `<path d="M122 178C128 132 160 114 200 114C240 114 272 132 278 178C258 150 232 142 200 142C168 142 142 150 122 178Z" fill="${h}"/>`,
  },
  curly: {
    front: (h) => {
      const cs = [[126, 170, 30], [140, 126, 32], [176, 100, 34], [222, 100, 34], [260, 126, 32], [274, 170, 30]];
      return cs.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" ${ol(h)}/>`).join('')
        + cs.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r - SW / 2}" fill="${h}"/>`).join('')
        + `<path d="M124 168C130 130 160 112 200 112C240 112 270 130 276 168Z" fill="${h}"/>`;
    },
  },
  scarf: {
    back: (h) => `<path d="M92 222C84 122 138 72 200 72C262 72 316 122 308 222C304 282 332 330 352 380L48 380C68 330 96 282 92 222Z" ${ol(h)}/>`,
    // The scarf's edge around the face: a ring (outer shape minus the face)
    front: (h) => `<path fill-rule="evenodd" d="M104 214C98 128 146 86 200 86C254 86 302 128 296 214C292 272 250 304 200 304C150 304 108 272 104 214Z M200 112C152 112 126 148 126 196C126 250 158 286 200 286C242 286 274 250 274 196C274 148 248 112 200 112Z" ${ol(h)}/>`,
  },
};

function figure(p) {
  const s = [];
  const hair = HAIR[p.hair];
  if (hair.back) s.push(hair.back(p.hairColor));
  // Body and neck
  s.push(`<path d="M36 404C40 338 98 308 200 308C302 308 360 338 364 404Z" ${ol(p.top)}/>`);
  if (p.collar) s.push(`<path d="M150 314L200 366L250 314" ${line(9)}/>`);
  s.push(`<path d="M170 248L170 318Q200 346 230 318L230 248Z" ${ol(p.skin)}/>`);
  // Ears, head
  if (p.hair !== 'scarf') s.push(`<ellipse cx="120" cy="204" rx="17" ry="23" ${ol(p.skin)}/><ellipse cx="280" cy="204" rx="17" ry="23" ${ol(p.skin)}/>`);
  s.push(`<ellipse cx="200" cy="192" rx="82" ry="96" ${ol(p.skin)}/>`);
  if (p.earrings) s.push(`<circle cx="118" cy="244" r="12" stroke-width="8" ${ol(p.earrings, '').replace(`stroke-width="${SW}" `, '')}/><circle cx="282" cy="244" r="12" stroke-width="8" ${ol(p.earrings, '').replace(`stroke-width="${SW}" `, '')}/>`);
  // Beard (under the mouth)
  if (p.beard) s.push(`<path d="M126 214C128 270 162 302 200 302C238 302 272 270 274 214C262 248 240 258 222 254C214 246 186 246 178 254C160 258 138 248 126 214Z" ${ol(p.beard)}/>`);
  // Face
  const ey = 196;
  if (p.eyes === 'happy') s.push(`<path d="M160 ${ey + 4}Q172 ${ey - 10} 184 ${ey + 4}M216 ${ey + 4}Q228 ${ey - 10} 240 ${ey + 4}" ${line(9)}/>`);
  else s.push(`<ellipse cx="172" cy="${ey}" rx="8" ry="10" fill="${INK}"/><ellipse cx="228" cy="${ey}" rx="8" ry="10" fill="${INK}"/>`);
  const by = p.hair === 'bob' ? 176 : 170;
  s.push(`<path d="M154 ${by + 2}Q170 ${by - 8} 186 ${by}M214 ${by}Q230 ${by - 8} 246 ${by + 2}" ${line(8)}/>`);
  s.push(`<path d="M199 204Q189 226 204 230" ${line(7)}/>`);
  if (p.freckles) s.push([[156, 226], [166, 234], [150, 236], [244, 226], [234, 234], [250, 236]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.2" fill="#9A5B33"/>`).join(''));
  s.push(`<circle cx="152" cy="232" r="14" fill="${C.pink}" opacity=".28"/><circle cx="248" cy="232" r="14" fill="${C.pink}" opacity=".28"/>`);
  if (p.mouth === 'grin') s.push(`<path d="M174 246Q200 252 226 246Q222 276 200 276Q178 276 174 246Z" ${ol('#fff', '')}/>`);
  else s.push(`<path d="M178 250Q200 268 222 250" ${line(8)}/>`);
  if (p.mustache) s.push(`<path d="M172 244Q186 232 200 240Q214 232 228 244Q214 250 200 246Q186 250 172 244Z" ${ol(p.mustache)}/>`);
  if (p.stud) s.push(`<circle cx="212" cy="224" r="4.5" fill="${p.stud}" stroke="${INK}" stroke-width="3"/>`);
  if (hair.front) s.push(hair.front(p.hairColor));
  if (p.glasses) s.push(`<rect x="146" y="176" width="52" height="42" rx="16" fill="#fff" fill-opacity=".25" stroke="${INK}" stroke-width="8"/><rect x="202" y="176" width="52" height="42" rx="16" fill="#fff" fill-opacity=".25" stroke="${INK}" stroke-width="8"/><path d="M198 194L202 194" ${line(8)}/>`);
  return s.join('');
}
function person(p) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="22 34 356 356"><rect x="0" y="0" width="400" height="400" fill="${p.bg}"/>${figure(p)}</svg>\n`;
}

const PEOPLE = [
  { id: 'lena', label: 'Illustration: Lena', skin: '#F2C7A5', hair: 'long', hairColor: '#B5652E', top: C.pink, bg: C.blush, earrings: C.sun, mouth: 'grin', freckles: true },
  { id: 'yuki', label: 'Illustration: Yuki', skin: '#F3D6BC', hair: 'bob', hairColor: '#1E1A1A', top: C.mint, bg: C.mints, glasses: true, eyes: 'happy' },
  { id: 'kai', label: 'Illustration: Kai', skin: '#E0AC85', hair: 'short', hairColor: '#3A2416', top: C.amber, bg: C.butter, collar: true },
  { id: 'amara', label: 'Illustration: Amara', skin: '#7A4A2C', hair: 'afro', hairColor: '#1A1110', top: C.violet, bg: C.lilac, earrings: C.sun, mouth: 'grin' },
  { id: 'jonas', label: 'Illustration: Jonas', skin: '#F5D6C0', hair: 'short', hairColor: '#E2B856', top: C.violet, bg: C.mints, beard: '#D9A944' },
  { id: 'noah', label: 'Illustration: Noah', skin: '#A8714A', hair: 'buzz', hairColor: '#1A1110', top: C.mint, bg: C.blush, beard: '#1A1110', eyes: 'happy' },
  { id: 'sofia', label: 'Illustration: Sofia', skin: '#F0C29E', hair: 'bun', hairColor: '#5A3420', top: C.violet, bg: C.butter, earrings: C.mint, mouth: 'grin' },
  { id: 'leyla', label: 'Illustration: Leyla', skin: '#D9A07A', hair: 'scarf', hairColor: C.rose, top: C.pink, bg: C.lilac, eyes: 'happy' },
  { id: 'priya', label: 'Illustration: Priya', skin: '#B97F55', hair: 'straight', hairColor: '#1A1110', top: C.amber, bg: C.mints, stud: C.sun },
  { id: 'helga', label: 'Illustration: Helga', skin: '#F4D9C8', hair: 'bob', hairColor: '#D0CCC6', top: C.pink, bg: C.lilac, glasses: true, mouth: 'grin' },
  { id: 'mehmet', label: 'Illustration: Mehmet', skin: '#5C3820', hair: 'curly', hairColor: '#1A1110', top: C.amber, bg: C.blush, mustache: '#1A1110', collar: true },
];

module.exports = { figure, PEOPLE, C, INK, SW, ol, line };
if (require.main === module) {
  for (const p of PEOPLE) fs.writeFileSync(path.join(out, `${p.id}.svg`), person(p));
  console.log(`${PEOPLE.length} people → ${out}`);
}
