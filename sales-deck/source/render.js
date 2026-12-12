// รัน: node render.js  (ต้องมี playwright) → สร้าง ../hydropulse-sales-1..7.png
const { chromium } = require('playwright'); const path = require('path');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  await p.goto('file://' + path.resolve(__dirname, 'slides.html')); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(1000);
  for (let i = 1; i <= 7; i++) await p.locator('#s' + i).screenshot({ path: path.resolve(__dirname, `../hydropulse-sales-${i}.png`) });
  await b.close();
})();
