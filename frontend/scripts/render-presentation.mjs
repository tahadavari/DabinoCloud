import { chromium } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const source = new URL('../../docs/presentation/slides.html', import.meta.url);
const target = fileURLToPath(new URL('mini-cloud-billing-desk-technical.pdf', source));
const browser = await chromium.launch({ channel: process.env.DESK_BROWSER_CHANNEL });

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(source.href);
  await page.evaluate(() => document.fonts.ready);
  const slides = await page.locator('.slide').evaluateAll(nodes => nodes.map(slide => {
    const footer = slide.querySelector('.foot');
    if (!footer) throw new Error('Slide without footer');
    const page = slide.getBoundingClientRect();
    const limit = footer.getBoundingClientRect().top;
    return [...slide.querySelectorAll('h1, h2, h3, p, li, .node, .time')].filter(node => {
      const bounds = node.getBoundingClientRect();
      return bounds.bottom > limit - 12 || bounds.right > page.right - 30;
    }).map(node => node.textContent);
  }));
  if (slides.length < 10 || slides.length > 15 || slides.some(items => items.length))
    throw new Error(`Unexpected slide count or overflow: ${JSON.stringify(slides)}`);
  await page.pdf({ path: target, printBackground: true, preferCSSPageSize: true });
  console.log(`Wrote ${slides.length} slides to ${target}`);
} finally {
  await browser.close();
}
