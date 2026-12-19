// Rebuilds the app icons from a logo image.
//   node tools/make-icons.js path/to/logo.(svg|png|jpg|webp) [background-hex]
// With no argument it uses icons/icon.svg (removed once a logo was supplied). Needs Playwright (preinstalled in Claude Code cloud sessions).
const path = require('path'); const fs = require('fs');
const { chromium } = require('playwright');
(async () => {
  const dir = path.join(__dirname, '..', 'icons');
  const src = path.resolve(process.argv[2] || path.join(dir, 'icon.svg'));
  const bg = process.argv[3] || '#0b1b2b';
  const ext = path.extname(src).slice(1).toLowerCase();
  const mime = { svg: 'image/svg+xml', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' }[ext] || 'image/png';
  const data = `data:${mime};base64,${fs.readFileSync(src).toString('base64')}`;
  const b = await chromium.launch(); const p = await b.newPage();
  const shot = async (size, pad, round, file) => {
    await p.setViewportSize({ width: size, height: size });
    await p.setContent(`<body style="margin:0;background:transparent"><div style="width:${size}px;height:${size}px;background:${bg};border-radius:${round}px;display:flex;align-items:center;justify-content:center;overflow:hidden">
      <img src="${data}" style="width:${size - pad * 2}px;height:${size - pad * 2}px;object-fit:contain"></div></body>`);
    await p.waitForFunction(() => document.images[0].complete);
    await p.screenshot({ path: path.join(dir, file), omitBackground: true });
  };
  const own = process.argv[2]; // a supplied logo gets padding; the built-in icon is full-bleed already
  await shot(192, own ? 6 : 0, 0, 'icon-192.png');
  await shot(512, own ? 16 : 0, 0, 'icon-512.png');
  await shot(512, own ? 70 : 40, 0, 'icon-maskable-512.png');
  await shot(180, own ? 6 : 0, 0, 'apple-touch-icon.png');
  await shot(64, own ? 2 : 0, 0, 'favicon-64.png');
  if (own && ext === 'svg') fs.copyFileSync(src, path.join(dir, 'icon.svg'));
  await b.close(); console.log('icons written to', dir);
})();
