// 실제 크롬 엔진으로 활동지를 처음부터 끝까지 눌러 보는 자동 시험
// 실행: node tests/e2e.js [장번호...]   (puppeteer-core + @sparticuz/chromium 필요)
const fs = require('fs'), path = require('path'), http = require('http'), os = require('os');
const chromium = require('@sparticuz/chromium').default || require('@sparticuz/chromium');
const puppeteer = require('puppeteer-core');

const ROOT = path.join(__dirname, '..'), DIST = path.join(ROOT, 'dist'), SHOT = path.join(ROOT, 'out', 'shots');
fs.mkdirSync(SHOT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

const DEVICES = {
  iphone: { viewport: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
    ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1' },
  android: { viewport: { width: 412, height: 915, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
    ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36' },
  smallphone: { viewport: { width: 360, height: 640, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
    ua: 'Mozilla/5.0 (Linux; Android 9; SM-G960N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/110.0 Mobile Safari/537.36' },
  pc: { viewport: { width: 1280, height: 800, deviceScaleFactor: 1, isMobile: false, hasTouch: false },
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36' },
};

function serve() {
  return new Promise(res => {
    const s = http.createServer((q, r) => {
      let f = path.join(DIST, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html';
      if (!f.startsWith(DIST) || !fs.existsSync(f)) { r.writeHead(404); r.end('nf'); return; }
      r.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' }); r.end(fs.readFileSync(f));
    }).listen(0, '127.0.0.1', () => res(s));
  });
}

async function run() {
  const only = process.argv.slice(2).map(Number).filter(Boolean);
  const server = await serve(), base = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await puppeteer.launch({ executablePath: await chromium.executablePath(), args: [...chromium.args, '--no-sandbox'], headless: 'shell' });
  const problems = [], log = [];
  const P = (m) => { problems.push(m); console.log('  !! ' + m); };
  const chapters = fs.readdirSync(path.join(ROOT, 'chapters')).filter(f => /^ch\d+\.json$/.test(f)).map(f => JSON.parse(fs.readFileSync(path.join(ROOT, 'chapters', f), 'utf8'))).filter(c => !only.length || only.includes(c.num));

  for (const ch of chapters) for (const [dn, dev] of Object.entries(DEVICES)) for (const variant of (dn === 'iphone' ? ['normal', 'rm', 'bigfont'] : dn === 'android' ? ['normal', 'kakao'] : ['normal'])) {
    const tag = `ch${ch.num}/${dn}/${variant}`;
    console.log('\n== ' + tag);
    const ctx = browser.defaultBrowserContext();
    await ctx.overridePermissions(base, ['clipboard-read', 'clipboard-write']).catch(() => {});
    const page = await browser.newPage();
    await page.setViewport(dev.viewport); await page.setUserAgent(dev.ua + (variant === 'kakao' ? ' KAKAOTALK 10.8.0' : ''));
    if (variant === 'rm') await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    const errs = [];
    page.on('pageerror', e => errs.push('pageerror: ' + e.message));
    page.on('console', m => { if (m.type() === 'error') errs.push('console.error: ' + m.text()); });
    page.on('requestfailed', r => errs.push('requestfailed: ' + r.url()));
    const dl = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-'));
    const cdp = await page.target().createCDPSession(); await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl }).catch(() => cdp.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: dl }).catch(() => {}));
    await page.evaluateOnNewDocument(() => { window.__shared = null; if (location.search.indexOf('share=1') >= 0) { navigator.share = function (d) { window.__shared = d; return Promise.resolve(); }; navigator.canShare = function () { return true; }; } });
    const url = base + `ch${ch.num}.html` + (dn === 'android' ? '?share=1' : '');
    await page.goto(url, { waitUntil: 'load' });
    await page.evaluate(() => localStorage.clear()); await page.reload({ waitUntil: 'load' });
    if (variant === 'bigfont') { await page.evaluate(() => localStorage.setItem('esther-font', '6')); await page.reload({ waitUntil: 'load' }); }

    const shot = async (n) => { if (variant !== 'rm') await page.screenshot({ path: path.join(SHOT, `${tag.replace(/\//g, '_')}_${n}.png`) }); };
    const overflow = async (where) => {
      const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth,
        bad: Array.from(document.querySelectorAll('#stage *')).filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > window.innerWidth + 1 || r.left < -1) && !e.closest('.wires') && !e.closest('.rep'); }).slice(0, 3).map(e => e.tagName + '.' + e.className) }));
      if (o.sw > o.iw + 1) P(`${tag} 가로 스크롤 발생 @${where} (${o.sw}>${o.iw})`);
      if (o.bad.length) P(`${tag} 화면 밖으로 나간 요소 @${where}: ${o.bad.join(', ')}`);
    };
    const tapTargets = async (where) => {
      const small = await page.evaluate(() => Array.from(document.querySelectorAll('button')).filter(b => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (r.height < 36 || r.width < 36) && getComputedStyle(b).visibility !== 'hidden' && !b.closest('.nc.body'); }).map(b => (b.textContent || '').slice(0, 10) + ':' + Math.round(b.getBoundingClientRect().width) + 'x' + Math.round(b.getBoundingClientRect().height)));
      if (small.length) P(`${tag} 터치 영역 작음 @${where}: ${small.join(' | ')}`);
    };
    const nextBtn = async () => { await page.waitForFunction(() => { const b = document.querySelector('#next'); return b && !b.disabled; }, { timeout: 6000 }).catch(() => { throw new Error('다음 버튼이 활성화되지 않음'); }); };
    const clickNext = async () => { await nextBtn(); await page.click('#next'); await sleep(480); };
    const visibleClick = async (sel, idx = 0) => { const els = await page.$$(sel); if (!els[idx]) throw new Error('요소 없음 ' + sel + '[' + idx + ']'); await els[idx].evaluate(e => e.scrollIntoView({ block: 'center' })); await sleep(60); await els[idx].click(); };
    const T = (s) => page.evaluate(() => document.querySelector('#stage').innerText);
    let where = 'start';
    try {
      // ---- 시작
      await overflow('start'); await shot('00_start'); await tapTargets('start');
      const dockOff = await page.evaluate(() => { const a = document.querySelector('#app').getBoundingClientRect(); return ['#next', '.dock .in'].filter(q => { const r = document.querySelector(q).getBoundingClientRect(); return r.left < a.left - 1 || r.right > a.right + 1 || r.left < 0; }); });
      if (dockOff.length) P(`${tag} 하단 버튼이 본문 밖에 있음: ${dockOff}`);
      if (variant === 'kakao') { const bb = await page.$$eval('.banner .btn', b => b.map(x => x.textContent)); bb.some(x => /다른 브라우저로 열기/.test(x)) ? log.push('  카카오 안내 배너: 다른 브라우저로 열기 버튼 표시') : P(`${tag} 카카오톡 배너에 외부 브라우저 버튼 없음`); }
      const disabled0 = await page.$eval('#next', b => b.disabled); if (!disabled0) P(`${tag} 이름·번호 없이 시작 버튼이 활성화됨`);
      await page.type('#uname', '  김민수  ');
      const mid = await page.$eval('#next', b => b.disabled); if (!mid) P(`${tag} 번호 없이 시작 버튼이 활성화됨`);
      const me = (ch.num % 5);                       // 번호 다양화 (0~4)
      await visibleClick('.num', me); await sleep(200);
      if (await page.$eval('#next', b => b.disabled)) P(`${tag} 이름+번호 입력 후에도 시작 불가`);
      // 글씨 크기 버튼
      const f0 = await page.evaluate(() => getComputedStyle(document.documentElement).fontSize);
      if (variant === 'normal') { await page.click('#fPlus'); const f1 = await page.evaluate(() => getComputedStyle(document.documentElement).fontSize); await page.click('#fMinus'); const f2 = await page.evaluate(() => getComputedStyle(document.documentElement).fontSize); if (!(parseFloat(f1) > parseFloat(f0)) || f2 !== f0) P(`${tag} 글씨 크기 버튼 이상 ${f0}->${f1}->${f2}`); }
      await clickNext();

      let oxCount = 0, stepNo = 0;
      for (const st of ch.steps) {
        stepNo++; where = `step${stepNo}:${st.type}`;
        if (st.type === 'write') {
          const inputs = await page.$$('#stage input[type=text], #stage textarea');
          for (let i = 0; i < inputs.length; i++) await inputs[i].type('테스트' + i);
          const rb = await page.$('#stage .btn.pri.blk'); if (rb) { await rb.click(); await sleep(1300); const fl = await page.$('#stage .flip'); if (!fl) P(`${tag} 카드 공개 안 됨`); }
        } else if (st.type === 'lot') {
          await page.click('#stage .btn.pri.blk'); await page.waitForSelector('#stage .mo.fin', { timeout: 8000 });
          if (st.calendar) {
            const fin = await page.$eval('#stage .mo.fin', e => parseInt(e.textContent, 10)), cal = st.calendar[fin - 1], note = await page.$eval('#stage .note', e => e.textContent);
            if (!note.includes(cal.name) || !note.includes(cal.greg) || !/히브리 달력/.test(note)) P(`${tag} 제비 뽑기 달력 안내 오류 (${fin}월): ${note.slice(0, 80)}`); else log.push(`  제비 ${fin}월 → ${cal.name} · 양력 ${cal.greg}`);
            const rows = await page.$$eval('#stage .calrow', r => r.length), me2 = await page.$eval('#stage .calrow.me .c2', e => e.textContent).catch(() => '');
            if (rows !== st.calendar.length || me2 !== cal.name) P(`${tag} 대응표 오류 rows=${rows} me=${me2}`);
          }
        } else if (st.type === 'quiz') {
          const idx = me < st.items.length ? me : 0;
          const card = (await page.$$('#stage .nc'))[idx];
          const open = await card.evaluate(c => c.classList.contains('open')); if (!open) { await (await card.$('button')).click(); await sleep(100); }
          const inp = await card.$('input'); await inp.type('틀린답'); await (await card.$('.btn.pri')).click(); await sleep(150);
          const fb1 = await card.$eval('[role=status]', e => e.textContent); if (!/아니에요/.test(fb1)) P(`${tag} 퀴즈 오답 피드백 없음: ${fb1}`);
          await inp.evaluate(e => { e.value = ''; }); await inp.type(st.items[idx].a[0]); await (await card.$('.btn.pri')).click(); await sleep(200);
          const solved = await card.evaluate(c => c.classList.contains('solved')); if (!solved) P(`${tag} 퀴즈 정답 처리 안 됨`);
          // 첫 카드가 펼쳐져 있는지
          const first = await page.$eval('#stage .nc', c => c.classList.contains('open')); if (!first) P(`${tag} 첫 카드가 펼쳐져 있지 않음`);
        } else if (st.type === 'ox') {
          for (let k = 0; k < st.items.length; k++) {
            where = `step${stepNo}:ox${k}`; await overflow(where);
            const it = st.items[k], wrong = (k === 1);
            const choice = wrong ? !it.a : it.a;
            await visibleClick(choice ? '#stage .ox.o' : '#stage .ox.x'); await sleep(200);
            const fb = await page.$eval('#stage .fb', e => e.className); if (wrong ? !/bad/.test(fb) : !/good/.test(fb)) P(`${tag} OX 채점 오류 ${k}: ${fb}`);
            if (k === 0) await shot('ox');
            await clickNext(); oxCount++;
          }
          continue;
        } else if (st.type === 'blanks') {
          const chips = await page.$$('#stage .chips .wc'), bl = await page.$$('#stage .blank');
          await chips[st.bank.length - 1].click(); await bl[0].click(); await sleep(200);   // 마지막(오답 낱말)로 틀려 보기
          const cls = await bl[0].evaluate(b => b.className); if (!/no/.test(cls)) P(`${tag} 빈칸 오답 표시 없음: ${cls}`);
          await sleep(800);
          for (let i = 0; i < bl.length; i++) { const ci = st.bank.indexOf(st.ans[i]); await page.evaluate(() => 0); await (await page.$$('#stage .chips .wc'))[ci].click(); await (await page.$$('#stage .blank'))[i].click(); await sleep(150); }
          await sleep(700);
        } else if (st.type === 'match') {
          const L = await page.$$('#stage .col.l .node'), R = await page.$$('#stage .col.r .node');
          const wrongR = st.ans.findIndex((a, i) => a !== st.ans[0]); await L[0].click(); await R[(st.ans[0] + 1) % R.length].click(); await sleep(200);
          for (let i = 0; i < st.ans.length; i++) { await L[i].evaluate(e => e.scrollIntoView({ block: 'center' })); await L[i].click(); await R[st.ans[i]].click(); await sleep(150); }
          await sleep(900);
          const paths = await page.$$eval('#stage .wires path', ps => ps.map(p => p.getAttribute('d')));
          if (paths.length !== st.ans.length) P(`${tag} 연결선 개수 ${paths.length}/${st.ans.length}`);
          if (paths.some(d => !d || /NaN/.test(d))) P(`${tag} 연결선 좌표 이상`);
          await shot('match');
        } else if (st.type === 'order') {
          const items = await page.$$('#stage .opt'); const seq = st.ans.map((a, i) => [a, i]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
          for (const i of seq) { await items[i].click(); await sleep(80); }
          await sleep(300);
        } else if (st.type === 'vote') { await visibleClick('#stage .opt', st.other ? st.options.length - 1 : 0); if (st.other) await (await page.waitForSelector('#stage input[type=text]')).type('직접 적은 이유'); }
        else if (st.type === 'bubble') { await visibleClick('#stage .fc', 2); await page.type('#stage textarea', '지금일까?'); await shot('bubble'); }
        else if (st.type === 'spectrum') { await visibleClick('#stage .sp', 3); await sleep(150); const m = await page.$('#stage .sp .me'); if (!m) P(`${tag} 스펙트럼 내 번호 표시 없음`); await shot('spectrum'); }
        else if (st.type === 'cards') {
          const first = await page.$eval('#stage .nc', c => c.classList.contains('open')); if (!first) P(`${tag} 나눔 카드 첫 카드가 펼쳐져 있지 않음`);
          const mine = await page.$eval('#stage .nc.mine .nb', e => e.textContent); if (+mine !== me + 1) P(`${tag} 내 번호 카드 표시 오류 ${mine}`);
          const cards = await page.$$('#stage .nc'); if (cards.length !== st.items.length) P(`${tag} 카드 개수 이상`);
          for (let i = 0; i < cards.length; i++) {
            const op = await cards[i].evaluate(c => c.classList.contains('open')); if (!op) { await (await cards[i].$('button')).click(); await sleep(80); }
            const ta = await cards[i].$('textarea'); if (!ta) { P(`${tag} ${i + 1}번 질문에 답변 작성란 없음`); continue; }
            await ta.evaluate(e => e.scrollIntoView({ block: 'center' })); await ta.type('답변' + (i + 1) + '입니다');
          }
          if (st.chips) { const nc = (await page.$$('#stage .nc'))[st.chips.index]; await (await nc.$('.wc')).click(); }
          await shot('cards');
        }
        await overflow(where); await tapTargets(where); if (st.type !== 'ox') await shot('s' + stepNo);
        // 중간 이어하기 시험(첫 활동 직후 1회)
        if (stepNo === 1 && variant === 'normal' && dn === 'iphone') {
          await clickNext();
          await page.reload({ waitUntil: 'load' }); await sleep(300);
          const resume = await page.evaluate(() => /이어서 하기/.test(document.querySelector('#stage').innerText)); if (!resume) P(`${tag} 이어하기 안내가 보이지 않음`);
          await page.evaluate(() => Array.from(document.querySelectorAll('button')).find(b => b.textContent === '이어서 하기').click()); await sleep(500);
          const where2 = await page.evaluate(() => document.querySelector('#stage h2') && document.querySelector('#stage h2').textContent); if (!where2) P(`${tag} 이어하기 후 화면 이상`);
          continue;
        }
        await clickNext();
      }

      // ---- 완료 화면
      where = 'done'; await sleep(600); await overflow('done'); await shot('99_done');
      const txt = await T();
      if (!/수고했어요/.test(txt)) P(`${tag} 완료 화면 도달 실패`);
      const rep = await page.$eval('.rep', e => e.textContent);
      if (!/김민수/.test(rep) || !new RegExp('\\(' + (me + 1) + '번\\)').test(rep)) P(`${tag} 결과에 이름/번호 없음`);
      if (!/총점: \d+ \/ \d+/.test(rep)) P(`${tag} 결과에 총점 없음`);
      if (variant === 'normal' && !/테스트/.test(rep) && ch.steps.some(s => s.type === 'write')) P(`${tag} 작성한 내용이 결과에 없음`);
      for (let i = 1; i <= 5; i++) if (!new RegExp('답변' + i + '입니다').test(rep)) P(`${tag} ${i}번 질문 답변이 결과에 없음`);
      log.push(`${tag}\n` + rep.split('\n').slice(0, 9).join('\n'));
      if (variant === 'kakao') {
        for (const f of fs.readdirSync(dl)) fs.unlinkSync(path.join(dl, f));
        const vis = await page.$$eval('#stage .btn', bs => bs.filter(b => b.offsetParent !== null).map(b => b.textContent));
        if (vis.some(x => /\.txt/.test(x))) P(`${tag} 카카오 안에서 txt 파일 저장 버튼이 보임`); else log.push('  카카오 안: txt 저장 버튼 숨김');
        if (!vis.some(x => /다른 브라우저로 열기/.test(x))) P(`${tag} 완료 화면에 외부 브라우저 버튼 없음`);
        const ib = await page.$$('#stage .btn.blk'); const lab = await Promise.all(ib.map(b => b.evaluate(e => e.textContent))); const isv = lab.findIndex(l => /이미지 만들기/.test(l));
        if (isv < 0) P(`${tag} 카카오용 이미지 버튼 없음: ${lab}`); else {
          await ib[isv].evaluate(e => e.scrollIntoView({ block: 'center' })); await ib[isv].click(); await page.waitForSelector('#stage .imgprev img', { timeout: 15000 }).catch(() => {}); await sleep(1200);
          const info = await page.$eval('#stage .imgprev img', i => [i.src.slice(0, 15), i.naturalWidth, i.naturalHeight]).catch(() => null);
          if (!info || info[0] !== 'data:image/png;' || info[1] !== 1080) P(`${tag} 카카오용 이미지 미리보기 이상 ${JSON.stringify(info)}`); else log.push(`  카카오 안: 이미지 미리보기 ${info[1]}x${info[2]} (data URL, 길게 눌러 저장)`);
          if (fs.readdirSync(dl).length) P(`${tag} 카카오 안에서 파일 다운로드를 시도함(막히는 방식)`); else log.push('  카카오 안: 파일 다운로드를 시도하지 않음');
          const m = await page.$eval('#stage .msg', e => e.textContent); if (!/길게 눌러/.test(m)) P(`${tag} 길게 눌러 저장 안내 없음: ${m}`);
          await shot('99_done_kakao');
        }
      }
      // 다운로드
      if (variant === 'normal') {
        const btns = await page.$$('#stage .btn.blk');
        const labels = await Promise.all(btns.map(b => b.evaluate(e => e.textContent)));
        const si = labels.findIndex(l => /파일로 저장/.test(l)); if (si < 0) P(`${tag} 저장 버튼 없음`);
        else { await btns[si].evaluate(e => e.scrollIntoView({ block: 'center' })); await btns[si].click(); await sleep(1500); const files = fs.readdirSync(dl); if (!files.length) P(`${tag} 다운로드 파일이 생성되지 않음`); else { const c = fs.readFileSync(path.join(dl, files[0]), 'utf8'); if (!/김민수/.test(c)) P(`${tag} 다운로드 파일 내용 오류`); log.push('  다운로드 파일명: ' + files[0]); } }
        // 공유(안드로이드 변형) / 복사
        const shi = labels.findIndex(l => /제출하기|붙여넣기/.test(l));
        if (shi < 0) P(`${tag} 카톡 제출 버튼 없음`);
        else {
          await btns[shi].evaluate(e => e.scrollIntoView({ block: 'center' })); await btns[shi].click(); await sleep(600);
          if (dn === 'android') { const sh = await page.evaluate(() => window.__shared); if (!sh || !/김민수/.test(sh.text || '')) P(`${tag} 공유(share) 내용 오류`); else log.push('  공유창으로 전달된 글자 수: ' + sh.text.length); }
          else { const cp = await page.evaluate(() => navigator.clipboard.readText().catch(() => 'ERR')); if (cp === 'ERR') log.push('  (클립보드 읽기 권한 없음-환경 제약)'); else if (!/김민수/.test(cp)) P(`${tag} 복사 내용 오류`); else log.push('  복사된 글자 수: ' + cp.length); }
        }
        // ---- 완성된 활동지 이미지
        { const ib = await page.$$('#stage .btn.blk'); const lab = await Promise.all(ib.map(b => b.evaluate(e => e.textContent)));
          const isv = lab.findIndex(l => /이미지로 저장/.test(l)), ish = lab.findIndex(l => /이미지를 카톡으로/.test(l));
          if (isv < 0 || ish < 0) P(`${tag} 이미지 버튼 없음`);
          else {
            for (const f of fs.readdirSync(dl)) fs.unlinkSync(path.join(dl, f));
            await ib[isv].evaluate(e => e.scrollIntoView({ block: 'center' })); await ib[isv].click(); const t0 = Date.now(); await page.waitForSelector('#stage .imgprev img', { timeout: 15000 }).catch(() => {}); log.push('  이미지 생성 시간: ' + (Date.now() - t0) + 'ms'); await sleep(1500);
            const png = fs.readdirSync(dl).map(f => path.join(dl, f)).find(f => { const b = fs.readFileSync(f); return b.length > 8 && b[0] === 0x89 && b.slice(1, 4).toString() === 'PNG'; });
            if (!png) P(`${tag} PNG 파일이 저장되지 않음 (파일: ${fs.readdirSync(dl)}, 안내: ${await page.$eval('.msg', e => e.textContent).catch(() => '')})`);
            else { const b = fs.readFileSync(png), w = b.readUInt32BE(16), hgt = b.readUInt32BE(20); log.push(`  이미지 저장: ${w}x${hgt}px, ${Math.round(b.length / 1024)}KB`); if (w !== 1080 || hgt < 1200) P(`${tag} 이미지 크기 이상 ${w}x${hgt}`); fs.mkdirSync(path.join(ROOT, 'out', 'img'), { recursive: true }); fs.copyFileSync(png, path.join(ROOT, 'out', 'img', tag.replace(/\//g, '_') + '.png')); }
            const prev = await page.$$eval('#stage .imgprev img', i => i.length); if (!prev) P(`${tag} 이미지 미리보기 없음`);
            if (dn === 'android') { await ib[ish].evaluate(e => e.scrollIntoView({ block: 'center' })); await ib[ish].click(); await page.waitForFunction(() => window.__shared && window.__shared.files, { timeout: 15000 }).catch(() => {}); const sh = await page.evaluate(() => window.__shared && window.__shared.files ? window.__shared.files.map(f => [f.type, f.size, f.name]) : null);
              if (!sh || !sh.length || sh[0][0] !== 'image/png' || sh[0][1] < 20000) P(`${tag} 이미지 공유 파일 이상 ${JSON.stringify(sh)} 안내: ${await page.$eval('.msg', e => e.textContent).catch(() => '')}`); else log.push('  이미지 공유 파일: ' + sh[0][2] + ' ' + Math.round(sh[0][1] / 1024) + 'KB'); }
          } }
        // 기록 지우기 / 다시하기
        await page.evaluate(() => Array.from(document.querySelectorAll('button')).find(b => /다시 하기/.test(b.textContent)).click()); await sleep(500);
        const back = await page.$eval('#uname', i => i.value); if (back !== '김민수') P(`${tag} 다시 하기 후 이름 유지 안 됨 (${back})`);
      }
    } catch (e) { P(`${tag} 예외 @${where}: ${e.message}`); await page.screenshot({ path: path.join(SHOT, `${tag.replace(/\//g, '_')}_ERROR.png`) }).catch(() => {}); }
    errs.forEach(x => P(`${tag} ${x}`));
    await page.close();
  }
  await browser.close(); server.close();
  console.log('\n================ 요약 ================');
  console.log(log.join('\n'));
  console.log(problems.length ? `\n발견된 문제 ${problems.length}건:\n` + problems.map(x => ' - ' + x).join('\n') : '\n문제 없음');
  fs.writeFileSync(path.join(ROOT, 'out', 'e2e_result.txt'), problems.join('\n') || 'OK');
  process.exit(problems.length ? 1 : 0);
}
run().catch(e => { console.error('시험 도구 오류', e); process.exit(2); });
