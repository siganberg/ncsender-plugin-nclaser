// node dev/logo.mjs -> logo.png from dev/logo.svg
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage({ viewport: { width: 512, height: 512 } });
await p.setContent(`<body style="margin:0;background:transparent">${readFileSync('dev/logo.svg', 'utf8')}</body>`);
await p.screenshot({ path: 'logo.png', omitBackground: true });
await b.close();
