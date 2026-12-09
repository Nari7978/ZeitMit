// Builds the ZeitMit website: src/ → dist/. No dependencies: `node build.mjs`.
// German pages live at /, English ones at /en/. Texts: src/text/<page>.json ({ key: { en, de } });
// company details, e-mail addresses and links: src/site.json. How to edit: README.md.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(ROOT, 'src');
const OUT = path.resolve(ROOT, process.env.OUT_DIR || 'dist');
const LANGS = ['de', 'en'];
const read = (p) => fs.readFileSync(path.join(SRC, p), 'utf8');
const json = (p) => JSON.parse(read(p));

const site = json('site.json');
if (process.env.ZEITMIT_API) site.api = process.env.ZEITMIT_API;
if (process.env.SITE_URL) site.url = process.env.SITE_URL;
site.url = site.url.replace(/\/$/, '');
const pages = json('pages.json');
const byId = Object.fromEntries(pages.map((p) => [p.id, p]));
const layout = read('layout.html');
const layoutText = json('text/layout.json');
const version = Date.now().toString(36);
const year = new Date().getFullYear();

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const get = (obj, dotted) => dotted.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
const filled = (v) => (Array.isArray(v) ? v.some(filled) : v && typeof v === 'object' ? Object.values(v).some(filled) : !!(v && String(v).trim()));
const pathOf = (page, lang) => page.paths[lang];
const urlOf = (page, lang) => site.url + pathOf(page, lang).replace(/index\.html$/, '');

/**
 * The template language, kept tiny:
 *   {{k12}} {{l.k12}} {{name}}  a text (page, layout) in this page's language, escaped
 *   {{t:English|Deutsch}}       an inline text in both languages
 *   {{link:id}} {{link:id#x}}   a page's address in this language; {{alt:en}} this page in the other one
 *   {{site:path}}               a value from site.json; {{#if site:path}}…{{else}}…{{/if}} when it's filled in
 *   {{#if lang:de}} {{#if page:home}} {{#if !…}} other conditions; {{{name}}} a ready HTML piece
 */
function render(tpl, ctx) {
  const cond = (c) => {
    if (c.startsWith('!')) return !cond(c.slice(1));
    const [kind, arg] = c.split(':');
    if (kind === 'site') return filled(get(site, arg));
    if (kind === 'lang') return ctx.lang === arg;
    if (kind === 'page') return ctx.page.id === arg;
    throw new Error(`Unknown condition "${c}" in ${ctx.page.id}`);
  };
  const IF = /\{\{#if ([^}]+)\}\}((?:(?!\{\{#if )[\s\S])*?)\{\{\/if\}\}/;
  for (let m; (m = tpl.match(IF));) {
    const [yes, no = ''] = m[2].split('{{else}}');
    tpl = tpl.slice(0, m.index) + (cond(m[1].trim()) ? yes : no) + tpl.slice(m.index + m[0].length);
  }
  tpl = tpl.replace(/\{\{\{(\w+)\}\}\}/g, (_, name) => {
    if (!(name in ctx.raw)) throw new Error(`Unknown piece {{{${name}}}} in ${ctx.page.id}`);
    return ctx.raw[name];
  });
  return tpl.replace(/\{\{([^{}]+)\}\}/g, (_, tok) => {
    tok = tok.trim();
    if (tok.startsWith('t:')) {
      const [en, de] = tok.slice(2).split('|');
      if (de === undefined) throw new Error(`{{t:…}} needs both languages: ${tok}`);
      return esc(ctx.lang === 'de' ? de : en);
    }
    const [kind, arg] = tok.split(/:(.*)/s);
    if (kind === 'link') {
      const [id, hash] = arg.split('#');
      if (!byId[id]) throw new Error(`Unknown page "${id}" in a link in ${ctx.page.id}`);
      return pathOf(byId[id], ctx.lang).replace(/index\.html$/, '') + (hash ? `#${hash}` : '');
    }
    if (kind === 'alt') return pathOf(ctx.page, arg).replace(/index\.html$/, '');
    if (kind === 'abs') return urlOf(ctx.page, arg);
    if (kind === 'on') return ctx.lang === arg ? 'on' : '';
    if (kind === 'cur') return ctx.lang === arg ? 'aria-current="true"' : '';
    if (kind === 'nav') return ctx.page.nav === arg || ctx.page.id === arg ? 'on' : '';
    if (kind === 'navcur') return ctx.page.nav === arg || ctx.page.id === arg ? 'aria-current="page"' : '';
    if (kind === 'site') return esc(get(site, arg) ?? '');
    if (kind === 'words') {
      const words = ctx.texts.words?.[ctx.lang] ?? [];
      return arg === 'json' ? esc(JSON.stringify(words)) : esc(words[+arg] ?? '');
    }
    if (tok in ctx.vars) return esc(ctx.vars[tok]);
    const text = tok.startsWith('l.') ? layoutText[tok.slice(2)] : ctx.texts[tok];
    if (!text) throw new Error(`Unknown text {{${tok}}} in ${ctx.page.id}`);
    return esc(text[ctx.lang]);
  });
}

const socials = { instagram: 'Instagram', tiktok: 'TikTok', linkedin: 'LinkedIn', facebook: 'Facebook', youtube: 'YouTube' };
function footerSocial() {
  const list = Object.entries(site.social ?? {}).filter(([, url]) => filled(url));
  if (!list.length) return '';
  return `<ul class="z-row z-gap8 z-soc-list">${list.map(([k, url]) => `<li><a class="z-soc-link" href="${esc(url)}" rel="me noopener" target="_blank">${esc(socials[k] ?? k)}</a></li>`).join('')}</ul>`;
}

const pick = (v, lang) => (v && typeof v === 'object' ? v[lang] ?? v.en ?? '' : v ?? '');
const TILT = [-1, 0.8, -0.6];
function jobCards(lang) {
  return (site.jobs ?? []).map((j, i) => {
    const title = pick(j.title, lang);
    const apply = site.emails?.jobs
      ? `<div><a class="z-btn z-btn-p z-btn-sm z-btn-inl" href="mailto:${esc(site.emails.jobs)}?subject=${encodeURIComponent(title)}">${lang === 'de' ? 'Per E-Mail bewerben' : 'Apply by email'}</a></div>`
      : '';
    return `<div class="z-card z-lift" style="--r:${TILT[i % 3]}deg"><div class="z-stack z-gap12"><h3 class="z-h3" style="font-size:26px">${esc(title)}</h3>`
      + `<div class="z-row z-gap8">${j.place ? `<span class="z-chip c-butter">${esc(pick(j.place, lang))}</span>` : ''}${j.type ? `<span class="z-chip c-lilac">${esc(pick(j.type, lang))}</span>` : ''}</div>`
      + `${j.text ? `<p class="z-hint">${esc(pick(j.text, lang))}</p>` : ''}${apply}</div></div>`;
  }).join('');
}
function teamCards(lang) {
  const PH = ['', ' ph-lilac', ' ph-mint'];
  return (site.team ?? []).map((m, i) => `<div class="z-card" style="--r:${TILT[i % 3]}deg;padding:18px">`
    + (m.photo ? `<img src="${esc(m.photo)}" alt="${esc(m.name)}" style="width:100%;aspect-ratio:1/1;object-fit:cover;border:2.5px solid var(--ink);border-radius:20px;display:block">` : `<div class="z-ph${PH[i % 3]}" style="width:100%;aspect-ratio:1/1" aria-hidden="true"></div>`)
    + `<h3 class="z-h4" style="margin-top:14px">${esc(m.name)}</h3><p class="z-hint">${esc(pick(m.role, lang))}</p></div>`).join('');
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const write = (rel, content) => {
  const file = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
};

let count = 0;
for (const lang of LANGS) {
  for (const page of pages) {
    const texts = page.text === false ? {} : json(`text/${page.text ?? page.template}.json`);
    const title = page.title[lang];
    const ctx = {
      lang, page, texts, raw: {},
      vars: {
        lang, version, year, api: site.api, siteUrl: site.url, title, desc: page.desc[lang],
        canonical: urlOf(page, lang), ogLocale: lang === 'de' ? 'de_DE' : 'en_GB',
        heading: page.heading?.[lang] ?? '',
      },
    };
    ctx.raw.jobCards = jobCards(lang);
    ctx.raw.teamCards = teamCards(lang);
    ctx.raw.footerSocial = footerSocial();
    ctx.raw.robots = site.launched && !page.noindex ? '' : '<meta name="robots" content="noindex">';
    if (page.doc) ctx.raw.legalBody = render(read(`legal/${lang}/${page.doc}.html`), ctx);
    ctx.raw.main = render(read(`pages/${page.template}.html`), ctx).replace('<main', '<main id="main"');
    // Tile labels: tell the CSS how long the longest word is, so it can shrink the text to fit.
    const html = render(layout, ctx).replace(/<b data-fit>([^<]*)<\/b>/g, (_, t) => {
      const words = t.replace(/&amp;/g, '&').split(/[\s\-\u2010\u00ad]+/);
      return `<b style="--len:${Math.max(4, ...words.map((w) => w.length))}">${t}</b>`;
    });
    const leftover = html.match(/\{\{[^}]*\}\}/);
    if (leftover) throw new Error(`Left in ${page.id} (${lang}): ${leftover[0]}`);
    write(pathOf(page, lang).replace(/\/$/, '/index.html'), html);
    count++;
  }
}

// Styles and script
const css = ['fonts.css', 'design.css', 'site-extra.css'].map(read).join('\n');
write('assets/site.css', css);
write('assets/site.js', read('site.js'));
const copyDir = (from, to) => {
  for (const f of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, f.name), b = path.join(to, f.name);
    if (f.isDirectory()) { fs.mkdirSync(b, { recursive: true }); copyDir(a, b); } else fs.copyFileSync(a, b);
  }
};
fs.mkdirSync(path.join(OUT, 'assets'), { recursive: true });
copyDir(path.join(SRC, 'assets'), path.join(OUT, 'assets'));

// Search engines: a sitemap once it's launched; until then every page says noindex.
const indexed = pages.filter((p) => !p.noindex);
if (site.launched) {
  write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${indexed.flatMap((p) => LANGS.map((lang) => `<url><loc>${urlOf(p, lang)}</loc>${LANGS.map((l) => `<xhtml:link rel="alternate" hreflang="${l}" href="${urlOf(p, l)}"/>`).join('')}</url>`)).join('\n')}\n</urlset>\n`);
  write('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${site.url}/sitemap.xml\n`);
} else {
  write('robots.txt', 'User-agent: *\nAllow: /\n');
}
// Cloudflare Pages headers: long cache for fonts and images, no framing, no referrer leaks.
write('_headers', [
  '/*', '  X-Content-Type-Options: nosniff', '  Referrer-Policy: strict-origin-when-cross-origin', '  X-Frame-Options: DENY',
  '  Permissions-Policy: camera=(), microphone=(), geolocation=()',
  `  Content-Security-Policy: default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'; script-src 'self'; connect-src 'self' ${new URL(site.api).origin}; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`,
  '/assets/fonts/*', '  Cache-Control: public, max-age=31536000, immutable', '',
].join('\n'));
console.log(`Built ${count} pages into ${path.relative(ROOT, OUT) || '.'} (API ${site.api}, ${site.launched ? 'launched' : 'not launched: noindex'})`);
