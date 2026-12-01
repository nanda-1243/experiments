// Captures the interface screenshots used by the user manual: welcome screen, both
// rails with every label, the search pill, an overview with results (plus the rects
// of its parts for the annotated callouts), the filter presets and two phone screens.
//
//   RSSA_PW=<password> node tools/docs/screens.cjs <url> <outdir>
//
// Then build the manual images with tools/docs/manual_images.py.
const { chromium, devices } = require('playwright');
const fs = require('fs');
const [URL = 'http://127.0.0.1:5173/', OUT = 'ui-screens'] = process.argv.slice(2);
const USER = process.env.RSSA_USER || 'admin';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function login(page) {
  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await sleep(2000);
  await page.fill('input[autocomplete="username"]', USER);
  await page.fill('input[autocomplete="current-password"]', process.env.RSSA_PW);
  await page.click('.login-btn');
  await page.waitForSelector('.rail', { timeout: 90000 });
  await sleep(10000);
}
const rect = (page, sel) => page.evaluate((sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }, sel);
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const opts = { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] };
  if (URL.startsWith('https') && process.env.HTTPS_PROXY) opts.proxy = { server: process.env.HTTPS_PROXY };
  const browser = await chromium.launch(opts);
  const errs = [];
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  page.on('pageerror', (e) => errs.push(e.message));
  await login(page);
  await page.screenshot({ path: `${OUT}/welcome.png` });
  await page.click('.welcome .btn.ghost');
  await sleep(500);
  // every label on (logo), mouse away from the rails
  await page.mouse.move(800, 600);
  await page.click('[data-tour=logo]');
  await page.mouse.move(800, 600);
  await sleep(900);
  await page.screenshot({ path: `${OUT}/rails-raw.png` });
  await page.click('[data-tour=logo]');
  await page.mouse.move(800, 600);
  await sleep(500);
  // search
  await page.click('[data-tour=search] input');
  await page.keyboard.type('Paris', { delay: 50 });
  await page.waitForSelector('.omni-item', { timeout: 8000 }).catch(() => errs.push('no omni items'));
  await sleep(800);
  await page.screenshot({ path: `${OUT}/search.png`, clip: { x: 480, y: 0, width: 640, height: 360 } });
  await page.click('.omni-item');
  await page.waitForFunction(() => document.querySelector('[data-tour=next-pass]'), null, { timeout: 60000 }).catch(() => errs.push('no results'));
  await sleep(800);
  await page.click('[data-tour=tab-passes]');
  await page.click('[data-tour=next-pass]');
  await sleep(2500);
  // hover near the left rail so the overview shows the dock effect
  await page.mouse.move(640, 640);
  await sleep(900);
  await page.screenshot({ path: `${OUT}/overview-raw.png` });
  const R = {};
  for (const [k, s] of Object.entries({ search: '[data-tour=search] .search', logo: '[data-tour=logo]', find: '.rail.left > .logo + .group', refine: '.rail.left > .logo + .group + .group', help: '.rail.left > .group:last-of-type', layers: '.rail.right > .group', views: '[data-tour=views]', zoom: '.dock-corner', stack: '.top-stack', results: '.panel.right', timeline: '.timeline' })) R[k] = await rect(page, s);
  fs.writeFileSync(`${OUT}/overview-rects.json`, JSON.stringify(R));
  await page.mouse.move(800, 600);
  await page.click('[data-tour=filters]');
  await sleep(700);
  const pr = await rect(page, '.presets');
  const pl = await rect(page, '.panel.left');
  if (pr && pl) await page.screenshot({ path: `${OUT}/presets.png`, clip: { x: pl.x - 4, y: pl.y - 4, width: pl.w + 8, height: pr.y + pr.h - pl.y + 60 } });
  await page.close();
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  const m = await ctx.newPage();
  m.on('pageerror', (e) => errs.push('phone: ' + e.message));
  await login(m);
  await m.tap('.welcome .btn.ghost').catch(() => m.click('.welcome .btn.ghost'));
  await sleep(800);
  await m.screenshot({ path: `${OUT}/phone.png` });
  await m.tap('[data-tour=search] input');
  await m.keyboard.type('Tokyo', { delay: 60 });
  await m.waitForSelector('.omni-item', { timeout: 8000 }).catch(() => errs.push('phone: no omni items'));
  await sleep(600);
  await m.tap('.omni-item');
  await m.waitForFunction(() => document.querySelector('.guide-hint') && /passes/.test(document.querySelector('.guide-hint').innerText), null, { timeout: 60000 }).catch(() => errs.push('phone: no results hint'));
  await sleep(1200);
  await m.tap('[data-tour=results]');
  await sleep(900);
  await m.screenshot({ path: `${OUT}/phone-results.png` });
  console.log('ERRORS', errs.join('\n') || 'none');
  await browser.close();
})();
