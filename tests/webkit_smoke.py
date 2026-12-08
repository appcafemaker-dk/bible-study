# WebKit(사파리 계열 엔진, WebKitGTK)으로 활동지를 끝까지 눌러 보는 시험
# 실행: xvfb-run -a python3 tests/webkit_smoke.py [장번호]
import sys, os, time, json, threading, http.server, socketserver, functools
from selenium import webdriver
from selenium.webdriver.webkitgtk.options import Options
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
DIST = os.path.join(ROOT, 'dist'); SHOT = os.path.join(ROOT, 'out', 'shots'); os.makedirs(SHOT, exist_ok=True)
INJECT = b"<script>window.__errs=[];window.addEventListener('error',function(e){window.__errs.push('error: '+e.message+' @'+e.lineno)});window.addEventListener('unhandledrejection',function(e){window.__errs.push('reject: '+(e.reason&&e.reason.message||e.reason))});</script>"

class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=DIST, **k)
    def log_message(self, *a): pass
    def do_GET(self):
        p = self.translate_path(self.path.split('?')[0])
        if p.endswith('.html') and os.path.exists(p):
            data = open(p, 'rb').read().replace(b'<head>', b'<head>' + INJECT, 1)
            self.send_response(200); self.send_header('Content-Type', 'text/html; charset=utf-8'); self.send_header('Content-Length', str(len(data))); self.end_headers(); self.wfile.write(data)
        else: super().do_GET()

problems = []
def P(m): problems.append(m); print('  !! ' + m)
def OK(m): print('  ok ' + m)

def main():
    num = sys.argv[1] if len(sys.argv) > 1 else '3'
    ch = json.load(open(os.path.join(ROOT, 'chapters', 'ch%s.json' % num), encoding='utf-8'))
    srv = socketserver.TCPServer(('127.0.0.1', 0), H); port = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    o = Options(); o.binary_location = '/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser'; o.add_argument('--automation')
    d = webdriver.WebKitGTK(options=o); d.set_window_size(430, 900)
    def js(s, *a): return d.execute_script(s, *a)
    def q(sel): return d.find_elements(By.CSS_SELECTOR, sel)
    def click(el): js('arguments[0].scrollIntoView({block:"center"})', el); time.sleep(.08); el.click()
    def nxt():
        for _ in range(60):
            if not js('return document.getElementById("next").disabled'): break
            time.sleep(.1)
        else: raise Exception('다음 버튼 비활성: ' + js('return document.getElementById("stage").innerText.slice(0,80)'))
        d.find_element(By.ID, 'next').click(); time.sleep(.55)
    try:
        d.get('http://127.0.0.1:%d/ch%s.html' % (port, num)); time.sleep(1.2)
        print('엔진:', js('return navigator.userAgent'))
        feats = js('''return {AudioContext: !!(window.AudioContext||window.webkitAudioContext), toBlob: !!HTMLCanvasElement.prototype.toBlob, share: typeof navigator.share, canShare: typeof navigator.canShare,
          clipboard: !!(navigator.clipboard&&navigator.clipboard.writeText), secure: window.isSecureContext, ResizeObserver: typeof ResizeObserver, localStorage: (function(){try{localStorage.setItem('t','1');localStorage.removeItem('t');return true}catch(e){return false}})(),
          cssMax: CSS.supports('font-size','max(16px,1rem)'), cssGrid: CSS.supports('display','grid'), clip: CSS.supports('clip-path','polygon(0 0,1px 1px,0 1px)'), env: CSS.supports('padding-top','env(safe-area-inset-top)'), colorMix: CSS.supports('color','color-mix(in srgb, red 50%, white)')}''')
        print('기능 지원:', feats)
        if js('return (window.__errs||[]).length'): P('시작 화면 오류: %s' % js('return window.__errs'))
        if not q('.num'): P('시작 화면이 그려지지 않음'); raise SystemExit
        d.find_element(By.ID, 'uname').send_keys('김민수'); me = int(num) % 5; click(q('.num')[me]); time.sleep(.2); d.save_screenshot(os.path.join(SHOT, 'webkit_ch%s_start.png' % num)); nxt()
        for st in ch['steps']:
            t = st['type']
            if t == 'write':
                for el in q('#stage input[type=text], #stage textarea'): el.send_keys('웹킷시험')
                b = q('#stage .btn.pri.blk')
                if b: click(b[0]); time.sleep(1.4)
            elif t == 'lot':
                click(q('#stage .btn.pri.blk')[0])
                for _ in range(80):
                    if q('#stage .mo.fin'): break
                    time.sleep(.1)
                else: P('제비 뽑기가 끝나지 않음')
                d.save_screenshot(os.path.join(SHOT, 'webkit_ch%s_lot.png' % num))
            elif t == 'quiz':
                idx = me if me < len(st['items']) else 0; card = q('#stage .nc')[idx]
                if 'open' not in card.get_attribute('class'): click(card.find_element(By.CSS_SELECTOR, 'button'))
                inp = card.find_element(By.CSS_SELECTOR, 'input'); inp.send_keys('틀림'); card.find_element(By.CSS_SELECTOR, '.btn.pri').click(); time.sleep(.2)
                inp.clear(); inp.send_keys(st['items'][idx]['a'][0]); card.find_element(By.CSS_SELECTOR, '.btn.pri').click(); time.sleep(.3)
                if 'solved' not in card.get_attribute('class'): P('퀴즈 정답 처리 안 됨')
            elif t == 'ox':
                for k, it in enumerate(st['items']):
                    click(q('#stage .ox.o' if it['a'] else '#stage .ox.x')[0]); time.sleep(.25); nxt()
                continue
            elif t == 'blanks':
                chips = q('#stage .chips .wc'); bl = q('#stage .blank')
                for i, a in enumerate(st['ans']):
                    click(q('#stage .chips .wc')[st['bank'].index(a)]); click(q('#stage .blank')[i]); time.sleep(.2)
                time.sleep(.8)
            elif t == 'match':
                L = q('#stage .col.l .node'); R = q('#stage .col.r .node')
                for i, a in enumerate(st['ans']): click(L[i]); click(R[a]); time.sleep(.2)
                time.sleep(.9)
                if len(q('#stage .wires path')) != len(st['ans']): P('연결선 개수 이상')
            elif t == 'spectrum': click(q('#stage .sp')[3]); time.sleep(.2)
            elif t == 'cards':
                heads = q('#stage .nc > button'); click(heads[1]); ta = q('#stage .nc.mine textarea')
                mine = q('#stage .nc.mine')[0]
                if 'open' not in mine.get_attribute('class'): click(mine.find_element(By.CSS_SELECTOR, 'button'))
                ta = mine.find_elements(By.CSS_SELECTOR, 'textarea')
                if ta: ta[0].send_keys('웹킷 메모')
            if js('return (window.__errs||[]).length'): P('%s 단계 오류: %s' % (t, js('return window.__errs')))
            nxt()
        time.sleep(.6); d.save_screenshot(os.path.join(SHOT, 'webkit_ch%s_done.png' % num))
        if '수고했어요' not in js('return document.getElementById("stage").innerText'): P('완료 화면 도달 실패')
        rep = js('return document.querySelector(".rep").textContent')
        OK('완료 화면 도달, 결과 글 %d자' % len(rep)) if '김민수' in rep else P('결과에 이름 없음')
        # 이미지 생성
        btns = q('#stage .btn.blk'); labels = [b.text for b in btns]
        i = next((i for i, l in enumerate(labels) if '이미지로 저장' in l), -1)
        if i < 0: P('이미지 버튼 없음: %s' % labels)
        else:
            click(btns[i]); t0 = time.time()
            for _ in range(150):
                if q('#stage .imgprev img'): break
                time.sleep(.1)
            else: P('이미지 미리보기가 만들어지지 않음')
            if q('#stage .imgprev img'):
                info = js('var im=document.querySelector("#stage .imgprev img");return [im.naturalWidth,im.naturalHeight,im.src.slice(0,12)]')
                OK('이미지 생성 %.1f초, %sx%s, src=%s' % (time.time() - t0, info[0], info[1], info[2])) if info[0] == 1080 else P('이미지 크기 이상 %s' % info)
        errs = js('return window.__errs'); P('JS 오류: %s' % errs) if errs else OK('전체 과정에서 JS 오류 없음')
        for sh in ('fPlus',):
            before = js('return getComputedStyle(document.documentElement).fontSize'); d.find_element(By.ID, sh).click(); after = js('return getComputedStyle(document.documentElement).fontSize')
            OK('글씨 크기 버튼 %s→%s' % (before, after)) if before != after else P('글씨 크기 버튼 이상')
        # 가로 넘침
        sw = js('return [document.documentElement.scrollWidth, innerWidth]'); OK('가로 넘침 없음 %s' % sw) if sw[0] <= sw[1] + 1 else P('가로 넘침 %s' % sw)
    except SystemExit: pass
    except Exception as e: P('예외: %s' % e); d.save_screenshot(os.path.join(SHOT, 'webkit_ch%s_ERROR.png' % num))
    finally: d.quit(); srv.shutdown()
    print('\n문제 없음' if not problems else '\n발견된 문제 %d건:\n' % len(problems) + '\n'.join(' - ' + p for p in problems))
    sys.exit(1 if problems else 0)
main()
