#!/usr/bin/env python3
"""에스더 활동지 빌드 스크립트

  python3 build.py --check   데이터와 JS 문법만 점검 (배포 안 함)
  python3 build.py           점검 후 dist/ 에 HTML 활동지와 목록 페이지 생성
  python3 build.py --pdf     위 + 인쇄용 활동지 PDF(dist/pdf) + 진행자용 정답집 PDF(out/guides)

PDF 는 크롬(헤드리스)이 필요합니다. CHROME_BIN 환경변수로 경로를 직접 지정할 수 있습니다.
"""
import glob
import json
import os
import re
import shutil
import subprocess
import sys
import html as H

ROOT = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.join(ROOT, 'dist')
OUT = os.path.join(ROOT, 'out')

THEMES = {
    'teal': '#0F6F7C', 'crimson': '#A8233A', 'navy': '#264D8C', 'rose': '#B0407A', 'indigo': '#4B3D9A',
    'orange': '#B85C10', 'green': '#2B7A4B', 'plum': '#7A2F8F', 'purple': '#3E2A6B', 'gold': '#8A5A00',
}
THEME_DARK = {
    'teal': '#0B4F59', 'crimson': '#7D1A2C', 'navy': '#1B3A6C', 'rose': '#862F5C', 'indigo': '#372C75',
    'orange': '#8C4509', 'green': '#1F5A37', 'plum': '#5B216C', 'purple': '#2D1E4F', 'gold': '#664200',
}
THEME_LIGHT = {
    'teal': '#DDF1F3', 'crimson': '#FBE4E8', 'navy': '#E1EAF8', 'rose': '#FBE3EF', 'indigo': '#E9E5F8',
    'orange': '#FDEBD6', 'green': '#E0F3E7', 'plum': '#F2E3F7', 'purple': '#EDE7F7', 'gold': '#FFF1CC',
}
TYPES = ['write', 'lot', 'quiz', 'ox', 'blanks', 'match', 'order', 'vote', 'spectrum', 'cards', 'bubble', 'draw']
PERSON = ['#E0474C', '#F2A33A', '#34A56F', '#3B82D6', '#8B5CD6']
LET = ['ㄱ', 'ㄴ', 'ㄷ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅅ', 'ㅇ']
REF_RE = re.compile(r'^\d{1,3}:\d{1,3}(?:[-–]\d{1,3})?(?:,\s?(?:\d{1,2}:)?\d{1,3}(?:[-–]\d{1,3})?)*$')


# ------------------------------------------------------------------ 점검
def check_chapter(ch, fname):
    errs, warns = [], []

    def E(m):
        errs.append('%s: %s' % (fname, m))

    def W(m):
        warns.append('%s: %s' % (fname, m))

    for k in ['num', 'title', 'sub', 'ref', 'theme', 'minutes', 'hero', 'steps', 'outro']:
        if k not in ch:
            E('필수 항목 없음: %s' % k)
    if errs:
        return errs, warns
    m = re.match(r'(?:b(\d\d)_)?ch(\d+)\.json$', os.path.basename(fname))
    if not m or int(m.group(2)) != ch['num'] or int(m.group(1) or 17) != ch.get('bookNo', 17):
        E('파일 이름(chN.json)과 num(%s)이 다릅니다' % ch['num'])
    if not (1 <= ch['num'] <= 150):
        E('num 범위 오류')
    if ch['theme'] not in THEMES:
        E('theme 은 %s 중 하나여야 합니다' % ', '.join(THEMES))
    for k in ['front', 'back']:
        if not ch['hero'].get(k):
            E('hero.%s 없음' % k)
    if not ch['steps']:
        E('steps 가 비어 있습니다')
    for i, st in enumerate(ch['steps']):
        p = 'steps[%d](%s)' % (i, st.get('type'))
        t = st.get('type')
        if t not in TYPES:
            E('%s 알 수 없는 활동 유형. 사용 가능: %s' % (p, ', '.join(TYPES)))
            continue
        for k in ['title', 'mins']:
            if k not in st and t != 'cards':
                E('%s 필수 항목 없음: %s' % (p, k))
        if t == 'write':
            if not st.get('fields'):
                E('%s fields 없음' % p)
            for f in st.get('fields', []):
                if not f.get('label'):
                    E('%s field.label 없음' % p)
        elif t == 'lot':
            if not (1 <= st.get('special', 12) <= st.get('months', 12)):
                E('%s special 범위 오류' % p)
            cal = st.get('calendar')
            if cal is not None:
                if len(cal) != st.get('months', 12):
                    E('%s calendar 개수(%d)가 months(%s)와 다릅니다' % (p, len(cal), st.get('months', 12)))
                for j, c_ in enumerate(cal):
                    if not c_.get('name') or not c_.get('greg'):
                        E('%s calendar[%d] name/greg 누락' % (p, j))
                    if c_.get('ref') and not REF_RE.match(c_['ref']):
                        E('%s calendar[%d] ref 형식 오류: %r' % (p, j, c_['ref']))
        elif t == 'quiz':
            for j, q in enumerate(st.get('items', [])):
                if not (q.get('c') and q.get('q') and isinstance(q.get('a'), list) and q['a']):
                    E('%s items[%d] c/q/a 누락' % (p, j))
                if not REF_RE.match(q.get('ref', '')):
                    E('%s items[%d] ref 형식 오류: %r' % (p, j, q.get('ref')))
            if not st.get('items'):
                E('%s items 없음' % p)
        elif t == 'ox':
            for j, q in enumerate(st.get('items', [])):
                if not q.get('q') or not isinstance(q.get('a'), bool):
                    E('%s items[%d] q/a(true|false) 누락' % (p, j))
                if not REF_RE.match(q.get('ref', '')):
                    E('%s items[%d] ref 형식 오류: %r' % (p, j, q.get('ref')))
            if not st.get('items'):
                E('%s items 없음' % p)
        elif t == 'blanks':
            lines, bank, ans = st.get('lines', []), st.get('bank', []), st.get('ans', [])
            if not lines or len(lines) != len(ans):
                E('%s lines 와 ans 개수가 다릅니다' % p)
            for a in ans:
                if a not in bank:
                    E('%s 정답 %r 이 bank 에 없습니다' % (p, a))
            for j, ln in enumerate(lines):
                if 'pre' not in ln or not REF_RE.match(ln.get('ref', '')):
                    E('%s lines[%d] pre/ref 오류' % (p, j))
            if len(bank) <= len(ans):
                W('%s bank 에 오답 낱말이 없습니다' % p)
        elif t == 'match':
            L, R, ans = st.get('left', []), st.get('right', []), st.get('ans', [])
            if not L or len(L) != len(R) or len(ans) != len(L):
                E('%s left/right/ans 개수가 다릅니다' % p)
            elif sorted(ans) != list(range(len(L))):
                E('%s ans 가 0..%d 의 순열이 아닙니다' % (p, len(L) - 1))
            elif any(a == i for i, a in enumerate(ans)):
                W('%s 같은 줄끼리 연결되는 항목이 있습니다(너무 쉬움)' % p)
            for j, r in enumerate(R):
                if not REF_RE.match(r.get('ref', '')):
                    E('%s right[%d] ref 형식 오류: %r' % (p, j, r.get('ref')))
        elif t == 'order':
            c, ans = st.get('cards', []), st.get('ans', [])
            if not c or sorted(ans) != list(range(1, len(c) + 1)):
                E('%s ans 가 1..%d 의 순열이어야 합니다' % (p, len(c)))
        elif t == 'vote':
            if len(st.get('options', [])) < 2:
                E('%s options 2개 이상 필요' % p)
        elif t == 'spectrum':
            for k in ['left', 'right']:
                if not st.get(k):
                    E('%s %s 없음' % (p, k))
            if 'noteRef' in st and not REF_RE.match(st['noteRef']):
                E('%s noteRef 형식 오류' % p)
        elif t == 'bubble':
            if not st.get('label') or len(st.get('faces', [])) < 2 or not all(f.get('e') and f.get('label') for f in st['faces']):
                E('%s label/faces 오류' % p)
        elif t == 'cards':
            n = len(st.get('items', []))
            if n != 5:
                W('%s 나눔 카드가 %d개입니다(5명 1조는 5개 권장)' % (p, n))
            ch_ = st.get('chips')
            if ch_ and not (0 <= ch_.get('index', -1) < n and ch_.get('words')):
                E('%s chips 설정 오류' % p)
    if ch['steps'] and ch['steps'][-1].get('type') != 'cards':
        W('마지막 활동이 나눔 카드가 아닙니다')
    g = ch.get('guide')
    if not g:
        W('guide(진행자용) 정보가 없어 정답집이 비어 있습니다')
    return errs, warns


def load_chapters():
    chs = {}
    for f in sorted(glob.glob(os.path.join(ROOT, 'chapters', 'ch*.json')) + glob.glob(os.path.join(ROOT, 'chapters', 'b??_ch*.json'))):
        try:
            with open(f, encoding='utf-8') as fh:
                ch = json.load(fh)
        except Exception as e:
            print('ERROR %s: JSON 읽기 실패 - %s' % (os.path.basename(f), e))
            sys.exit(1)
        apply_edits(ch, os.path.basename(f))
        chs[f] = ch
    return chs


def apply_edits(ch, name):
    """chapters/edits/chN.json (화면 편집 기능이 만든 수정본)을 장 데이터에 덮어쓴다.
    원본 값이 그 사이 바뀐 항목은 건너뛰고 주의를 출력한다."""
    p = os.path.join(ROOT, 'chapters', 'edits', name)
    ch.pop('_edits', None)
    if not os.path.exists(p):
        return
    try:
        with open(p, encoding='utf-8') as fh:
            edits = json.load(fh)['edits']
        applied = []
        for x in edits:
            path, old, new = x['path'], x['old'], x['new']
            if path[0] in ('guide', 'num') or type(old) is not type(new) or not isinstance(new, (str, bool)):
                raise ValueError('허용하지 않는 수정: %r' % path)
            try:
                node = ch
                for k in path[:-1]:
                    node = node[k]
                cur = node[path[-1]]
            except (KeyError, IndexError, TypeError):
                cur = None
            if cur != old and cur != new:
                print('주의 edits/%s: 원본이 바뀌어 건너뜀 %r' % (name, path))
                continue
            node[path[-1]] = new
            applied.append(x)
        ch['_edits'] = applied
    except Exception as ex:
        print('ERROR edits/%s: 수정본 읽기 실패 - %s' % (name, ex))
        sys.exit(1)


# ------------------------------------------------------------------ HTML 활동지
def js_json(obj):
    s = json.dumps(obj, ensure_ascii=False)
    return s.replace('</', '<\\/').replace('\u2028', '\\u2028').replace('\u2029', '\\u2029')


def slug(ch):
    no = ch.get('bookNo', 17)
    return ('' if no == 17 else 'b%02d_' % no) + 'ch%d' % ch['num']


def build_html(ch):
    with open(os.path.join(ROOT, 'engine', 'template.html'), encoding='utf-8') as fh:
        t = fh.read()
    data = {k: v for k, v in ch.items() if k != 'guide'}
    t = t.replace('/*__DATA__*/{}', js_json(data), 1)
    t = t.replace('__TITLE__', H.escape('%s %d장 도입 활동' % (ch.get('book', '에스더'), ch['num'])))
    t = t.replace('__THEME_COLOR__', THEMES[ch['theme']])
    return t


def extract_js(html_text):
    m = re.search(r'<script>(.*?)</script>', html_text, re.S)
    return m.group(1) if m else ''


def node_check(js_text, name):
    node = shutil.which('node')
    if not node:
        print('  (node 없음: JS 문법 점검 건너뜀)')
        return True
    os.makedirs(os.path.join(OUT, 'js'), exist_ok=True)
    p = os.path.join(OUT, 'js', name + '.js')
    with open(p, 'w', encoding='utf-8') as fh:
        fh.write(js_text)
    r = subprocess.run([node, '--check', p], capture_output=True, text=True)
    if r.returncode != 0:
        print('JS 문법 오류 (%s):\n%s' % (name, r.stderr))
        return False
    return True


def build_index(chs, pdfs):
    items = []
    by_num = {ch['num']: ch for ch in chs.values() if ch.get('bookNo', 17) == 17}
    for n in range(1, 11):
        if n in by_num:
            ch = by_num[n]
            pdf = ('<a class="pdf" href="pdf/ch%d.pdf">인쇄용 PDF</a>' % n) if n in pdfs else ''
            items.append('<li><a class="item" href="ch%d.html"><span class="n">%d</span><span>%d장 · %s<small>%s</small></span></a>%s</li>'
                         % (n, n, n, H.escape(ch['title']), H.escape(ch['sub']), pdf))
        else:
            items.append('<li class="off item" aria-disabled="true"><span class="n">%d</span><span>%d장<small>준비 중</small></span></li>' % (n, n))
    for ch in sorted((c for c in chs.values() if c.get('bookNo', 17) != 17), key=lambda c: (c['bookNo'], c['num'])):
        items.append('<li><a class="item" href="%s.html"><span class="n">%d</span><span>%s %d장 · %s<small>%s</small></span></a></li>'
                     % (slug(ch), ch['num'], H.escape(ch.get('book', '')), ch['num'], H.escape(ch['title']), H.escape(ch['sub'])))
    return INDEX_TMPL.replace('__ITEMS__', '\n'.join(items))


INDEX_TMPL = '''<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow">
<link rel="icon" href="data:,">
<meta name="theme-color" content="#7D1A2C">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<title>에스더 도입 활동</title>
<style>
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
body{margin:0;background:#F4F6F7;color:#1F2A30;line-height:1.6;word-break:keep-all;
 font-family:-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Noto Sans KR","Noto Sans CJK KR","Malgun Gothic","Segoe UI",Roboto,sans-serif}
header{background:#7D1A2C;color:#fff;padding:calc(env(safe-area-inset-top,0px) + 28px) 20px 26px;border-bottom:5px solid #C99A1B}
header small{color:#F6D77A;font-weight:800;font-size:1rem}
h1{margin:4px 0 4px;font-size:1.7rem;line-height:1.3;letter-spacing:-.02em}
header p{margin:0;opacity:.9}
main{max-width:620px;margin:0 auto;padding:20px 16px calc(env(safe-area-inset-bottom,0px) + 28px)}
ul{margin:0;padding:0;list-style:none}
li{margin:0 0 10px}
.item{display:-webkit-flex;display:flex;-webkit-align-items:center;align-items:center;min-height:64px;padding:12px 16px;border-radius:18px;background:#fff;border:1.5px solid #DCE3E6;color:inherit;text-decoration:none;font-weight:800;font-size:1.1rem}
.item .n{width:40px;height:40px;margin-right:14px;border-radius:50%;background:#A8233A;color:#fff;display:-webkit-flex;display:flex;-webkit-align-items:center;align-items:center;-webkit-justify-content:center;justify-content:center;-webkit-flex:none;flex:none}
.item small{display:block;font-weight:600;color:#586A72;font-size:.9rem}
a.item:active{-webkit-transform:scale(.98);transform:scale(.98)}
.off{opacity:.45}.off .n{background:#999}
.pdf{display:inline-block;margin:6px 0 0 56px;font-size:.95rem;font-weight:700;color:#7D1A2C}
.note{margin-top:18px;color:#586A72;font-size:.95rem}
</style>
</head>
<body>
<header><small>에스더 성경공부</small><h1>도입 활동</h1><p>활동을 골라 눌러 주세요.</p></header>
<main>
<ul>
__ITEMS__
</ul>
<p class="note">링크를 눌러 시작해요. 소리가 나니 소리를 확인해 주세요.</p>
</main>
</body>
</html>
'''


# ------------------------------------------------------------------ 인쇄용 HTML (PDF 원본)
PRINT_CSS = '''
@page{size:A4;margin:12mm 12mm 14mm}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;font-family:"Noto Sans CJK KR","Noto Sans KR","NanumGothic","Nanum Gothic","Malgun Gothic","Apple SD Gothic Neo",sans-serif;font-size:11.5pt;line-height:1.5;color:#1F2A30;word-break:keep-all}
.hd{background:var(--md);color:#fff;border-bottom:4pt solid #C99A1B;padding:8mm 7mm 6mm;border-radius:3mm 3mm 0 0;margin-bottom:5mm}
.hd .k{color:#F6D77A;font-weight:800;font-size:11.5pt}
.hd h1{margin:1mm 0 1mm;font-size:21pt;line-height:1.25}
.hd p{margin:0;font-size:11.5pt;opacity:.92}
.meta{margin:0 0 4mm}
.chip{display:inline-block;background:var(--ml);color:var(--md);font-weight:700;border-radius:10pt;padding:1pt 9pt;margin-right:6pt;font-size:11pt}
.pb{display:inline-block;width:17pt;height:17pt;border-radius:50%;color:#fff;text-align:center;font-weight:800;font-size:11pt;line-height:17pt;margin-left:2pt}
.sec{margin:0 0 5mm;break-inside:avoid-page}
.pill{background:var(--md);color:#fff;border-radius:14pt;padding:3pt 11pt;font-weight:800;font-size:13pt;display:flex;justify-content:space-between;align-items:center}
.pill .t{color:#F6D77A;font-size:11pt;font-weight:700}
.pill .tg{background:#C99A1B;border-radius:9pt;padding:0 8pt;margin-right:7pt;font-size:11pt}
.ins{margin:2mm 1mm 2.5mm;font-size:11.5pt}
.row{display:flex;align-items:center;border:1pt solid #DCE3E6;border-radius:8pt;padding:2mm 3mm;margin:0 0 2mm;break-inside:avoid}
.row:nth-child(odd){background:var(--ml)}
.nb{flex:none;width:19pt;height:19pt;border-radius:50%;background:var(--m);color:#fff;text-align:center;font-weight:800;font-size:11pt;line-height:19pt;margin-right:3mm}
.row .tx{flex:1}
.ox{flex:none;display:flex}
.oc{width:26pt;height:26pt;border-radius:50%;border:2pt solid;text-align:center;font-weight:800;font-size:13pt;line-height:22pt;margin-left:4mm}
.line{border-bottom:1pt solid #9AA6AC;height:8mm;margin:0 0 1mm}
.field{margin:0 0 3mm}.field b{display:block;margin-bottom:1mm}
.bank{border:1pt dashed #C99A1B;background:#FFFBF0;border-radius:8pt;padding:2mm 3mm;margin-bottom:2.5mm}
.w{display:inline-block;border:1pt solid #C99A1B;background:#fff;border-radius:10pt;padding:0 9pt;margin:1mm 2mm 1mm 0;font-weight:700}
.bl{display:inline-block;min-width:22mm;border-bottom:1.5pt solid var(--m);margin:0 1mm}
.cols{display:flex;justify-content:space-between}
.cols .c{width:44%}
.mid{width:12%}
.mc{border:1.5pt solid var(--m);background:var(--ml);border-radius:8pt;padding:2mm 3mm;margin:0 0 3mm;position:relative;break-inside:avoid}
.mc.r{border-color:#C99A1B;background:#FFF4D2}
.mc .d{position:absolute;top:50%;margin-top:-4pt;width:8pt;height:8pt;border-radius:50%;border:2pt solid var(--m);background:#fff}
.mc.l .d{right:-5pt}.mc.r .d{left:-5pt;border-color:#C99A1B}
.lt{font-weight:800;color:var(--m);margin-right:2mm}
.dash{flex:none;width:26pt;height:26pt;border-radius:50%;border:1.5pt dashed var(--m);margin-left:3mm}
.vc{flex:none;display:flex}
.vc i{width:17pt;height:17pt;border-radius:50%;border:1.8pt solid;margin-left:3pt;text-align:center;font-style:normal;font-size:11pt;font-weight:800;line-height:14pt}
.spec{display:flex;justify-content:space-between;margin:2mm 0}
.spec div{width:18%;height:15mm;border:1.5pt solid var(--m);border-radius:8pt;padding:1mm 2mm;font-weight:800;color:var(--m)}
.ends{display:flex;justify-content:space-between;font-weight:800}
.note{border-left:3pt solid #C99A1B;background:#FFF4D2;padding:1.5mm 3mm;margin:2mm 0;border-radius:2pt 6pt 6pt 2pt}
.card5{display:flex;align-items:stretch;border:1.5pt solid;border-radius:8pt;margin:0 0 2mm;overflow:hidden;break-inside:avoid}
.card5 .n{width:11mm;color:#fff;font-weight:800;font-size:15pt;display:flex;align-items:center;justify-content:center}
.card5 .q{padding:2mm 3mm;flex:1}
.mo{display:flex;flex-wrap:wrap}
.mo div{width:23%;margin:0 2% 2mm 0;border:1.5pt solid #DCE3E6;border-radius:8pt;text-align:center;padding:2mm 0;font-weight:800}
.foot{margin-top:4mm;color:#586A72;font-size:11pt}
table{border-collapse:collapse;width:100%;margin:0 0 3mm;font-size:11pt}
th{background:var(--m);color:#fff;text-align:left;padding:2pt 6pt}
td{border:1pt solid #C9C9D2;padding:2pt 6pt;vertical-align:top}
h2{font-size:14pt;color:var(--md);margin:4mm 0 1.5mm}
ul.b{margin:0 0 2mm;padding-left:5mm}ul.b li{margin:0 0 1mm}
.tgw{font-weight:800}
small{font-size:11pt}
'''


def e(s):
    return H.escape(str(s))


def print_sections(ch, for_guide=False):
    out = []
    n = 0
    for st in ch['steps']:
        t = st['type']
        if t != 'cards':
            n += 1
        tag = '나눔' if t == 'cards' else '활동 %d' % n
        name = st.get('tagName') or st.get('title')
        mins = st.get('mins')
        pill = '<div class="pill"><span><span class="tg">%s</span>%s</span><span class="t">%s</span></div>' % (
            e(tag), e(name), ('약 %s분' % mins) if mins else '')
        ins = '<p class="ins">%s</p>' % e(st.get('lead', '')) if st.get('lead') else ''
        body = ''
        if t == 'write':
            for f in st['fields']:
                lines = 3 if f.get('long') else 1
                body += '<div class="field"><b>%s</b>%s</div>' % (e(f['label']), '<div class="line"></div>' * lines)
            if st.get('reveal') and for_guide:
                body += '<p class="note">공개 카드: %s ↔ %s</p>' % (e(st['reveal']['front']), e(st['reveal']['back']))
        elif t == 'lot':
            body = '<div class="mo">%s</div><p>내 제비: <span class="bl"></span> 월</p>' % ''.join('<div>%d월</div>' % i for i in range(1, st.get('months', 12) + 1))
        elif t == 'quiz':
            for i, q in enumerate(st['items']):
                ans = ('<b> → %s</b>' % e(q['a'][0])) if for_guide else ''
                body += '<div class="row"><span class="nb">%d</span><span class="tx"><b>초성 %s</b> : %s (%s)%s%s</span></div>' % (
                    i + 1, e(q['c']), e(q['q']), e(q['ref']), ans, '' if for_guide else '<div class="line"></div>')
        elif t == 'ox':
            for i, q in enumerate(st['items']):
                oc = ''
                if for_guide:
                    oc = '<span class="tx"><b>정답 %s</b> · %s · %s</span>' % ('O' if q['a'] else 'X', e(q['ref']), e(q.get('why', '')))
                    body += '<div class="row"><span class="nb">%d</span><span class="tx">%s<br>%s</span></div>' % (i + 1, e(q['q']), oc)
                else:
                    body += ('<div class="row"><span class="nb">%d</span><span class="tx">%s</span><span class="ox">'
                             '<span class="oc" style="color:#2E7BD1;border-color:#2E7BD1">O</span>'
                             '<span class="oc" style="color:#D64550;border-color:#D64550">X</span></span></div>') % (i + 1, e(q['q']))
        elif t == 'blanks':
            body = '<div class="bank"><b>낱말 상자 </b>%s</div>' % ''.join('<span class="w">%s</span>' % e(w) for w in st['bank'])
            for i, ln in enumerate(st['lines']):
                fill = ('<b>%s</b>' % e(st['ans'][i])) if for_guide else '<span class="bl"></span>'
                body += '<div class="row"><span class="nb">%d</span><span class="tx">%s%s%s (에스더 %s)</span></div>' % (
                    i + 1, e(ln['pre']), fill, e(ln.get('post', '')), e(ln['ref']))
        elif t == 'match':
            L, R = st['left'], st['right']
            left = ''.join('<div class="mc l"><span class="lt">%d</span>%s<span class="d"></span></div>' % (i + 1, e(x)) for i, x in enumerate(L))
            right = ''.join('<div class="mc r"><span class="lt">%s</span>%s%s<span class="d"></span></div>' % (
                LET[i], e(x['t']), (' <small>(%s)</small>' % e(x['ref'])) if for_guide else '') for i, x in enumerate(R))
            body = '<div class="cols"><div class="c">%s</div><div class="mid"></div><div class="c">%s</div></div>' % (left, right)
            if for_guide:
                body += '<p><b>정답</b> ' + ' · '.join('%d→%s' % (i + 1, LET[a]) for i, a in enumerate(st['ans'])) + '</p>'
        elif t == 'order':
            for i, c in enumerate(st['cards']):
                ans = ('<b> → %d번째</b>' % st['ans'][i]) if for_guide else ''
                body += '<div class="row"><span class="nb">%s</span><span class="tx">%s%s</span>%s</div>' % (LET[i], e(c), ans, '' if for_guide else '<span class="dash"></span>')
        elif t == 'vote':
            for i, o in enumerate(st['options']):
                circ = '' if for_guide else '<span class="vc">%s</span>' % ''.join('<i style="color:%s;border-color:%s">%d</i>' % (PERSON[k], PERSON[k], k + 1) for k in range(5))
                body += '<div class="row"><span class="nb">%s</span><span class="tx">%s</span>%s</div>' % (LET[i], e(o), circ)
        elif t == 'spectrum':
            body = '<p style="font-weight:800;color:var(--md);margin:0">%s</p><div class="spec">%s</div><div class="ends"><span>1 %s</span><span>5 %s</span></div>' % (
                e(st['title']), ''.join('<div>%d</div>' % i for i in range(1, 6)), e(st['left']), e(st['right']))
            if st.get('note'):
                body += '<p class="note">%s%s</p>' % (('에스더 %s ' % e(st['noteRef'])) if st.get('noteRef') else '', e(st['note']))
        elif t == 'draw':
            body = '<div style="height:70mm;border:1px dashed #888"></div><div class="line"></div>'
        elif t == 'bubble':
            body = '<p>%s</p><div class="field"><b>%s</b>%s</div>' % (
                ' &nbsp; '.join('□ %s %s' % (e(f['e']), e(f['label'])) for f in st['faces']), e(st['label']), '<div class="line"></div>' * 3)
        elif t == 'cards':
            for i, q in enumerate(st['items']):
                c = PERSON[i % 5]
                body += '<div class="card5" style="border-color:%s"><div class="n" style="background:%s">%d</div><div class="q">%s</div></div>' % (c, c, i + 1, e(q))
        out.append('<div class="sec">%s%s%s</div>' % (pill, ins, body))
    return '\n'.join(out)


def _print_html(ch, for_guide=False):
    dark, light, main = THEME_DARK[ch['theme']], THEME_LIGHT[ch['theme']], THEMES[ch['theme']]
    badges = ''.join('<span class="pb" style="background:%s">%d</span>' % (PERSON[i], i + 1) for i in range(5))
    mins = sum(s.get('mins', 0) for s in ch['steps'])
    css = ':root{--m:%s;--md:%s;--ml:%s}' % (main, dark, light) + PRINT_CSS
    title = '에스더 %d장 %s' % (ch['num'], '진행자용 정답·근거' if for_guide else '도입 활동지')
    head = '<div class="hd"><div class="k">%s</div><h1>%s</h1><p>%s</p></div>' % (e(title), e(ch['title']), e(ch['sub']))
    if for_guide:
        g = ch.get('guide') or {}
        parts = ['<p style="color:#A8233A;font-weight:800">※ 진행자 전용입니다. 참가자에게 나누어 주지 마세요.</p>']
        if g.get('flow'):
            parts.append('<h2>진행 순서 (총 약 %d분)</h2><ul class="b">%s</ul>' % (mins, ''.join('<li>%s</li>' % e(x) for x in g['flow'])))
        parts.append('<h2>정답과 성경 근거</h2>' + print_sections(ch, True))
        for k, v in g.get('extra', []):
            parts.append('<p><b>%s</b> : %s</p>' % (e(k), e(v)))
        if g.get('points'):
            parts.append('<h2>진행 팁</h2><ul class="b">%s</ul>' % ''.join('<li>%s</li>' % e(x) for x in g['points']))
        if g.get('notes'):
            colors = {'본문': '#2B7A4B', '해석': '#B85C10', '참고': '#264D8C', '주의': '#A8233A', '연표': '#4B3D9A', '적용': '#7A2F8F'}
            parts.append('<h2>신학 노트 (본문 · 해석 구분)</h2><ul class="b">%s</ul>' % ''.join(
                '<li><span class="tgw" style="color:%s">[%s]</span> %s</li>' % (colors.get(a, '#444'), e(a), e(b)) for a, b in g['notes']))
        body = head + ''.join(parts)
    else:
        body = head + '<div class="meta"><span class="chip">본문 에스더 %s</span><span class="chip">약 %d분</span><span class="chip">5명 1조</span> 우리 조 %s</div>' % (
            e(ch['ref']), mins, badges) + print_sections(ch) + '<p class="foot">에스더 %d장 · 도입 활동지 · 번호마다 자기 색 펜으로 표시해요.</p>' % ch['num']
    return '<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>%s</title><style>%s</style></head><body>%s</body></html>' % (e(title), css, body)



def print_html(ch, for_guide=False):
    return _print_html(ch, for_guide).replace('에스더', H.escape(ch.get('book', '에스더')))

def find_chrome():
    c = os.environ.get('CHROME_BIN')
    if c and os.path.exists(c):
        return c
    for name in ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome']:
        p = shutil.which(name)
        if p:
            return p
    return None


def chrome_pdf(src_html, dst_pdf):
    chrome = find_chrome()
    if not chrome:
        print('  크롬을 찾지 못해 PDF 를 만들 수 없습니다 (CHROME_BIN 지정 또는 google-chrome 설치 필요)')
        return False
    os.makedirs(os.path.dirname(dst_pdf), exist_ok=True)
    base = ['--no-sandbox', '--disable-gpu', '--no-pdf-header-footer', '--print-to-pdf=' + dst_pdf, 'file://' + src_html]
    for flag in ['--headless=new', '--headless']:
        if os.path.exists(dst_pdf):
            os.remove(dst_pdf)
        try:
            subprocess.run([chrome, flag] + base, capture_output=True, timeout=90)
        except Exception as ex:
            print('  크롬 실행 오류:', ex)
            continue
        if os.path.exists(dst_pdf) and os.path.getsize(dst_pdf) > 1000:
            return True
    print('  PDF 생성 실패: %s' % dst_pdf)
    return False


# ------------------------------------------------------------------ main
def main():
    args = sys.argv[1:]
    check_only = '--check' in args
    want_pdf = '--pdf' in args
    chs = load_chapters()
    if not chs:
        print('ERROR: chapters/ch*.json 이 없습니다')
        sys.exit(1)
    all_err = []
    nums = set()
    for f, ch in chs.items():
        errs, warns = check_chapter(ch, f)
        for w in warns:
            print('주의 ' + w)
        all_err += errs
        if (ch.get('bookNo', 17), ch.get('num')) in nums:
            all_err.append('%s: 장 번호 %s 중복' % (os.path.basename(f), ch.get('num')))
        nums.add((ch.get('bookNo', 17), ch.get('num')))
    if all_err:
        print('\n점검 실패 (%d건):' % len(all_err))
        for x in all_err:
            print(' - ' + x)
        sys.exit(1)
    print('데이터 점검 통과: %d개 장' % len(chs))

    built = {}
    for f, ch in chs.items():
        html_text = build_html(ch)
        if not node_check(extract_js(html_text), slug(ch)):
            sys.exit(1)
        built[slug(ch)] = html_text
    tool = os.path.join(ROOT, 'tools', 'deploy-tool.html')
    if os.path.exists(tool):
        with open(tool, encoding='utf-8') as fh:
            if not node_check(extract_js(fh.read()), 'deploy-tool'):
                sys.exit(1)
    print('JS 문법 점검 통과')
    if check_only:
        return

    if os.path.isdir(DIST):
        shutil.rmtree(DIST)
    os.makedirs(DIST)
    open(os.path.join(DIST, '.nojekyll'), 'w').close()
    for n, t in built.items():
        with open(os.path.join(DIST, n + '.html'), 'w', encoding='utf-8') as fh:
            fh.write(t)
        print('빌드: dist/%s.html (%d KB)' % (n, len(t.encode('utf-8')) // 1024))

    pdfs = set()
    if want_pdf:
        if os.path.isdir(os.path.join(OUT, 'print')):
            shutil.rmtree(os.path.join(OUT, 'print'))
        os.makedirs(os.path.join(OUT, 'print'))
        for f, ch in chs.items():
            n = slug(ch)
            sheet = os.path.join(OUT, 'print', '%s.html' % n)
            guide = os.path.join(OUT, 'print', '%s_guide.html' % n)
            with open(sheet, 'w', encoding='utf-8') as fh:
                fh.write(print_html(ch))
            with open(guide, 'w', encoding='utf-8') as fh:
                fh.write(print_html(ch, True))
            ok1 = chrome_pdf(sheet, os.path.join(DIST, 'pdf', '%s.pdf' % n))
            ok2 = chrome_pdf(guide, os.path.join(OUT, 'guides', '%s_guide.pdf' % n))
            if ok1:
                pdfs.add(ch['num'] if ch.get('bookNo', 17) == 17 else n)
            print('PDF %s: 활동지 %s / 정답집 %s' % (n, '완료' if ok1 else '실패', '완료' if ok2 else '실패'))
        if not pdfs:
            print('ERROR: PDF 를 하나도 만들지 못했습니다')
            sys.exit(1)

    with open(os.path.join(DIST, 'index.html'), 'w', encoding='utf-8') as fh:
        fh.write(build_index(chs, pdfs))
    print('빌드 완료: dist/')


if __name__ == '__main__':
    main()
