import { chromium } from '@playwright/test';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { slides } from '../../docs/presentation/showcase/story.mjs';

const source = new URL('../../docs/presentation/showcase/', import.meta.url);
const target = new URL('../mini-cloud-billing-desk.pdf', source);
const file = (name) => fileURLToPath(new URL(name, source));
const out = await readFile(file('showcase.css'), 'utf8');
await mkdir(file('assets/'), { recursive: true });
await copyFile(new URL('../node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2', import.meta.url), file('assets/geist.woff2'));
for (const [image, crop] of [
  ['replay-detail', '1700:865:400:1255'],
  ['replay-timeline', '1700:1130:400:668'],
]) {
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', file('assets/replay.png'),
    '-vf', 'crop=' + crop, '-frames:v', '1', file('assets/' + image + '.png')]);
}

function node(x, y, role, name, detail, color = '', width = 218) {
  return `<div class="graph-node ${color}" style="--x:${x}px;--y:${y}px;--w:${width}px">
    <div class="graph-role">${role}</div><div class="graph-name">${name}</div><div class="graph-detail">${detail}</div></div>`;
}

function architecture() {
  return `<div class="system-graph" aria-label="Production architecture">
    <svg class="graph-lines" viewBox="0 0 1168 414" role="img" aria-label="Request and database connections">
      <defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto" markerUnits="strokeWidth"><path d="M0 0 6 3 0 6" style="stroke:#91add5;stroke-width:1.2"/></marker></defs>
      <path d="M201 167 H270" marker-end="url(#arrow)"/>
      <path d="M486 166 H520 Q542 166 542 143 V69 H574" marker-end="url(#arrow)"/>
      <path d="M486 166 H520 Q542 166 542 192 V228 H574" marker-end="url(#arrow)"/>
      <path class="provider" d="M789 232 H945" marker-end="url(#arrow)"/>
      <path class="store" d="M630 277 V340 H714" marker-end="url(#arrow)"/>
      <path class="store" d="M1053 277 V306" marker-end="url(#arrow)"/>
    </svg>
    ${node(0, 115, 'Staff browser', 'Dabino desk', 'Owner · Support · Viewer', '', 201)}
    ${node(270, 115, 'Shared production ingress', 'Caddy → Nginx', 'TLS and same-origin routing', '', 216)}
    ${node(574, 20, 'Frontend', 'Next.js · React', 'TypeScript · App Router · TanStack Query', '', 306)}
    ${node(574, 178, 'Billing application', 'ASP.NET Core', '.NET 10 · EF Core · Npgsql', '', 215)}
    ${node(945, 178, 'Infrastructure simulator', 'FastAPI', 'Python 3.12 · Pydantic · Uvicorn', 'teal', 223)}
    ${node(714, 306, 'Billing data', 'PostgreSQL 17', 'Ledger · usage · IP history', 'violet', 212)}
    ${node(956, 306, 'Provider data', 'PostgreSQL 17', 'Resources · operation state', 'violet', 212)}
    <span class="graph-label" style="--x:210px;--y:143px">HTTPS</span>
    <span class="graph-label" style="--x:549px;--y:204px">/api</span>
    <span class="graph-label" style="--x:804px;--y:207px">HTTP · operation IDs</span>
  </div>`;
}

const foot = (i) => `<footer><span>Dabino Billing Desk</span><span>${String(i + 1).padStart(2, '0')} / ${slides.length}</span></footer>`;
function renderSlide(slide, i) {
  const header = `<header><div class="section-label">${slide.section}</div><h1>${slide.title}</h1>${slide.subtitle ? `<p class="subtitle">${slide.subtitle}</p>` : ''}</header>`;
  if (slide.kind === 'architecture') return `${header}${architecture()}<div class="techbar"><span>Docker Compose</span><span>GitHub Actions</span><span>Playwright</span><span>Vitest</span><span>Testcontainers</span><span>Pytest</span></div>${foot(i)}`;
  const points = slide.points.map(([title, detail]) => `<div class="point"><b>${title}</b><p>${detail}</p></div>`).join('');
  const mode = slide.layout ?? (slide.images.length > 1 ? 'dual' : slide.images[0] === 'replay' ? 'replay' : '');
  const images = slide.images.map(img => `<div class="picture"><img src="assets/${img}.png" alt="${img.replaceAll('-', ' ')}"></div>`).join('');
  return `${header}<div class="feature"><aside><p class="lead">${slide.lead}</p><div class="points">${points}</div></aside>
    <figure><div class="gallery ${mode}">${images}</div><figcaption>${slide.caption}</figcaption></figure></div>${foot(i)}`;
}

const document = (head, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Dabino Billing Desk</title>${head}</head><body>${body}</body></html>`;
const sections = slides.map((slide, i) => `<section class="slide ${slide.kind ?? ''}">${renderSlide(slide, i)}</section>`);
await writeFile(file('slides.html'), document('<link rel="stylesheet" href="showcase.css">', sections.join('\n')));

const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(new URL('slides.html', source).href);
  const issues = await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map(image => image.decode()));
    return [...document.querySelectorAll('.slide')].flatMap((slide, index) => {
      const bounds = slide.getBoundingClientRect();
      const footer = slide.querySelector('footer').getBoundingClientRect();
      return [...slide.querySelectorAll('h1, .feature, .graph-node, .techbar')].flatMap(element => {
        const box = element.getBoundingClientRect();
        return box.bottom > footer.top - 5 || box.right > bounds.right || box.left < bounds.left ? [`${index + 1}: ${element.className || element.tagName}`] : [];
      });
    });
  });
  if (issues.length) throw Error('Overflow: ' + issues.join(', '));
  await page.pdf({ path: fileURLToPath(target), printBackground: true, preferCSSPageSize: true });
} finally {
  await browser.close();
}

const timing = JSON.parse(await readFile(file('timing.json'), 'utf8'));
if (timing.length !== sections.length) throw Error('Narration does not match the deck.');
const duration = timing.reduce((sum, item) => sum + item.duration, 0).toFixed(3);
let start = 0;
const animations = [];
const clips = slides.map((slide, i) => {
  const clip = 'scene-' + (i + 1);
  const at = start;
  start += timing[i].duration;
  animations.push(`timeline.fromTo('#${clip} header', { y: 17, opacity: 0 }, { y: 0, opacity: 1, duration: .39, ease: 'power2.out' }, ${at + 0.02});`);
  if (i === 0) {
    animations.push(`timeline.fromTo('#${clip} .graph-node', { y: 12, opacity: 0 }, { y: 0, opacity: 1, duration: .33, stagger: .12 }, .28);`);
    animations.push(`timeline.fromTo('#${clip} .graph-lines', { opacity: .14 }, { opacity: 1, duration: .9 }, .33);`);
  } else {
    animations.push(`timeline.fromTo('#${clip} figure', { x: 14, opacity: 0 }, { x: 0, opacity: 1, duration: .46 }, ${at + .15});`);
    animations.push(`timeline.fromTo('#${clip} .point', { y: 9, opacity: 0 }, { y: 0, opacity: 1, duration: .31, stagger: .085 }, ${at + .25});`);
  }
  return `<section id="${clip}" class="clip slide ${slide.kind ?? ''}" data-start="${at.toFixed(3)}" data-duration="${timing[i].duration.toFixed(3)}" data-track-index="1">${renderSlide(slide, i)}</section>`;
});
const styles = '<style>\n' + out + '\n#root {position:relative;width:100%;height:100%;overflow:hidden;}\n.clip {position:absolute;inset:0;}\n</style>';
const audio = `<audio id="voice" src="assets/narration.mp3" data-start="0" data-duration="${duration}" data-track-index="2"></audio>`;
const timeline = `<script>window.__timelines = window.__timelines || {}; const timeline=gsap.timeline({paused:true});${animations.join('\n')}window.__timelines.dabino=timeline;</script>`;
await writeFile(file('index.html'), document(styles + '<script src="assets/gsap.min.js"></script>', `<div id="root" data-start="0" data-composition-id="dabino" data-width="1280" data-height="720" data-duration="${duration}">${clips.join('\n')}${audio}</div>${timeline}`));
console.log(`Rendered ${sections.length} PDF pages and a ${duration}s Hyperframes composition.`);
