# Implementation Plan: AI 맞춤 하루코스 추천 시스템

**Branch**: `001-custom-day-course` | **Date**: 2026-11-07 | **Spec**: [spec.md](./spec.md)
**Input**: `specs/001-custom-day-course/spec.md`, `design/` 도면 전체, `Intent-Plan.md`

## Summary

사용자 조건으로 하루 코스를 생성하고, 수정, 예약, 실시간 재구성, 평가 학습까지 이어지는 웹 서비스를 만든다. 제휴 매장, 지자체, 운영자 기능을 포함한다.

Vue 3 프런트엔드와 Express REST 백엔드를 분리하고, MariaDB에 SD_03 스키마를 결함 수정 후 적용한다. 외부 연동(AI, 지도, 날씨, 예약)은 어댑터 뒤에 둬서 키나 계약이 없어도 전 기능을 시험할 수 있게 한다.

## Technical Context

**Language/Version**: TypeScript 5.x, Node.js 20 (지정값. 지원 종료 상태라 22 권장, [research R1](./research.md))
**Primary Dependencies**: Vue 3.4+, Vite 5, Pinia 2, Vue Router 4 / Express 4, mysql2 3, zod, argon2, jsonwebtoken, helmet, express-rate-limit, node-cron, web-push, @anthropic-ai/sdk
**Storage**: MariaDB 12.1.2 (`ABC9pioneer13`, 현재 빈 DB). SQL 직접 작성, ORM 없음
**Testing**: Vitest, Supertest, Playwright, axe. 통합 테스트는 로컬 Docker MariaDB 전용
**Target Platform**: Docker 컨테이너, Nginx 리버스 프록시와 HTTPS, GitLab CI/CD. 모바일 우선 반응형 웹
**Project Type**: Web application (frontend + backend)
**Performance Goals**: spec SC-001~012의 제안값. 코스 생성 95% 30초 이내, 변동 알림 95% 2분 이내
**Constraints**: WCAG 2.1 AA. SD_04 토큰 준수. Homebrew mysql 바이너리 사용 금지. 저장소에 비밀 정보 금지
**Scale/Scope**: 사용자 여정 S1~S6, 관리 S7·S8, 인증과 운영 검수 화면. 테이블 25개. 단일 백엔드 인스턴스

## Constitution Check

`.specify/memory/constitution.md`가 없어 프로젝트 헌장을 평가할 수 없다. 대신 설계 문서에 명시된 원칙을 임시 게이트로 삼았다. 정식 헌장이 생기면 다시 평가해야 한다.

| 임시 게이트 | 출처 | 설계 전 | 설계 후 |
|---|---|---|---|
| 게이트 차단은 버튼 비활성, 사유, 해제 방법으로 표현 | SD_02 U1 | 통과 | 통과: `GateError`와 C2 컴포넌트가 일대일 대응 |
| 해제 주체가 아니면 해제 수단 없음 | SD_02 U5 | 통과 | 통과: G3는 운영자 API만 |
| 유도값은 저장하지 않고 한 곳에서 계산 | SD_03 §1 | 통과 | 통과: 뷰와 서비스 단일 지점 |
| 화면에 없는 컬럼 금지 | SD_03 §1 | 통과 | 예외 있음: Complexity Tracking 참조 |
| 임계값을 지어내지 않음 | SD_03 §1 | 통과 | 통과: `app_setting`으로 분리하고 출처 표시 |
| UC 흐름으로 역추적 가능 | SD_01 §1-2 | 통과 | 통과: `x-fr`와 아래 모듈 표. FR-080~083은 신규 UC 필요 |
| 비밀 정보 비노출 | Intent-Plan 접속 정보 | 통과 | 통과: 환경 변수만 사용 |

위반 없음. speckit 스크립트와 템플릿이 없어 문서는 표준 구조로 직접 작성했다.

## Project Structure

### Documentation

```text
specs/001-custom-day-course/
├── spec.md
├── design-review.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/openapi.yaml
└── checklists/requirements.md
```

### Source Code

```text
backend/
├── migrations/            # 001_schema.sql, 002_views.sql ...
├── src/
│   ├── config/            # 환경 변수 검증
│   ├── db/                # 풀, 트랜잭션, 마이그레이션 실행기
│   ├── middleware/        # 인증, 역할, 비회원, 오류, Origin 검사
│   ├── gates/             # G0~G4 판정과 GateError, gate_event 기록
│   ├── adapters/          # recommendation/ routing/ weather/ booking/ push/
│   ├── modules/           # auth regions courses reservations disruptions
│   │                      # reviews places moderation notifications
│   ├── jobs/              # 변동 감시, 행사 종료, 자동 완료, 제안 만료
│   └── app.ts, server.ts
└── tests/                 # contract/ integration/ unit/

frontend/
├── src/
│   ├── styles/            # tokens.css (SD_04), base.css
│   ├── components/        # ProgressRail(C1) GateBlock(C2) CourseCard(C3)
│   │                      # CompareTable BudgetBar AppButton 입력·배지
│   ├── layouts/           # UserLayout, PartnerLayout, AdminLayout
│   ├── views/             # Auth S1~S8 Moderation
│   ├── stores/            # Pinia: auth course notification
│   ├── api/               # OpenAPI에서 생성한 타입과 클라이언트
│   └── router/            # 역할 가드
└── tests/                 # unit/ e2e/

docker-compose.test.yml
.gitlab-ci.yml
```

**Structure Decision**: Intent-Plan의 `frontend/`, `backend/` 분리 구조를 따른다. 백엔드는 도메인 모듈로 나누고, 게이트 판정을 `gates/`에 모아 설계의 단일 판정 원칙을 지킨다.

## 모듈과 요구사항 대응

| 모듈 | 화면 | 요구사항 | 도면 |
|---|---|---|---|
| auth | 로그인, 가입 | FR-001~005 | 프로토타입 |
| regions, courses | S1, S2 | FR-010~021, 090~093 | UC01, P1, G0, G1 |
| courses | S3 | FR-030~035 | UC02, P2 |
| reservations | S4 | FR-040~046 | UC03, P2, G2 |
| disruptions, jobs | S5 | FR-050~057 | UC04, P3 |
| reviews | S6 | FR-060~065 | UC05, P4, G3 |
| places | S7, S8 | FR-070~079 | UC06, UC07, P0, G4 |
| moderation | 검수 | FR-080~083 | 신규 |
| gates, 공통 UI | 전 화면 | FR-091, 092, 094, 095 | SD_02 §12~13, SD_04 |

## 핵심 설계 결정

- **코스 생성**: 서버가 후보를 거르고 엔진이 고른 뒤 서버가 재검증한다. 모델 출력을 믿지 않고 예산과 영업시간을 보장한다.
- **코스 버전**: 수정과 재구성은 같은 코드의 새 버전이다. 예약은 트랜잭션 안에서 새 버전으로 옮긴다.
- **권한**: 라우트마다 역할을 검사하고, 소유 범위(자기 코스, 담당 매장, 소속 기관)는 서비스 계층에서 다시 검사한다. 프런트엔드 가드는 편의 기능이다.
- **게이트**: 모든 차단은 같은 `GateError` 형식으로 응답하고, `gate_event`에 기록한다.
- **실제 연동 표시**: 시뮬레이션 예약과 추정 이동시간은 화면에 그렇게 표시한다.

## 구현 순서

1. **기반**: 저장소 구조, 환경 설정, 마이그레이션, 토큰과 공통 컴포넌트, 인증과 역할, 게이트 프레임워크
2. **US1 코스 생성**(P1): S1, S2, 규칙 엔진
3. **US2, US3, US4**(P2): 수정, 재구성과 알림, 평가와 학습
4. **US5, US6, US8**(P3): 예약, 매장 관리, 운영 검수
5. **US7**(P4): 관광 정보
6. **연동과 배포**: Claude 어댑터, 컨테이너, CI

## 위험

| 위험 | 영향 | 대응 |
|---|---|---|
| 예약 플랫폼 공개 API 미확인 | 실제 예약 불가 | 시뮬레이터, 화면 표시, 계약 시 어댑터 교체 |
| Node 20 지원 종료 | 보안 패치 없음 | Node 22 전환 권장 |
| 팀 DB 외부 포트 공개 | 공유 비밀번호 노출 시 위험 | 운영은 내부 주소, 비밀번호 교체 권장 |
| `Intent-Plan.md`에 평문 비밀번호 | 커밋 시 이력에 영구 노출 | 커밋 전 `.gitignore`에 추가 |
| 도면과 구현 차이 | 문서 불일치 | FR-080~083 UC와 SD_03 변경을 도면에 반영 |
| Claude 응답 시간과 비용 | SC-002, 운영비 | 구현 시 측정, 후보 축소, 모델 환경 변수 |

## Complexity Tracking

| 항목 | 필요한 이유 | 단순한 대안을 택하지 않은 이유 |
|---|---|---|
| 도면 외 테이블 9개 | 비회원, 동의, 알림, 지역, 조직은 명세 요구사항 | SD_03 구조로는 A2, A4, B10, B11을 해결할 수 없음 |
| 외부 연동 어댑터 | 키와 계약 없이 전 기능 시험, 실패 시나리오 재현 | 직접 호출은 시험과 실패 재현이 불가능함 |
| 규칙 엔진과 Claude 엔진 병행 | 자동 테스트에 과금과 비결정성을 넣지 않음 | Claude 단독은 키 없이 동작하지 않음 |
