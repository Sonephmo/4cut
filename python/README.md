# 해솔네컷 (Haesol 4Cut)

`requirement.md` 기반으로 구현한 Python 네이티브 포토부스 앱입니다.

## 기능

- Tkinter 키오스크 UI 플로우
- 8초 카운트다운 기반 10장 자동 촬영
- 10장 중 4장 선택
- 프레임 오버레이 + 4x6 스트립 생성
- 인쇄(Windows 기본 프린트 명령) 또는 로컬 프린트 복사본 저장
- Supabase 업로드(설정 시) + 로컬 큐 적재
- UUID 기반 갤러리 URL 및 QR 생성

## 실행

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
copy .env.example .env
python -m haesol4cut.main
```

## 출력 경로

- 촬영 결과: `outputs/<session_timestamp>/`
- 업로드 실패 큐: `outputs/queue/upload_queue.jsonl`
- 로컬 갤러리 백업: `outputs/gallery/<uuid>/`
- 프린트 대체 파일: `outputs/print_jobs/`

## 큐 재업로드

```powershell
python -m haesol4cut.supabase.retry_queue
```

## 참고

- 카메라가 없거나 OpenCV 연결에 실패하면 플레이스홀더 이미지를 생성합니다.
- Supabase 정보가 없으면 로컬 저장과 큐 적재로 계속 동작합니다.
