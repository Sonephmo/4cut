# 해솔네컷 1.0

[웹에서 촬영하기](https://haesol-4cut.vercel.app/) · [셀프 프레임 만들기](https://haesol-self.vercel.app/self/design) · [공개 게시판](https://haesol-self.vercel.app/self/board)

차의과학대학교 포토부스입니다. 세로 키오스크와 태블릿을 우선으로 설계했고 가로 화면에서도 촬영과 편집을 할 수 있습니다. [인생네컷 UX 디자인](https://ditoday.com/project/인생네컷-ux-디자인/)의 태블릿 화면을 참고해 차병헌 ♥ 비오를 메인에 배치하고 각 카드에 인화 예시를 넣었습니다.

| 프레임 | 촬영과 선택 | 옵션 |
| --- | --- | --- |
| 해솔 프레임 | 6장 중 4장 | 배경색 14가지와 해솔이 스티커 35개 |
| 기본 프레임 | 6장 중 4장 | 블랙, 화이트 |
| 차병헌 ♥ 비오 | 6장 중 4장 | 블랙, 핑크 |
| 차대의숲 | 3장 중 1장 | AI 변환 |
| 차의카와 | 3장 중 1장 | 사람형, 동물형 AI 변환 |
| 셀프 프레임 | 8장 중 칸마다 1장 | 학생 제작 프레임, 촬영 칸 위 장식, 공개 게시판, 이름 검색 |

[셀프 프레임 편집기](https://haesol-self.vercel.app/self/design)에서 배경색을 고르고 이미지, 글자와 해솔이 스티커를 배치합니다. 터치로 크기와 각도를 조절할 수 있습니다. 네이버 이미지 검색과 생성형 AI는 별도 서버 설정이 필요한 온라인 기능입니다.

![촬영 칸 위에 해솔이 스티커를 배치하는 셀프 프레임 편집기](design/self-editor.png)

홈에서 **추천받기**를 누르면 사진 분위기에 맞는 기본 제공 프레임을 고를 수 있습니다. **셀프 프레임**을 누르면 학생들이 직접 만든 프레임이 최신순으로 열립니다. [셀프 프레임 운영 안내](SELF-FRAME.md)에서 학생용 주소, 키오스크 연결과 행사 종료 후 삭제 방법을 확인하세요.

인쇄 매수 화면에서 뒤로 가면 해솔과 차대의숲은 홈으로, 셀프 프레임은 게시판으로, 나머지 세 프레임은 직전에 선택한 색상이나 캐릭터 화면으로 돌아갑니다.

홈과 촬영 안내에는 [기존 2D 마스코트 원화](public/design-assets/mascots)를 사용합니다. 기본 예시에 나오는 인물 사진은 AI로 생성했으며, 촬영과 인쇄에는 사용자가 선택한 사진만 들어갑니다.

## 이 PC에서 인화 예시 바꾸기

로컬 키오스크와 테스트 화면에서 사용할 완성된 인화 이미지를 `local-kiosk/print-samples/`에 넣고 홈을 새로고침하세요. 아래 이름에 `.png`, `.jpg`, `.jpeg`, `.webp` 중 하나를 붙입니다. 프레임이 포함된 세로 원본을 그대로 표시합니다.

| 카드 | 확장자를 제외한 파일명 |
| --- | --- |
| 차병헌 ♥ 비오 | `bio-black`, `bio-pink` |
| 해솔 | `haesol` |
| 기본 | `basic-black`, `basic-white` |
| 차대의숲 | `forest`(대표), `forest-alt`(두 번째 예시) |
| 차의카와 | `chiikawa-human`, `chiikawa-animal` |

파일이 없는 칸은 내장 예시를 사용합니다. 로컬 예시 폴더는 Git 추적과 웹 빌드에서 제외됩니다. 이 PC의 키오스크 이용자가 볼 수 있으므로 전시할 사진만 넣으세요. 파일을 지우고 새로고침하면 내장 예시로 돌아갑니다.

## 장비 없이 확인하기

Node.js 24와 npm을 사용합니다. 저장소 루트에서 실행하세요.

```powershell
npm ci
npm run build:local
node local-kiosk/tests/preview-server.mjs
```

[가로·세로 화면 비교](http://127.0.0.1:8790/layouts)에서 두 크기의 홈을 함께 볼 수 있습니다. 이 주소는 테스트 서버에서만 열립니다.

[테스트 화면](http://127.0.0.1:8790/)에서 해솔 프레임을 골라 촬영부터 인쇄 파일 생성까지 확인할 수 있습니다. 테스트 패턴을 사용하며 카메라와 프린터를 작동시키거나 유료 AI 변환을 호출하지 않습니다. 결과 파일은 `local-kiosk/test-output/browser/sessions/<세션>/final.png`에 남습니다. 종료하려면 Ctrl+C를 누릅니다.

## 현장 운영

Windows 11 x64, Sony α7 IV, Canon SELPHY CP1500 조합을 기준으로 합니다. SDK, 드라이버, 실행 파일은 저장소에서 제외합니다. 카메라 모듈 빌드에는 `local-kiosk/vendor/simple-cli`의 Sony Camera Remote SDK와 `local-kiosk/vendor/zig`의 Zig 0.14.1이 필요합니다.

1. [로컬 개발 안내](local-kiosk/README.md)에 따라 의존성을 준비하고 `npm run build:local`과 `npm run build:camera`를 실행합니다.
2. `해솔네컷-로컬실행.cmd`로 [현장 화면](http://127.0.0.1:8787/)을 엽니다. 오른쪽 위 톱니바퀴에서 운영자 설정을 엽니다. 최초 실행 시 생성되는 PIN은 `local-kiosk/operator-pin.txt`에서 확인합니다.
3. [설치와 운영 안내](local-kiosk/docs/00_설치와_운영_안내.md)에 따라 카메라와 프린터를 연결하고 실제 촬영과 종이 출력을 확인합니다. 인쇄 접수 후에는 프린터에서 출력물을 확인하세요.
4. 작업이 끝나면 `해솔네컷-로컬종료.cmd`로 종료합니다.

AI 프레임은 선택한 사진을 외부 fal 서비스에 전송합니다. 인터넷과 유효한 키가 필요합니다. 환경변수 `FAL_KEY`를 설정하거나 `local-kiosk/config.example.json`을 `local-kiosk/config.json`으로 복사해 키를 입력하세요. 원본과 결과는 `local-kiosk/data`에 저장합니다. 이 폴더와 설정 파일, PIN은 공유하지 마세요.

## 웹에서 촬영하고 저장하기

[해솔네컷 1.0](https://haesol-4cut.vercel.app/)에서 프레임을 선택하고 브라우저 카메라 사용을 허용합니다. **셀프 프레임**에서는 현장 키오스크와 같은 게시판을 검색할 수 있습니다. 촬영 후 사진을 고르고 **사진 완성하기 → 사진 저장**을 누르면 이 기기에 PNG 파일을 내려받습니다. 촬영한 사진은 기기에서 합성하며 처음으로 돌아가면 다시 저장할 수 없습니다. 차대의숲과 차의카와의 AI 변환 및 종이 인쇄는 현장에서 이용하세요.

Git으로 내려받은 프로젝트에서 `npm ci` 후 `npm run build:booth`를 실행하면 `release/web-booth`에 공개용 사이트가 생깁니다. 이 폴더에서 연결된 Vercel 프로젝트 이름이 `haesol-4cut`인지 확인하고 `npx vercel deploy --prod`로 배포합니다. 공개 빌드는 로컬 설정과 기기별 인화 예시를 제외하며 `/self/` 경로는 학생용 사이트로 연결합니다.

## 별도 인쇄 서버를 쓰는 기존 웹 버전

`npm run dev`로 개발 서버를 시작하고 `npm run build`로 웹 배포 파일을 만듭니다. 브라우저 카메라 권한이 필요합니다. 웹 인쇄는 [Supabase](supabase/README.md)와 [인쇄 앱](printer-app/README.md)을 사용합니다.

- [.env.example](.env.example)을 참고하세요. 브라우저에는 Supabase 공개용 키만 지정합니다. 서비스 역할 키는 인쇄 앱에서만 사용합니다.
- `VITE_OPERATOR_PIN`을 지정하면 웹 운영자 설정을 열 수 있습니다. 이 값은 브라우저에 노출되므로 서버 접근 권한을 제어하는 용도로 쓰지 마세요.
- 웹 AI 변환은 신뢰하는 기기에서 운영자 설정에 키를 입력해 사용합니다. 새로고침하거나 탭을 닫으면 키가 지워집니다. 웹 배포 파일에 fal 키를 넣지 않습니다.

## 테스트와 이전 버전

`npm run test:flow`는 화면 전환과 프레임 에셋을, `npm run test:local`은 로컬 촬영·인쇄·AI 작업을 검사합니다. Windows에서 카메라 모듈을 빌드한 경우 SDK 연결 검사도 실행됩니다.

초기 Python판과 pr4cut은 [구버전 보관 브랜치](https://github.com/Sonephmo/4cut/tree/codex/archive-pre-1.0)에서 확인할 수 있습니다. 기존 PRD, TRD, UXUI, RUNBOOK 문서에는 이전 버전의 기획이 포함되어 있습니다. 1.0 설치와 운영에는 위 안내를 사용하세요.
