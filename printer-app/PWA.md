# 두 PC에서 해솔네컷 인쇄하기

- 프린터 노트북은 기존 Printer-app을 실행합니다. 기존과 동일하게 photos 버킷에서 PNG를 내려받고 print_jobs의 pending 작업을 처리합니다. 실물 출력 시 이 노트북의 SKIP_PRINT는 false여야 합니다.
- 촬영용 Windows PC는 Node.js 22 이상과 이 폴더의 .env에 동일 프로젝트의 SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY를 준비합니다. 키는 서버 프로그램에서만 사용합니다. 촬영 PC에서 npm start를 실행하면 다른 노트북과 작업을 놓고 경쟁하므로 start-pwa.cmd만 실행합니다.

1. 촬영 PC에서 start-pwa.cmd를 실행하고 창을 유지합니다.
2. 같은 PC에서 https://haesol-4cut.vercel.app/ 을 엽니다. 인쇄하기를 누르면 브라우저의 로컬 네트워크 접근을 허용하고 1~4장을 선택합니다.
3. 접수 가능은 Supabase 연결 상태입니다. 다른 노트북의 프린터 전원이나 용지 상태는 알 수 없습니다. done은 Printer-app의 작업 처리 결과입니다.

촬영 PC의 printer-app 폴더에서 `start-pwa.cmd --test`로 DB와 인쇄를 생략하거나 `start-pwa.cmd --check`로 읽기 전용 연결 점검을 합니다. 촬영 PC의 SKIP_PRINT=true 역시 테스트 모드입니다.

연결 프로그램은 127.0.0.1:18787에서 촬영 사이트에만 응답합니다. 사진은 공개 photos 버킷에 임시 저장되며 URL을 알면 접근할 수 있습니다. 처리 성공·실패 후 해당 파일만 삭제합니다. 2분간 미접수된 작업은 pending 상태일 때만 취소합니다. printing에서 멈추면 15분 뒤 사진을 정리합니다. 연결이 끊기거나 앱이 종료되면 정리가 지연됩니다. 사용자 홈의 .haesol-print에는 재시도용 작업 식별자만 남고 재실행하면 정리를 재개합니다. 재실행 전에는 대기 중인 작업이 뒤늦게 출력될 수 있습니다.
