// 배포 도구(tools/deploy-tool.html)를 실제 크롬 엔진에서 가짜 GitHub 서버로 시험
// 실행: node tests/deploy_e2e.js
const fs = require('fs'), path = require('path'), crypto = require('crypto'), cp = require('child_process'), os = require('os');
const chromium = require('@sparticuz/chromium').default || require('@sparticuz/chromium');
const puppeteer = require('puppeteer-core');
const ROOT = path.join(__dirname, '..'), TOOL = 'file://' + path.join(ROOT, 'tools', 'deploy-tool.html'), SHOT = path.join(ROOT, 'out', 'shots');
fs.mkdirSync(SHOT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const problems = [], P = m => { problems.push(m); console.log('  !! ' + m); }, OK = m => console.log('  ok ' + m);
const gitSha = b => crypto.createHash('sha1').update(Buffer.concat([Buffer.from('blob ' + b.length + '\0'), b])).digest('hex');

// ------------------------------------------------------------ 시험용 zip 만들기
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zips-'));
function makeZips() {
  const py = `
import zipfile, os, sys
root = sys.argv[1]; out = sys.argv[2]
def files():
    for d, ds, fs in os.walk(root):
        ds[:] = [x for x in ds if x not in ('node_modules', 'dist', 'out', '__pycache__', '.git')]
        for f in fs:
            p = os.path.join(d, f); yield os.path.relpath(p, root).replace(os.sep, '/'), p
junk = [('__MACOSX/._x', b'junk'), ('.DS_Store', b'junk'), ('node_modules/a/index.js', b'x'), ('dist/old.html', b'x'), ('Thumbs.db', b'x')]
with zipfile.ZipFile(out + '/A_root.zip', 'w', zipfile.ZIP_DEFLATED) as z:
    for n, p in files(): z.write(p, n)
    for n, b in junk: z.writestr(n, b)
with zipfile.ZipFile(out + '/B_nested.zip', 'w', zipfile.ZIP_DEFLATED) as z:
    for n, p in files(): z.write(p, 'bible-study-main/' + n)
with zipfile.ZipFile(out + '/D_stored.zip', 'w', zipfile.ZIP_STORED) as z:
    for n, p in files(): z.write(p, n)
with zipfile.ZipFile(out + '/F_update.zip', 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('chapters/ch4.json', '{"num":4,"title":"새 장 시험"}')
    z.write(os.path.join(root, 'chapters/ch2.json'), 'chapters/ch2.json')
with zipfile.ZipFile(out + '/G_korean.zip', 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('chapters/한글 파일 이름.json', '{"a":"가나다"}')
open(out + '/E_bad.zip', 'wb').write(b'this is not a zip file at all')
`;
  fs.writeFileSync(path.join(tmp, 'mk.py'), py);
  const r = cp.spawnSync('python3', [path.join(tmp, 'mk.py'), ROOT, tmp], { encoding: 'utf8' }); if (r.status !== 0) throw new Error(r.stderr);
}

// ------------------------------------------------------------ 가짜 GitHub
function FakeGH() {
  const s = { token: 'github_pat_good', blobs: {}, trees: {}, commits: {}, head: null, runsCalls: 0, rejectPatch: false, noPush: false, wfBlock: false, failFirst: false, rerunDone: false, afterRerun: 0, noActionsWrite: false, log: [] };
  function treeSha(map) { return crypto.createHash('sha1').update(JSON.stringify(Object.keys(map).sort().map(k => [k, map[k]]))).digest('hex'); }
  function addBlob(buf) { const sha = gitSha(buf); s.blobs[sha] = buf; return sha; }
  function addTree(map) { const sha = treeSha(map); s.trees[sha] = Object.assign({}, map); return sha; }
  function addCommit(message, tree, parents) { const sha = crypto.createHash('sha1').update(message + tree + parents.join() + Math.random()).digest('hex'); s.commits[sha] = { sha, message, tree, parents }; return sha; }
  s.reset = () => { s.blobs = {}; s.trees = {}; s.commits = {}; const rb = addBlob(Buffer.from('# bible-study\n')); const t = addTree({ 'README.md': rb }); s.head = addCommit('Initial commit', t, []); s.runsCalls = 0; s.log = []; s.rejectPatch = false; s.noPush = false; s.wfBlock = false; s.failFirst = false; s.rerunDone = false; s.afterRerun = 0; s.noActionsWrite = false; };
  s.files = () => { const m = s.trees[s.commits[s.head].tree], o = {}; for (const p in m) o[p] = s.blobs[m[p]]; return o; };
  s.reset();
  s.handle = (method, url, headers, body) => {
    const u = new URL(url), p = u.pathname.replace(/^\/repos\/appcafemaker-dk\/bible-study/, '');
    const J = (code, obj) => ({ status: code, body: JSON.stringify(obj) });
    if (!url.startsWith('https://api.github.com/repos/appcafemaker-dk/bible-study') && !(p === '' )) return J(404, { message: 'Not Found' });
    const auth = (headers['authorization'] || '').replace('Bearer ', '');
    if (auth !== s.token && auth !== 'github_pat_nowf') return J(401, { message: 'Bad credentials' });
    s.log.push(method + ' ' + p);
    const b = body ? JSON.parse(body) : null;
    if (method === 'GET' && p === '') return J(200, { full_name: 'appcafemaker-dk/bible-study', private: false, permissions: { push: !s.noPush }, default_branch: 'main' });
    if (method === 'GET' && p === '/git/ref/heads/main') return J(200, { object: { sha: s.head } });
    let m;
    if (method === 'GET' && (m = p.match(/^\/git\/commits\/(\w+)$/))) { const c = s.commits[m[1]]; return c ? J(200, { sha: c.sha, message: c.message, tree: { sha: c.tree }, committer: { date: '2026-12-03T10:00:00Z' } }) : J(404, { message: 'Not Found' }); }
    if (method === 'GET' && (m = p.match(/^\/git\/trees\/(\w+)$/))) { const c = s.commits[m[1]]; const t = c ? s.trees[c.tree] : s.trees[m[1]]; return t ? J(200, { truncated: false, tree: Object.keys(t).map(k => ({ path: k, type: 'blob', sha: t[k] })) }) : J(404, { message: 'Not Found' }); }
    if (method === 'POST' && p === '/git/blobs') return J(201, { sha: addBlob(Buffer.from(b.content, 'base64')) });
    if (method === 'POST' && p === '/git/trees') {
      if (s.wfBlock && b.tree.some(x => /^\.github\/workflows\//.test(x.path))) return J(403, { message: 'refusing to allow a Personal Access Token to create or update workflow `.github/workflows/deploy.yml` without `workflow` scope' });
      const map = Object.assign({}, s.trees[b.base_tree]); b.tree.forEach(x => { if (x.sha === null) delete map[x.path]; else map[x.path] = x.sha; }); return J(201, { sha: addTree(map) });
    }
    if (method === 'POST' && p === '/git/commits') return J(201, { sha: addCommit(b.message, b.tree, b.parents) });
    if (method === 'PATCH' && p === '/git/refs/heads/main') {
      if (s.rejectPatch || s.commits[b.sha].parents[0] !== s.head) return J(422, { message: 'Update is not a fast forward' });
      s.head = b.sha; return J(200, { object: { sha: b.sha } });
    }
    if (method === 'GET' && p === '/actions/runs/777/jobs') return J(200, { jobs: [{ name: 'deploy', conclusion: 'failure', steps: [{ name: 'Pages 설정', conclusion: 'failure' }, { name: '사이트 배포', conclusion: 'skipped' }] }] });
    if (method === 'POST' && p === '/actions/runs/777/rerun-failed-jobs') { if (s.noActionsWrite) return J(403, { message: 'Resource not accessible by personal access token' }); s.rerunDone = true; return { status: 201, body: '' }; }
    if (method === 'GET' && p.startsWith('/actions/runs') && s.failFirst) { s.runsCalls++; let runs;
      if (!s.rerunDone) runs = s.runsCalls < 2 ? [] : [{ id: 777, status: 'completed', conclusion: 'failure' }];
      else { s.afterRerun++; runs = s.afterRerun < 2 ? [{ id: 777, status: 'completed', conclusion: 'failure' }] : s.afterRerun < 3 ? [{ id: 777, status: 'queued' }] : [{ id: 777, status: 'completed', conclusion: 'success' }]; }
      return J(200, { workflow_runs: runs }); }
    if (method === 'GET' && p.startsWith('/actions/runs')) { s.runsCalls++; const st = s.runsCalls < 2 ? [] : s.runsCalls < 3 ? [{ status: 'in_progress' }] : [{ status: 'completed', conclusion: 'success' }]; return J(200, { workflow_runs: st }); }
    return J(404, { message: 'Not Found ' + method + ' ' + p });
  };
  return s;
}

async function run() {
  makeZips();
  const gh = FakeGH();
  const browser = await puppeteer.launch({ executablePath: await chromium.executablePath(), args: [...chromium.args, '--no-sandbox', '--allow-file-access-from-files'], headless: 'shell' });
  const external = [];
  async function newPage(vp) {
    const page = await browser.newPage(); await page.setViewport(vp || { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await page.setRequestInterception(true);
    const errs = []; page.on('pageerror', e => errs.push('pageerror: ' + e.message)); page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text()); });
    page.on('request', req => {
      const url = req.url(), h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PATCH,OPTIONS' };
      if (url.startsWith('file://')) return req.continue();
      if (url.startsWith('https://api.github.com')) {
        if (req.method() === 'OPTIONS') return req.respond({ status: 204, headers: h });
        const r = gh.handle(req.method(), url, req.headers(), req.postData()); return req.respond({ status: r.status, headers: Object.assign({ 'content-type': 'application/json' }, h), body: r.body });
      }
      external.push(url); req.abort();
    });
    page.__errs = errs; return page;
  }
  const txt = (page, sel) => page.$eval(sel, e => e.textContent).catch(() => '');
  async function connect(page, token, remember) {
    await page.goto(TOOL); await page.evaluate(() => localStorage.clear()); await page.reload();
    await page.$eval('#token', (e, t) => { e.value = t; }, token); if (remember) await page.click('#remember');
    await page.click('#connect'); await page.waitForFunction(() => /연결됐어요|올바르지|권한|찾을 수|오류|연결할 수/.test(document.getElementById('m1').textContent), { timeout: 8000 });
  }
  async function pickZip(page, name) {
    const inp = await page.$('#zip'); await inp.uploadFile(path.join(tmp, name));
    await page.waitForFunction(() => { const t = document.getElementById('m3').textContent; return /확인 완료|올릴 변경이 없어요|읽지 못했어요|하나도 없어요|이름의 파일/.test(t); }, { timeout: 15000 });
  }
  const counts = page => page.evaluate(() => [+nNew.textContent, +nChg.textContent, +nSame.textContent]);
  async function upload(page) {
    await page.click('#sure'); const dis = await page.$eval('#go', b => b.disabled); if (dis) throw new Error('확인 체크 후에도 업로드 버튼이 비활성');
    await page.click('#go'); await page.waitForFunction(() => /업로드 완료|바뀌었어요|권한|오류|찾을 수|올바르지|연결할 수/.test(document.getElementById('m4').textContent), { timeout: 20000 });
    return txt(page, '#m4');
  }
  const srcFiles = () => { const o = {}; (function walk(d, pre) { for (const f of fs.readdirSync(d)) { if (['node_modules', 'dist', 'out', '__pycache__', '.git'].includes(f)) continue; const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p, pre + f + '/'); else o[pre + f] = fs.readFileSync(p); } })(ROOT, ''); return o; };

  // ---- 1. 단위: inflate / sha1 / crc / 한글 이름 (실제 파이썬 zip 으로)
  console.log('\n== 단위 시험 (압축 해제·해시)');
  { const page = await newPage(); await page.goto(TOOL);
    for (const zn of ['A_root.zip', 'D_stored.zip', 'G_korean.zip']) {
      const b64 = fs.readFileSync(path.join(tmp, zn)).toString('base64');
      const res = await page.evaluate((b64) => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        const T = window.__deployTest, z = T.parseZip(u.buffer), out = []; z.entries.forEach(e => { if (/\/$/.test(e.name)) return; const d = T.readEntry(z, e); out.push([e.name, e.method, d.length, T.gitBlobSha(d), Array.from(d.slice(0, 40))]); }); return out; }, b64);
      let bad = 0; const src = srcFiles();
      for (const [name, method, len, sha, head] of res) { const s = src[name]; if (s) { if (gitSha(s) !== sha || s.length !== len) { bad++; P(`${zn}: ${name} 내용 불일치`); } } else if (name === 'chapters/한글 파일 이름.json') { if (len !== 17) P(`${zn} 한글 이름 파일 크기 ${len}`); } }
      const methods = [...new Set(res.map(r => r[1]))].join(',');
      if (!bad) OK(`${zn}: ${res.length}개 파일 압축 해제·해시 일치 (방식 ${methods})`);
    }
    const ref = await page.evaluate(async () => { const d = new TextEncoder().encode('hello 가나다'.repeat(1000)); const a = window.__deployTest.sha1(d); const b = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-1', d))).map(x => x.toString(16).padStart(2, '0')).join(''); return a === b; });
    ref ? OK('자체 SHA-1 = 브라우저 SHA-1') : P('SHA-1 불일치');
    await page.close(); }

  // ---- 2. 연결: 잘못된 토큰 / 권한 없음 / 정상
  console.log('\n== 연결');
  { const page = await newPage();
    await page.goto(TOOL);
    const disabled = await page.evaluate(() => ['c2', 'c3', 'c4'].map(i => document.getElementById(i).classList.contains('off')));
    if (!disabled.every(Boolean)) P('처음에 2~4단계가 잠겨 있지 않음'); else OK('처음에는 2~4단계 잠김');
    const def = await page.evaluate(() => [owner.value, repo.value, branch.value].join('/')); def === 'appcafemaker-dk/bible-study/main' ? OK('기본 위치 자동 입력') : P('기본 위치 오류 ' + def);
    await shotTool(page, 'tool_00_start');
    await connect(page, 'wrong'); let m = await txt(page, '#m1'); /올바르지 않거나/.test(m) ? OK('잘못된 토큰 안내: ' + m.slice(0, 30)) : P('잘못된 토큰 안내 이상: ' + m);
    gh.noPush = true; await connect(page, gh.token); const t = await txt(page, '#target'); /쓰기 권한.*없음/.test(t) ? OK('쓰기 권한 없음 경고') : P('쓰기 권한 없음 표시 안 됨'); gh.noPush = false;
    await pickZip(page, 'A_root.zip'); const dis2 = await page.$eval('#go', b => b.disabled); await page.click('#sure'); const dis3 = await page.$eval('#go', b => b.disabled); dis3 ? OK('쓰기 권한 없으면 업로드 불가') : P('쓰기 권한이 없는데 업로드 버튼 활성'); 
    await connect(page, gh.token); m = await txt(page, '#m1'); /연결됐어요/.test(m) ? OK('정상 연결') : P('정상 연결 실패: ' + m);
    const tg = await txt(page, '#target'); /appcafemaker-dk\/bible-study\s*·\s*main/.test(tg) && /공개 저장소/.test(tg) ? OK('올릴 위치(계정/저장소/브랜치) 표시') : P('올릴 위치 표시 이상: ' + tg);
    const stored = await page.evaluate(() => localStorage.getItem('esther-deploy-token')); stored === null ? OK('기본값: 토큰을 저장하지 않음') : P('토큰이 저장됨');
    await connect(page, gh.token, true); const stored2 = await page.evaluate(() => localStorage.getItem('esther-deploy-token')); stored2 === gh.token ? OK('“기억하기” 체크 시에만 저장') : P('기억하기 저장 안 됨');
    await page.click('#forget'); const st3 = await page.evaluate(() => localStorage.getItem('esther-deploy-token')); st3 === null ? OK('저장된 토큰 지우기') : P('토큰 지우기 실패');
    if (page.__errs.length) P('연결 화면 오류: ' + page.__errs.join(' | ')); await page.close(); }

  // ---- 3. 업로드: 정상 (junk 제외, README 덮어쓰기)
  console.log('\n== 업로드 A (루트에 파일이 있는 zip)');
  { gh.reset(); const page = await newPage(); await connect(page, gh.token); await pickZip(page, 'A_root.zip');
    const c = await counts(page), src = srcFiles(), n = Object.keys(src).length;
    c[0] + c[1] + c[2] === n ? OK(`미리보기 합계 ${n}개 (새 ${c[0]} / 바뀜 ${c[1]} / 동일 ${c[2]})`) : P(`미리보기 합계 불일치 ${c} vs ${n}`);
    c[1] === 1 ? OK('README.md만 “바뀜”으로 표시') : P('바뀜 개수 이상 ' + c[1]);
    const skip = await txt(page, '#skipSum'); /제외된 파일 5개/.test(skip) ? OK('불필요 파일 5개 제외: ' + skip) : P('제외 목록 이상: ' + skip);
    const dis = await page.$eval('#go', b => b.disabled); dis ? OK('확인 체크 전에는 업로드 버튼 비활성') : P('확인 체크 없이 업로드 가능');
    await shotTool(page, 'tool_01_preview');
    const before = gh.head, msg = await upload(page); /업로드 완료/.test(msg) ? OK('업로드 완료 메시지') : P('업로드 실패: ' + msg);
    const files = gh.files(); let bad = 0; for (const k in src) if (!files[k] || !files[k].equals(src[k])) { bad++; P('저장소 내용 불일치: ' + k); }
    for (const k in files) if (!(k in src) && k !== 'README.md') { bad++; P('저장소에 불필요 파일: ' + k); }
    if (!bad) OK(`저장소에 ${Object.keys(files).length}개 파일, 내용 모두 일치`);
    const c2 = gh.commits[gh.head]; c2.parents[0] === before && gh.head !== before ? OK('커밋 1개로 올라감(부모=이전 커밋)') : P('커밋 구조 이상');
    const nb = gh.log.filter(l => l.startsWith('POST /git/commits')).length; nb === 1 ? OK('커밋 호출 1회') : P('커밋이 ' + nb + '회');
    await page.waitForFunction(() => /끝났어요/.test((document.getElementById('runst') || {}).textContent || ''), { timeout: 20000 }).then(() => OK('배포(Actions) 진행 상황이 “끝났어요”까지 갱신')).catch(() => P('Actions 진행 상황 갱신 안 됨: ' + document_txt()));
    await shotTool(page, 'tool_02_done');
    // 같은 zip 다시: 변경 없음
    await pickZip(page, 'A_root.zip'); const m2 = await txt(page, '#m3'), c3 = await counts(page);
    /올릴 변경이 없어요/.test(m2) && c3[0] === 0 && c3[1] === 0 ? OK('같은 zip 재선택 → “변경 없음”') : P('재선택 결과 이상: ' + m2 + ' ' + c3);
    await page.click('#sure').catch(() => {}); const dis4 = await page.$eval('#go', b => b.disabled); dis4 ? OK('변경 없으면 업로드 불가') : P('변경이 없는데 업로드 가능');
    function document_txt() { return ''; }
    if (page.__errs.length) P('업로드 A 화면 오류: ' + page.__errs.join(' | ')); await page.close(); }

  // ---- 4. 중첩 폴더 zip
  console.log('\n== 업로드 B (맨 바깥 폴더로 감싼 zip)');
  { gh.reset(); const page = await newPage(); await connect(page, gh.token); await pickZip(page, 'B_nested.zip');
    const vis = await page.$eval('#rootOpt', e => !e.classList.contains('hide')); vis ? OK('바깥 폴더 제거 옵션 표시') : P('바깥 폴더 옵션 미표시');
    const first = await page.$$eval('#flist li span:last-child', s => s.map(x => x.textContent)); first.some(p => p.startsWith('bible-study-main/')) ? P('바깥 폴더가 제거되지 않음') : OK('기본값으로 바깥 폴더 제거');
    await upload(page); const f = gh.files(); Object.keys(f).some(k => k.startsWith('bible-study-main/')) ? P('저장소에 바깥 폴더가 올라감') : (f['build.py'] ? OK('저장소 맨 위에 build.py 위치') : P('build.py 없음'));
    await page.close(); }

  // ---- 5. stored(무압축) zip, 한글 파일명, 부분 업데이트, 삭제 옵션
  console.log('\n== 업로드 D/F/G (무압축, 부분 업데이트, 한글 이름)');
  { gh.reset(); const page = await newPage(); await connect(page, gh.token);
    await pickZip(page, 'D_stored.zip'); await upload(page); const n1 = Object.keys(gh.files()).length; n1 > 10 ? OK('무압축 zip 업로드 ' + n1 + '개') : P('무압축 zip 실패');
    await pickZip(page, 'F_update.zip'); const c = await counts(page); c[0] === 1 && c[2] === 1 ? OK(`부분 업데이트 미리보기: 새 ${c[0]} / 동일 ${c[2]}`) : P('부분 업데이트 개수 이상 ' + c);
    const delTxt = await txt(page, '#delRow'); OK('삭제 옵션 문구: ' + delTxt.trim().slice(0, 36));
    await upload(page); const f = gh.files(); f['chapters/ch4.json'] && f['build.py'] ? OK('삭제 옵션 끔: 다른 파일 유지') : P('부분 업데이트가 다른 파일을 지움');
    await pickZip(page, 'F_update.zip'); await page.click('#del'); const c2 = await counts(page); await page.click('#sure').catch(() => {}); 
    await page.waitForFunction(() => !document.getElementById('go').disabled || true); 
    const d2 = await page.$eval('#go', b => b.disabled);
    // 같은 내용이라 새/바뀜 0 이지만 삭제 대상이 있으므로 업로드 가능해야 함
    !d2 ? OK('삭제 옵션 켜면 변경 없어도 삭제만으로 업로드 가능') : P('삭제 옵션 켰는데 업로드 불가');
    await page.click('#go'); await page.waitForFunction(() => /업로드 완료|오류/.test(document.getElementById('m4').textContent), { timeout: 15000 });
    const f2 = gh.files(); Object.keys(f2).length === 2 && f2['chapters/ch4.json'] && f2['chapters/ch2.json'] ? OK('삭제 옵션 켬: zip에 없는 파일 삭제됨 (남은 파일 2개)') : P('삭제 결과 이상: ' + Object.keys(f2));
    await pickZip(page, 'G_korean.zip'); await upload(page); gh.files()['chapters/한글 파일 이름.json'] ? OK('한글 파일 이름 업로드') : P('한글 파일 이름 누락');
    await page.close(); }

  // ---- 6. 충돌/오류
  console.log('\n== 오류 처리');
  { gh.reset(); const page = await newPage(); await connect(page, gh.token);
    await pickZip(page, 'E_bad.zip').catch(() => {}); const m = await txt(page, '#m3'); /zip을 읽지 못했어요|zip 파일이 아니거나/.test(m) ? OK('잘못된 zip 안내: ' + m.slice(0, 40)) : P('잘못된 zip 안내 이상: ' + m);
    await pickZip(page, 'A_root.zip');
    // 미리보기 후 다른 사람이 저장소를 바꿈
    const rb = Buffer.from('changed elsewhere'); const sha = gitSha(rb); gh.blobs[sha] = rb; const t = gh.trees[gh.commits[gh.head].tree]; const nt = Object.assign({}, t, { 'x.txt': sha }); const ntsha = crypto.randomBytes(20).toString('hex'); gh.trees[ntsha] = nt; const old = gh.head; const nc = crypto.randomBytes(20).toString('hex'); gh.commits[nc] = { sha: nc, message: 'other', tree: ntsha, parents: [old] }; gh.head = nc;
    const msg = await upload(page); /그 사이에 저장소가 바뀌었어요/.test(msg) ? OK('업로드 직전 변경 감지 → 중단: ' + msg.slice(0, 30)) : P('충돌 감지 실패: ' + msg);
    gh.log.some(l => l.startsWith('POST /git/blobs')) ? P('충돌인데 파일이 올라감') : OK('충돌 시 아무것도 올리지 않음');
    await page.close(); }
  { gh.reset(); const page = await newPage(); await connect(page, gh.token); await pickZip(page, 'A_root.zip'); gh.rejectPatch = true;
    const msg = await upload(page); /그 사이에 저장소가 바뀌었어요/.test(msg) && gh.commits[gh.head].message === 'Initial commit' ? OK('마지막 단계 충돌(422) → 안내하고 브랜치는 그대로') : P('PATCH 충돌 처리 이상: ' + msg); await page.close(); }
  { gh.reset(); gh.wfBlock = true; const page = await newPage(); await connect(page, gh.token); await pickZip(page, 'A_root.zip');
    const warn = await txt(page, '#m3'); /Workflows 권한 필요/.test(warn) ? OK('설정 파일 포함 시 사전 경고') : P('사전 경고 없음: ' + warn);
    const msg = await upload(page); /Workflows/.test(msg) ? OK('Workflows 권한 오류 안내: ' + msg.slice(0, 40)) : P('권한 오류 안내 이상: ' + msg);
    const btn = await page.$eval('#go', b => b.disabled); !btn ? OK('실패 후 다시 시도 가능') : P('실패 후 버튼이 잠김'); await page.close(); }

  // ---- 6-2. 배포 실패 → 원인 안내 → 다시 실행 / 업로드 실패 → 다시 시도
  console.log('\n== 재시도 버튼');
  { gh.reset(); gh.failFirst = true; const page = await newPage(); await connect(page, gh.token); await page.evaluate(() => window.__deployTest.setPollMs(300)); await pickZip(page, 'A_root.zip'); await upload(page);
    await page.waitForSelector('#runact .btn.pri', { timeout: 15000 }).catch(() => {});
    const st = await txt(page, '#runst'), act = await txt(page, '#runact');
    /실패한 단계: Pages 설정/.test(st) ? OK('실패한 단계 이름 표시: ' + st.slice(0, 40)) : P('실패 단계 표시 이상: ' + st);
    /Settings → Pages → Source/.test(act) ? OK('Pages 설정 문제 해결 안내 표시') : P('해결 안내 없음: ' + act.slice(0, 60));
    await page.click('#runact .btn.pri'); await page.waitForFunction(() => /끝났어요/.test((document.getElementById('runst') || {}).textContent || ''), { timeout: 15000 }).then(() => OK('“다시 실행” 후 배포 성공까지 추적')).catch(async () => P('다시 실행 결과 추적 실패: ' + await txt(page, '#runst')));
    gh.log.some(l => l.includes('rerun-failed-jobs')) ? OK('다시 실행 API 호출됨') : P('다시 실행 API 미호출');
    await page.close(); }
  { gh.reset(); gh.failFirst = true; gh.noActionsWrite = true; const page = await newPage(); await connect(page, gh.token); await page.evaluate(() => window.__deployTest.setPollMs(300)); await pickZip(page, 'A_root.zip'); await upload(page);
    await page.waitForSelector('#runact .btn.pri', { timeout: 15000 }).catch(() => {}); await page.click('#runact .btn.pri'); await sleep(800);
    const m = await txt(page, '#runst'), href = await page.$eval('#runact a.btn', a => a.href).catch(() => '');
    /Actions 쓰기 권한/.test(m) ? OK('다시 실행 권한이 없을 때 안내') : P('권한 없음 안내 이상: ' + m); /actions\/runs\/777/.test(href) ? OK('Actions 화면 열기 링크 제공') : P('링크 이상 ' + href); await page.close(); }
  { gh.reset(); const page = await newPage(); await connect(page, gh.token); await pickZip(page, 'A_root.zip'); gh.rejectPatch = true;
    const msg = await upload(page); const vis = await page.$eval('#retryBox', e => !e.classList.contains('hide')); vis ? OK('업로드 실패 시 “다시 시도” 버튼 표시') : P('다시 시도 버튼 미표시 (' + msg + ')');
    gh.rejectPatch = false; await page.click('#retryUp'); await page.waitForFunction(() => /업로드 완료/.test(document.getElementById('m4').textContent), { timeout: 20000 }).then(() => OK('문제 해결 후 다시 시도 → 업로드 완료')).catch(async () => P('다시 시도 실패: ' + await txt(page, '#m4')));
    const f = gh.files(), src = srcFiles(); let bad = 0; for (const k in src) if (!f[k] || !f[k].equals(src[k])) { bad++; P('재시도 후 내용 불일치 ' + k); } if (!bad) OK('재시도 후 저장소 내용 모두 일치');
    const hidden = await page.$eval('#retryBox', e => e.classList.contains('hide')); hidden ? OK('성공 후 다시 시도 버튼 숨김') : P('성공 후에도 버튼이 보임'); await page.close(); }
  { gh.reset(); const page = await newPage(); await connect(page, gh.token); await pickZip(page, 'A_root.zip'); gh.rejectPatch = true; await upload(page);
    await page.$eval('#token', e => { e.value = 'github_pat_expired'; }); await page.click('#retryUp'); await sleep(800); const m = await txt(page, '#m4');
    /올바르지 않거나/.test(m) ? OK('재시도 중 토큰 오류 안내') : P('토큰 오류 안내 이상: ' + m); await page.close(); }

  // ---- 7. 화면 크기별 레이아웃/가로 넘침/외부 요청
  console.log('\n== 화면 크기');
  for (const [name, vp] of [['폰360', { width: 360, height: 640, deviceScaleFactor: 2, isMobile: true, hasTouch: true }], ['폰390', { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }], ['PC', { width: 1280, height: 800, deviceScaleFactor: 1 }]]) {
    gh.reset(); const page = await newPage(vp); await connect(page, gh.token); await pickZip(page, 'A_root.zip');
    const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth, small: Array.from(document.querySelectorAll('button,input[type=text],input[type=password]')).filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 36 && !e.classList.contains('link'); }).map(e => e.id || e.textContent.slice(0, 8)) }));
    o.sw <= o.iw + 1 ? OK(`${name}: 가로 넘침 없음`) : P(`${name}: 가로 스크롤 ${o.sw}>${o.iw}`);
    if (o.small.length) P(`${name}: 작은 터치 영역 ${o.small}`);
    await page.screenshot({ path: path.join(SHOT, `tool_${name}.png`), fullPage: name !== 'PC' }); await page.close();
  }
  external.length ? P('외부 요청 발생: ' + [...new Set(external)].join(', ')) : OK('api.github.com 외 외부 요청 없음');

  await browser.close();
  console.log(problems.length ? `\n발견된 문제 ${problems.length}건:\n` + problems.map(x => ' - ' + x).join('\n') : '\n문제 없음');
  process.exit(problems.length ? 1 : 0);
  async function shotTool(page, n) { await page.screenshot({ path: path.join(SHOT, n + '.png'), fullPage: true }); }
}
run().catch(e => { console.error('시험 도구 오류', e); process.exit(2); });
