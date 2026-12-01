// Plays the guided stories step by step on a running RSSA and saves, for every step,
// a screenshot and the live caption (storyboard frames for docs/STORYBOARDS.md and
// the user manual).
//
//   RSSA_PW=<password> node tools/docs/stories.cjs <url> <outdir> [desktop|phone] [ids|all]
//
// Writes <outdir>/<device>-<story>-<NN>.png and <outdir>/<device>-captions.json.
// Needs Playwright with Chromium (WebGL via SwiftShader works headless).
const { chromium, devices } = require('playwright');
const fs = require('fs');

const [URL = 'http://127.0.0.1:5173/', OUT = 'storyboard-frames', DEV = 'desktop', IDS = 'all'] = process.argv.slice(2);
const USER = process.env.RSSA_USER || 'admin';
const PASS = process.env.RSSA_PW;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  if (!PASS) throw new Error('set RSSA_PW');
  fs.mkdirSync(OUT, { recursive: true });
  const opts = { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] };
  if (URL.startsWith('https') && process.env.HTTPS_PROXY) opts.proxy = { server: process.env.HTTPS_PROXY };
  const browser = await chromium.launch(opts);
  const ctx = await browser.newContext(DEV === 'phone' ? { ...devices['iPhone 13'] } : { viewport: { width: 1600, height: 950 } });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'warning' && m.text().includes('tour step failed')) errs.push(m.text());
  });
  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await sleep(2000);
  await page.fill('input[autocomplete="username"]', USER);
  await page.fill('input[autocomplete="current-password"]', PASS);
  await page.click('.login-btn');
  await page.waitForFunction(() => window.__rssaTour && document.querySelector('.rail'), null, { timeout: 90000 });
  await sleep(9000);
  const ids = IDS === 'all' ? await page.evaluate(() => window.__rssaTour.stories()) : IDS.split(',');
  const captions = {};
  for (const id of ids) {
    await page.evaluate((id) => window.__rssaTour.start(id, { autoplay: false }), id);
    captions[id] = { steps: [] };
    for (let i = 0; ; i++) {
      await page.waitForFunction(() => !window.__rssaTour.state().busy, null, { timeout: 90000 }).catch(() => errs.push(`${id} step ${i + 1}: still busy`));
      await sleep(1300);
      const st = await page.evaluate(() => {
        const s = window.__rssaTour.state();
        const card = document.querySelector('.tour-card');
        return {
          story: s.story ? { title: s.story.title, icon: s.story.icon, summary: s.story.summary, minutes: s.story.minutes, learn: s.story.learn } : null,
          n: s.story ? s.story.steps.length : 0,
          idx: s.index,
          title: card?.querySelector('.tc-title')?.textContent ?? '',
          text: [...(card?.querySelectorAll('.tc-text p') ?? [])].map((p) => p.textContent).join('\n\n'),
          err: s.error,
        };
      });
      if (i === 0 && st.story) Object.assign(captions[id], st.story);
      const file = `${DEV}-${id}-${String(i + 1).padStart(2, '0')}.png`;
      await page.screenshot({ path: `${OUT}/${file}` });
      captions[id].steps.push({ file, title: st.title, text: st.text });
      console.log(`${id} ${i + 1}/${st.n} ${st.title}${st.err ? `  ERROR ${st.err}` : ''}`);
      if (st.idx >= st.n - 1) break;
      await page.evaluate((k) => window.__rssaTour.go(k), i + 1);
      await sleep(200);
    }
    await page.evaluate(() => window.__rssaTour.stop());
    await sleep(500);
  }
  fs.writeFileSync(`${OUT}/${DEV}-captions.json`, JSON.stringify(captions, null, 2));
  console.log('errors:', errs.join('\n') || 'none');
  await browser.close();
})();
