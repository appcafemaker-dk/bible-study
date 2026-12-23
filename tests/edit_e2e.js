// 편집 기능 시험: node tests/edit_e2e.js (build.py 실행 후)
const fs = require('fs'), path = require('path'), os = require('os'), http = require('http'), cp = require('child_process');
const chromium = require('@sparticuz/chromium').default || require('@sparticuz/chromium');
const puppeteer = require('puppeteer-core');
const ROOT = path.join(__dirname, '..'), sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const srv = http.createServer((q, r) => { const f = path.join(ROOT, 'dist', path.basename(q.url.split('?')[0])); r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); r.end(fs.readFileSync(f)); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port + '/ch5.html';
  const br = await puppeteer.launch({ executablePath: await chromium.executablePath(), args: [...chromium.args, '--no-sandbox'], headless: 'shell' });
  const page = await br.newPage(), errs = [], dl = fs.mkdtempSync(path.join(os.tmpdir(), 'ed-'));
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  page.on('pageerror', e => errs.push(e.message));
  const cdp = await page.target().createCDPSession(); await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl });
  const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
  const press = t => page.evaluate(t => Array.from(document.querySelectorAll('button')).find(b => b.textContent === t).click(), t);
  const set = (label, v) => page.evaluate((label, v) => { const l = Array.from(document.querySelectorAll('.ed label')).find(x => x.textContent === label); document.getElementById(l.htmlFor).value = v; }, label, v);
  await page.goto(base); ok(!(await page.$('#edit')), '일반 주소에는 편집 버튼 없음');
  await page.goto(base + '?edit=1'); await press('편집'); await sleep(200);
  await page.screenshot({ path: '/home/claude/edit.png' });
  await set('부제', '수정한 부제 <b>"태그"</b>');
  await set('근거 구절', '엉터리'); await press('임시 저장·미리보기'); await sleep(200); ok(!!(await page.$('.ed .err')), '잘못된 구절 형식 차단');
  await set('근거 구절', '5:1-14');
  await Promise.all([page.waitForNavigation(), press('임시 저장·미리보기')]);
  ok((await page.$eval('#stage .lead', e => e.textContent)) === '수정한 부제 <b>"태그"</b>', '미리보기 반영(태그는 글자로 표시)');
  await page.goto(base); ok(!(await page.$eval('#stage .lead', e => e.textContent)).includes('수정한'), '일반 주소에는 임시 저장 미적용');
  await page.goto(base + '?edit=1'); await press('편집'); await press('배포용 zip 받기'); await sleep(1500);
  const zips = fs.readdirSync(dl); ok(zips.length === 1, 'zip 저장 ' + zips);
  fs.copyFileSync(path.join(dl, zips[0]), '/home/claude/sample-edit.zip');
  // 배포 도구의 zip 판독기로 읽기
  await page.goto('file://' + path.join(ROOT, 'tools', 'deploy-tool.html'));
  const got = await page.evaluate(b => { const u = Uint8Array.from(atob(b), c => c.charCodeAt(0)), t = window.__deployTest, z = t.parseZip(u.buffer); return z.entries.map(e => [e.name, new TextDecoder().decode(t.readEntry(z, e))]); }, fs.readFileSync(path.join(dl, zips[0])).toString('base64'));
  ok(got.length === 1 && got[0][0] === 'chapters/edits/ch5.json', '배포 도구가 zip을 읽음');
  // 저장소 복사본에 적용해 빌드 → 다시 수정해도 원본 값이 유지되는지
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'repo-'));
  for (const n of ['build.py', 'chapters', 'engine', 'tools']) fs.cpSync(path.join(ROOT, n), path.join(tmp, n), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'chapters', 'edits'), { recursive: true }); fs.writeFileSync(path.join(tmp, 'chapters', 'edits', 'ch5.json'), got[0][1]);
  cp.execFileSync('python3', ['build.py'], { cwd: tmp });
  ok(fs.readFileSync(path.join(tmp, 'dist', 'ch5.html'), 'utf8').includes('수정한 부제'), '빌드에 수정본 반영');
  fs.copyFileSync(path.join(tmp, 'dist', 'ch5.html'), path.join(ROOT, 'dist', 'ch5b.html'));
  await page.goto(base.replace('ch5.html', 'ch5b.html') + '?edit=1'); await page.evaluate(() => localStorage.clear()); await page.reload();
  for (const f of fs.readdirSync(dl)) fs.unlinkSync(path.join(dl, f));
  await press('편집'); await set('제목', '새 제목'); await press('배포용 zip 받기'); await sleep(1500);
  const two = fs.readFileSync(path.join(dl, fs.readdirSync(dl)[0])).toString('utf8');
  ok(two.includes('새 제목') && two.includes('수정한 부제') && two.includes('왕 앞에 선 에스더와'), '두 번째 수정에도 이전 수정 유지');
  ok(!errs.length, 'JS 오류 없음 ' + errs.join());
  await br.close(); srv.close(); fs.unlinkSync(path.join(ROOT, 'dist', 'ch5b.html'));
})();
