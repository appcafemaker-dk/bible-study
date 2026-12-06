// 시험용: 크롬 명령줄(--print-to-pdf=파일 주소)을 흉내 내어 puppeteer 로 같은 인쇄 엔진을 실행
const chromium = require('@sparticuz/chromium').default || require('@sparticuz/chromium');
const puppeteer = require('puppeteer-core');
(async () => {
  const args = process.argv.slice(2);
  const out = (args.find(a => a.startsWith('--print-to-pdf=')) || '').split('=').slice(1).join('=');
  const url = args.filter(a => !a.startsWith('--')).pop();
  const b = await puppeteer.launch({ executablePath: await chromium.executablePath(), args: [...chromium.args, '--no-sandbox'], headless: 'shell' });
  const p = await b.newPage(); await p.goto(url, { waitUntil: 'load' });
  await p.pdf({ path: out, format: 'A4', printBackground: true, preferCSSPageSize: true });
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
