# 에스더 성경공부 도입 활동지 (bible-study)

장별 데이터 파일(`chapters/chN.json`)만 올리면 **폰용 HTML 활동지가 자동으로 만들어져 배포**됩니다.
PDF(인쇄용 활동지, 진행자용 정답집)는 원할 때만 선택해서 만들 수 있습니다.

- 접속 주소: `https://appcafemaker-dk.github.io/bible-study/`
- 3장 바로가기: `https://appcafemaker-dk.github.io/bible-study/ch3.html`

## 1. 폴더 구성

| 경로 | 역할 |
|---|---|
| `chapters/ch2.json`, `ch3.json` … | 장별 내용(문제, 정답, 근거, 나눔 질문, 진행자 노트). 장을 추가할 때 올리는 파일 |
| `engine/template.html` | 모든 장이 공유하는 화면 엔진(소리, 모션, 글씨 크기, 결과 저장, 카톡 제출) |
| `build.py` | 점검 + 빌드 스크립트 |
| `.github/workflows/deploy.yml` | 자동 점검·빌드·배포 설정 |
| `tools/deploy-tool.html` | 압축 파일을 GitHub 에 올리는 배포 도구 (내 기기에서만 사용) |
| `tests/` | 자동 시험(선택, PC에서만 사용) |

## 1-1. 압축 파일을 자동으로 올리는 배포 도구 (직접 업로드 대신)

`tools/deploy-tool.html` 을 더블클릭해서 크롬·사파리로 열면 됩니다. **bat 파일도 터미널도 필요 없고, 폰에서도 됩니다.**

1. **계정·저장소·브랜치**(기본값: `appcafemaker-dk` / `bible-study` / `main`)와 **토큰**을 입력하고 *연결 확인* 을 누릅니다.
2. **올릴 위치 확인** 카드에서 저장소, 공개 여부, 쓰기 권한, 최근 커밋, 사이트 주소를 확인합니다.
3. 전달받은 **zip 을 고르면** 새 파일 / 바뀐 파일 / 동일 파일을 미리 보여 줍니다. (`node_modules`, `.DS_Store` 같은 불필요한 파일은 자동 제외, zip을 폴더째 압축했으면 바깥 폴더는 자동 제거)
4. 커밋 메시지를 확인하고 **“위치가 맞는지 확인했어요”** 에 체크한 뒤 *업로드* 를 누릅니다. 한 번의 커밋으로 올라가고, 이어서 GitHub Actions 가 자동 배포합니다. 배포 진행 상황도 화면에 표시됩니다.

- **토큰 만들기(처음 한 번)**: GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token. *Only select repositories* 에서 `bible-study` 하나만 고르고, 권한은 **Contents: Read and write**, **Workflows: Read and write**(설정 파일 갱신용), **Actions: Read**(진행 상황 표시용). 만료일은 30~90일로 설정하세요. 화면 이름은 GitHub 사정으로 바뀔 수 있습니다.
- 토큰은 **저장하지 않는 것이 기본**입니다. “이 기기에 기억하기”는 내 개인 기기에서만 체크하세요. 도구는 `api.github.com` 외에는 어디에도 접속하지 않습니다.
- 업로드 직전에 저장소가 그 사이 바뀌었으면 안전을 위해 올리지 않고 안내합니다.
- “zip에 없는 저장소 파일도 삭제” 옵션은 기본이 꺼져 있습니다. 켜면 `.github` 설정 파일이 zip에 없을 때 함께 지워지니 주의하세요.
- 배포 도구 자체는 사이트에 올라가지 않습니다. 내 기기에 두고 쓰는 파일입니다.

## 2. 최초 1회 설정

1. 이 폴더의 **모든 파일을 저장소 `bible-study`에 올립니다.** (아래 4번 참고, `README.md`는 덮어써도 됩니다)
2. 저장소 **Settings → Pages → Build and deployment → Source** 를 **GitHub Actions** 로 바꿉니다.
   - 지금 *Deploy from a branch* 로 되어 있으면 반드시 바꿔야 합니다.
3. 저장소 **Actions** 탭을 엽니다. 처음에 워크플로 실행 허용을 묻는 안내가 나오면 허용합니다.
4. 파일을 올리면 자동으로 실행됩니다. 초록 체크가 되면 완료입니다. (보통 1~3분)
5. 위 접속 주소로 들어가서 확인합니다.

## 3. 평소 사용

- **새 장 추가/수정**: `chapters/` 에 `chN.json` 을 올립니다(같은 이름이면 덮어쓰기). 자동으로 점검 → 빌드 → 배포됩니다.
- **점검에 실패하면** 배포되지 않고 기존 사이트가 그대로 유지됩니다. Actions 탭에서 빨간 표시를 눌러 어느 항목이 문제인지 확인합니다.
- **PDF 만들기**: Actions 탭 → 왼쪽 *활동지 빌드 및 배포* → **Run workflow** → *PDF도 만들기* 체크 → 실행.
  - 인쇄용 활동지 PDF: 사이트에 `pdf/chN.pdf` 로 올라가고 목록 페이지에 "인쇄용 PDF" 링크가 생깁니다.
  - 진행자용 정답집 PDF: **공개되지 않습니다.** 실행 결과 화면 맨 아래 *Artifacts → guides* 에서 내려받습니다(30일 보관).

## 4. 파일 올리는 방법 (웹)

- 압축을 풀고 **폴더 안의 파일과 폴더 전체**를 저장소 화면(Add file → Upload files)에 끌어놓습니다.
- `.github` 폴더가 올라가지 않으면(숨김 폴더 등) **Add file → Create new file** 에서 파일 이름 칸에
  `.github/workflows/deploy.yml` 을 입력하고, 같이 받은 `deploy.yml` 내용을 붙여넣어 저장합니다.

## 5. 학생이 쓰는 기능

- 로그인 없이 링크만 열면 됩니다. 이름과 조 번호(1~5)를 고르고 시작합니다.
- **가−/가+** 로 글씨 크기, 스피커 버튼으로 소리를 켜고 끕니다.
- 진행 상황은 **그 기기에만** 자동 저장되어, 닫았다 열어도 "이어서 하기"가 나옵니다.
- 마지막 화면에서 결과를 **완성된 활동지 이미지(PNG)로 저장**하거나 **이미지를 카톡으로 공유**할 수 있습니다. 이미지에는 이름·조 번호·점수·활동별 내 답과 정답(✓/✗)·메모가 들어갑니다.
- 글로 된 결과는 **카톡으로 제출(공유)**, **파일로 저장(.txt)**, **복사** 할 수 있습니다.
  - 버튼을 눌러야만 내보내집니다. 서버로 자동 전송되지 않습니다.
  - 공유창에서 카카오톡을 고르고 진행자 채팅방을 선택해 보냅니다. 공유창이 안 열리는 환경(PC, 일부 앱 내 브라우저)에서는 결과를 복사해서 붙여넣습니다.
  - 결과에는 이름, 조 번호, 점수, 작성한 내용(메모 포함)이 들어갑니다. 보내기 전에 "보내질 결과 보기"로 확인할 수 있습니다.

## 6. 장 데이터(chN.json) 작성 규칙

공통 항목: `num`, `title`, `sub`, `ref`, `theme`(teal·crimson·navy·rose·indigo·orange·green·plum·purple·gold), `minutes`, `hero`, `steps`, `outro`, (진행자용) `guide`.

사용할 수 있는 활동 유형(`steps[].type`):

| type | 내용 | 필수 항목 |
|---|---|---|
| `write` | 자유 작성(+카드 뒤집기) | `title, mins, fields[{label,long?,maxlength?}], reveal?` |
| `lot` | 제비 뽑기(월 돌리기) | `title, mins, months, special, note` |
| `quiz` | 초성/단답 퀴즈(번호별 문제) | `items[{c,q,ref,a[],fact}]` |
| `ox` | OX 퀴즈(문항마다 한 화면) | `items[{q,a(true/false),ref,why}]` |
| `blanks` | 낱말 상자 → 빈칸 | `lines[{pre,post,ref}], bank[], ans[]` |
| `match` | 선 연결 | `left[], right[{t,ref}], ans[]` (ans = 왼쪽 i번의 짝 번호, 0부터) |
| `order` | 순서 맞추기 | `cards[], ans[]` (ans = 카드 i의 순서, 1부터) |
| `vote` | 하나 고르기 | `options[]` |
| `spectrum` | 1~5 스펙트럼 | `left, right, note?, noteRef?` |
| `cards` | 나눔 카드 5장 | `items[5], chips?` |

- 장절(`ref`)은 `3:7`, `3:5-6`, `2:5, 7`, `2:7, 2:15` 형식이어야 합니다.
- 아직 없는 유형(지도 채우기, 빙고, 타임라인, 그림 그리기 등)은 엔진에 추가한 뒤 사용해야 합니다. 목록에 없는 type 을 쓰면 점검에서 막힙니다.
- **성경 내용과 신학 노트는 자동으로 검증되지 않습니다.** `guide.notes` 의 [본문]/[해석] 구분을 보고 진행자가 직접 확인해 주세요.

## 7. 내 PC에서 미리 확인(선택)

```
python3 build.py --check     # 데이터·문법 점검
python3 build.py             # dist/ 생성 (브라우저로 dist/index.html 열기)
npm install && npm test      # 가상 브라우저로 폰·PC 화면 자동 시험
node tests/deploy_e2e.js     # 배포 도구를 가짜 GitHub 서버로 시험
```

## 8. 보안·공개 범위

- 저장소와 사이트는 **공개**입니다. 문제와 정답이 HTML 안에 들어 있어 누구나 소스를 볼 수 있으므로, 비밀 정보나 학생 개인정보는 올리지 마세요.
- 학생 결과는 저장소에 올라가지 않습니다(학생 기기 + 학생이 직접 보낸 카톡에만 존재).
- 워크플로는 읽기 권한과 Pages 배포 권한만 사용하고, 비밀 키가 없으며, GitHub 공식 동작만 씁니다.
- 사이트는 검색 노출을 줄이도록 설정되어 있으나(noindex), 링크를 아는 사람은 접속할 수 있습니다.
