🎓 해솔네컷 포토부스 시스템 설계 문서

(대상: 차의과학대학교 입학식 현장 운영)

✅ 전체 시스템 개요 (System Overview)

목표

터치 기반 무인 포토부스 프로그램 + 자동 인쇄 + QR 웹 갤러리 연동

핵심 특징

Python 네이티브 앱 (웹 브라우저 X)

DSLR / 웹캠 모두 대응

Supabase Storage 자동 업로드

UUID 기반 개인 갤러리 자동 생성

Vercel 웹뷰어 연동

행사장 친화 UX (큰 버튼, 단순 흐름)

📦 기술 스택 구조
🎛 로컬 키오스크 앱 (Python)
영역	기술
UI	PyQt6 또는 Tkinter
카메라	OpenCV + gphoto2 (DSLR)
이미지 처리	Pillow
QR 생성	qrcode
업로드	Supabase Python SDK
프린터	OS Print API
☁ 서버 & 웹
영역	기술
저장소	Supabase Storage
메타데이터	Supabase DB
웹	Next.js (Vercel)
URL	/photo/{UUID}
📐 전체 UX 플로우 (UX Pipeline)
시작
 ↓
프레임 + 필터 선택
 ↓
수량 선택
 ↓
촬영 (10장 자동)
 ↓
4장 선택
 ↓
로딩 + 업로드 + QR 생성
 ↓
인쇄
 ↓
완료 + QR 제공

🧠 PRD (Product Requirements Document)
1. 제품명
🎉 해솔네컷 (Haesol 4Cut)
2. 주요 사용자

신입생

행사 방문자

운영 스태프(최소 개입)

3. 핵심 기능
🎨 UI

학교 로고 중심 디자인

학교 컬러 테마

마스코트 해솔이 프레임

📷 촬영 시스템

자동 타이머 8초

총 10장 연속 촬영

미리보기 없음 (몰입감)

🖼 선택 시스템

썸네일 10장 표시

4장 선택 시만 다음 활성화

☁ 저장 시스템

UUID 생성

Supabase Storage 업로드

DB에 메타 기록

🖨 인쇄 시스템

4x6 인화지 고정

선택 수량만큼 출력

📱 QR 갤러리

개인 URL 자동 생성

1개월 보관 정책

4. 비기능 요구사항

행사 8시간 무중단

네트워크 끊겨도 촬영 유지 → 재업로드 큐

오작동 최소화 UX

⚙ TRD (Technical Requirements Document)
📁 로컬 앱 구조 (Cursor 기준)
haesol4cut/
│
├─ main.py
├─ ui/
│   ├─ start.py
│   ├─ frame_select.py
│   ├─ quantity.py
│   ├─ capture.py
│   ├─ select.py
│   ├─ loading.py
│   └─ complete.py
│
├─ camera/
│   └─ controller.py
│
├─ image/
│   ├─ processor.py
│   └─ frame_overlay.py
│
├─ print/
│   └─ printer.py
│
├─ supabase/
│   └─ uploader.py
│
├─ qr/
│   └─ generator.py
│
└─ config.py

📸 촬영 로직
for i in range(10):
    countdown(8)
    capture_image()

🖼 프레임 합성
final = base_photo + frame_png

☁ 업로드 흐름
uuid = generate_uuid()
upload_images(uuid)
save_metadata(uuid)

🖨 인쇄
send_to_printer(final_strip)

🔗 QR 생성
url = f"https://domain/photo/{uuid}"
generate_qr(url)

🎨 UX/UI 디자인 가이드
🎓 컬러 시스템 (권장)

Primary: 학교 메인 블루

Accent: 골드/화이트

Background: 딥 네이비

🐥 해솔이 프레임 활용

프레임 유형:

환영형 (Welcome CHA!)

졸업 미리보기형

학교 랜드마크형

마스코트 인터랙션형

📱 버튼 UX 규칙

최소 80px 이상

대비 강하게

실수 방지 간격 확보

🚀 Cursor 빌드 전략
단계별 개발

1️⃣ UI 화면부터 완성
2️⃣ 카메라 연동
3️⃣ 프레임 합성
4️⃣ 프린터 연결
5️⃣ Supabase 업로드
6️⃣ QR 웹뷰어 연결

🌐 웹 갤러리 구조 (Next.js)
/photo/[uuid]
 ├─ 이미지 갤러리
 ├─ 다운로드 버튼
 └─ 만료 안내
