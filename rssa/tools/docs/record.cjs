// Records the guided stories playing (autoplay, real timing) as WebM videos.
//
//   RSSA_PW=<password> node tools/docs/record.cjs <url> <outdir> [ids|all] [desktop|phone]
//
// Writes <outdir>/<device>-<story>.webm. Convert and trim the loading time with e.g.
//   ffmpeg -ss 9 -i desktop-quick.webm -c:v libx264 -crf 27 -pix_fmt yuv420p -movflags +faststart desktop-quick.mp4
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');

const [URL = 'http://127.0.0.1:5173/', OUT = 'story-videos', IDS = 'all', DEV = 'desktop'] = process.argv.slice(2);
const USER = process.env.RSSA_USER || 'admin';
const PASS = process.env.RSSA_PW;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  if (!PASS) throw new Error('set RSSA_PW');
  fs.mkdirSync(OUT, { recursive: true });
  const opts = { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] };
  if (URL.startsWith('https') && process.env.HTTPS_PROXY) opts.proxy = { server: process.env.HTTPS_PROXY };
  const browser = await chromium.launch(opts);
  // sign in once and reuse the session cookie for every recording
  const base = await browser.newContext();
  const lp = await base.newPage();
  await lp.goto(URL, { waitUntil: 'domcontentloaded' });
  await sleep(1500);
  await lp.fill('input[autocomplete="username"]', USER);
  await lp.fill('input[autocomplete="current-password"]', PASS);
  await lp.click('.login-btn');
  await lp.waitForSelector('.rail', { timeout: 90000 });
  const state = await base.storageState();
  const ids = IDS === 'all' ? await lp.evaluate(() => window.__rssaTour.stories()) : IDS.split(',');
  await base.close();
  for (const id of ids) {
    const size = DEV === 'phone' ? { width: 390, height: 844 } : { width: 1440, height: 810 };
    const ctxOpts = DEV === 'phone' ? { ...devices['iPhone 13'] } : { viewport: size };
    const ctx = await browser.newContext({ ...ctxOpts, storageState: state, recordVideo: { dir: OUT, size } });
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem('rssa:welcome', 'seen');
      } catch { /* ignore */ }
    });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(URL, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.rail', { timeout: 60000 });
    await sleep(8000);
    const t0 = Date.now();
    await page.evaluate((id) => window.__rssaTour.start(id, { autoplay: true }), id);
    for (;;) {
      await sleep(1000);
      const st = await page.evaluate(() => {
        const s = window.__rssaTour.state();
        return { on: !!s.story, idx: s.index, n: s.story ? s.story.steps.length : 0, busy: s.busy };
      });
      if (!st.on) break;
      if (st.idx === st.n - 1 && !st.busy) {
        await sleep(7000);
        break;
      }
      if (Date.now() - t0 > 300000) {
        errs.push('timeout');
        break;
      }
    }
    await page.evaluate(() => window.__rssaTour.stop());
    await sleep(800);
    const v = page.video();
    await ctx.close();
    const dst = path.join(OUT, `${DEV}-${id}.webm`);
    fs.renameSync(await v.path(), dst);
    console.log(id, `${((Date.now() - t0) / 1000).toFixed(0)} s`, dst, errs.join('; ') || 'ok');
  }
  await browser.close();
})();
