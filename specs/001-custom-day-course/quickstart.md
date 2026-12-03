# Quickstart: AI 맞춤 하루코스 추천 시스템

구현 후 실행과 검증 절차다. 아직 코드는 없으며, 이 문서가 구현의 완료 기준이 된다.

## 사전 준비

- Node 20(또는 전환 결정 시 22), Docker 데몬 실행
- `backend/.env.example`을 `backend/.env`로 복사해 값을 채운다. 비밀번호는 저장소에 넣지 않는다.

```dotenv
DB_HOST=mis.iptime.org        # 서버 내부에서는 192.168.0.91
DB_PORT=13306                 # 서버 내부에서는 3306
DB_USER=pioneer13
DB_NAME=ABC9pioneer13
DB_PASSWORD=
JWT_SECRET=
AI_PROVIDER=rule              # 키가 있으면 claude
ANTHROPIC_API_KEY=
ANTHROPIC_MODEL=claude-opus-5-5
ROUTING_PROVIDER=estimate
WEATHER_PROVIDER=simulator
BOOKING_PROVIDER=simulator
VAPID_PUBLIC_KEY=
VAPID_PRIVATE_KEY=
```

## 실행

```bash
# 백엔드
cd backend && npm install && npm run migrate && npm run dev

# 프런트엔드
cd frontend && npm install && npm run dev
```

## 자동 검증

```bash
docker compose -f docker-compose.test.yml up -d   # 테스트 전용 MariaDB. 팀 DB를 쓰지 않는다
cd backend && npm test
cd frontend && npm test && npm run test:e2e
```

## 시나리오 검증

테스트 픽스처 계정으로 확인한다. 시뮬레이터 시나리오는 테스트에서 어댑터 설정으로 바꾼다.

| # | 역할 | 절차 | 기대 결과 |
|:--:|---|---|---|
| 1 | 비회원 | 충분 지역에서 코스 생성 | 예산, 시간대, 영업시간을 지킨 코스 |
| 2 | 비회원 | 부족 지역 선택 | G0 차단, 버튼 비활성, 인근 지역 제시 |
| 3 | 비회원 | 엔진 실패 시나리오로 생성 | G1 차단, 재시도, 입력 보존 |
| 4 | 사용자 | 장소 변경, 예산 초과 대안 선택 | 전후 비교, 초과 고지, 승인 전 미확정 |
| 5 | 사용자 | 예약, 만석, 연동 실패 | 확정, 대기 중, G2와 연락처. 시뮬레이션 표시 |
| 6 | 사용자 | 예약 장소 변경 | 예약 취소 확인 후 진행, 다른 예약 유지 |
| 7 | 사용자 | 코스 확정 후 비 시나리오 | 알림, 배지, 실내 대체 비교, 승인과 거부 |
| 8 | 사용자 | 문제 직접 신고, 대체 없음 | 재구성 제안, 건너뛰기와 자유시간 |
| 9 | 사용자 | 이용 완료 후 평가, 일부 장소 제외 | 평점과 프로필 갱신, 다음 코스 반영 |
| 10 | 사용자 | 극단 별점 반복 제출 | G3 보류, "검수 중", 해제 버튼 없음 |
| 11 | 매장 관리자 | 종료가 시작보다 빠른 시간 입력 | G4 차단, 저장 비활성 |
| 12 | 매장 관리자 | 가격 40% 인상 저장 | 검수 중, 기존 가격 유지, 이력 기록 |
| 13 | 매장 관리자 | 다른 매장 URL 직접 접근 | 403 |
| 14 | 지자체 담당자 | 관광 정보 등록, 중복, 기간 행사 | 후보 반영, 병합·별도 선택, 종료 후 제외, 광고 표시 없음 |
| 15 | 운영자 | 보류 평가와 가격 변경 판정 | 반영과 반려 결과, 이력 기록 |
| 16 | 사용자 | 운영자 API 직접 호출 | 403 |
| 17 | 운영자 | 매장 관리자 계정 생성과 매장 연결, 이후 비활성화 | 연결된 매장만 수정 가능, 비활성 후 로그인 거부, 자가 가입으로 기관 역할 생성 불가 |
