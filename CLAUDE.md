# 하루코스 (AI 맞춤 하루코스 추천 시스템)

현재 작업: `specs/001-custom-day-course/` (spec, plan, data-model, contracts)

## 스택

- 프런트엔드: Vue 3.4+, TypeScript 5, Vite 5, Pinia 2
- 백엔드: Node.js, Express 4, TypeScript 5, mysql2 3
- DB: MariaDB 12.1. SQL 직접 작성, ORM 없음
- 배포: Docker, Nginx, GitLab CI

## 규칙

- 비밀번호와 API 키는 환경 변수만 사용한다. 저장소에 넣지 않는다.
- Homebrew mysql 바이너리를 쓰지 않는다. CLI 접속은 Docker 컨테이너를 거친다.
- 통합 테스트는 `docker-compose.test.yml`의 MariaDB에서만 실행한다. 팀 DB에서 테스트하지 않는다.
- UI는 `design/SD_04_스타일가이드_맞춤하루코스.html`의 토큰과 컴포넌트를 따른다.
- 게이트(G0~G4) 차단은 버튼 비활성, 사유, 해제 방법을 함께 표시한다.
- 스키마 변경은 `data-model.md`와 마이그레이션 파일을 함께 수정한다.
