# Research: AI 맞춤 하루코스 추천 시스템

**작성일**: 2026-11-07
**확인 방법**: "실측"은 이번 계획 중 직접 조회한 결과, "웹"은 웹 검색 결과, "판단"은 근거를 바탕으로 한 결정이다.

## 실측 환경

| 항목 | 결과 |
|---|---|
| DB | MariaDB 12.1.2, utf8mb4 / utf8mb4_unicode_ci, 시간대 +09:00, STRICT_TRANS_TABLES |
| DB 상태 | `ABC9pioneer13` 테이블 0개, 전체 권한 보유. 읽기 전용으로만 확인했다 |
| 로컬 | Node v25.3.0, Docker CLI 있음, Docker 데몬 미실행 |

## R1. 런타임 버전

- **Decision**: Intent-Plan대로 Node 20을 기본으로 고정하되, `engines`와 Docker 베이스 이미지 한 줄로 22로 올릴 수 있게 한다. **22 LTS로 변경을 권장한다.**
- **Rationale**: Node 20은 2026-04-30에 지원이 끝나 보안 패치가 없다(웹). Node 22는 2027-04까지 지원된다(웹). 지정 스택을 임의로 바꾸지 않고 사용자 결정으로 남긴다.
- **Alternatives**: Node 24 이상은 지원 기간이 더 길지만 지정 버전과 차이가 더 크다.

## R2. 데이터 접근

- **Decision**: mysql2 Promise 풀과 직접 작성한 파라미터 SQL, 번호를 붙인 SQL 마이그레이션 파일과 작은 실행기를 쓴다.
- **Rationale**: Intent-Plan이 "SQL 쿼리 기반"으로 지정했다. SD_03의 뷰와 CHECK 제약을 그대로 활용한다.
- **Alternatives**: ORM은 지정 범위 밖이며 뷰 중심 설계와 맞지 않는다.

## R3. 인증과 권한

- **Decision**: argon2id 비밀번호 해시, httpOnly·Secure·SameSite=Lax 쿠키의 15분 JWT 액세스 토큰, DB에 해시로 저장하는 회전형 리프레시 토큰을 쓴다. 변경 요청은 Origin을 검사하고 로그인은 속도를 제한한다. 권한은 SD_03의 `member.role` 단일 컬럼에 `admin`을 더해 관리한다.
- **Rationale**: 토큰을 브라우저 스크립트에서 읽지 못하게 하고, 탈취 시 폐기할 수 있다. 역할별 저장 속성이 같아 역할 컬럼 하나로 충분하다는 SD_03 §5-3 판단을 유지한다.
- **Alternatives**: localStorage 토큰은 XSS에 취약하다. 서버 세션 저장소는 추가 저장소가 필요하다.

## R4. 비회원 처리

- **Decision**: 코스 생성 시 임의 토큰을 발급해 httpOnly 쿠키에 담고 DB에는 해시만 저장한다. 회원 전용 기능(예약, 평가, 푸시)은 권한으로 막는다. 로그인 시 진행 중인 비회원 코스를 회원에게 이관한다.
- **Rationale**: 프로토타입의 비회원 허용과 저장을 양립시키는 최소 구조다(design-review A4).

## R5. AI 추천엔진

- **Decision**: `RecommendationEngine` 어댑터 두 개를 둔다.
  - `rule`: 규칙 기반 점수화. 개발과 자동 테스트 기본값이며 과금이 없다.
  - `claude`: 공식 `@anthropic-ai/sdk`, 모델 `claude-opus-5-5`, 구조화 출력, `effort: "medium"`으로 시작.
- **처리 순서**: 서버가 영업시간, 휴무, 예산, 실내외로 후보를 먼저 거른다 → 모델은 후보 ID 중에서 고르고 순서와 근거를 낸다 → 서버가 결과를 재검증한다. 검증 실패는 G1이다.
- **Rationale**: 예산과 영업시간은 반드시 지켜야 하므로(SC-003) 모델 출력에 맡기지 않는다. 키가 없어도 전체 기능을 시험할 수 있다.
- **운영 주의**:
  - 코스 생성 실패 시 자동 전환하지 않는다. 규칙 엔진으로 몰래 바꾸면 "AI 코스"라는 설명이 거짓이 된다.
  - 명세에 따라 자동 재시도를 끄기 위해 SDK `maxRetries: 0`으로 설정한다.
  - 모델 ID는 환경 변수로 분리한다. Opus 5.5 단가는 입력 $4, 출력 $20(100만 토큰당)이다. 30초 목표(SC-002)는 구현 시 측정한다.
  - 사용자 후기는 프롬프트에 넣지 않고, 장소 설명은 지시가 아닌 데이터로 분리해 프롬프트 인젝션을 줄인다.

## R6. 지도·이동시간

- **Decision**: `RoutingProvider` 어댑터. 기본은 좌표 거리와 수단별 평균 속도로 계산하는 추정기이며 화면에 "예상"으로 표시한다. 자동차 구간은 키가 있으면 카카오모빌리티를 쓴다.
- **Rationale**: 카카오모빌리티 자동차 길찾기는 무료 쿼터 안에서 제휴 없이 사용할 수 있지만, 도보는 유료 제휴를 통해서만 제공된다(웹). 대중교통 지원은 확인하지 못했다.
- **미확인**: 대중교통 실경로 제공처는 계약 전 확인이 필요하다.

## R7. 날씨

- **Decision**: `WeatherProvider` 어댑터. 기본은 시나리오를 바꿀 수 있는 시뮬레이터이고, 실제 연동 후보는 기상청 단기예보다.
- **미확인**: 기상청 API의 현재 조건은 이번 검색에서 확인하지 못했다. 구현 시 공식 문서를 확인한다.

## R8. 예약 플랫폼

- **Decision**: `BookingProvider` 어댑터. 기본은 만석, 대기, 연동 실패를 재현하는 시뮬레이터다.
- **Rationale**: 캐치테이블의 공개 API나 개발자 문서를 찾지 못했다(웹). 공개 API가 없다는 뜻은 아니며 파트너 계약 확인이 필요하다. 테이블링은 관련 자료를 얻지 못했다.
- **영향**: 계약 전까지 **실제 매장 예약은 이뤄지지 않는다**. 화면에 시뮬레이션임을 표시해 사용자가 오해하지 않게 한다.

## R9. 비동기 코스 생성

- **Decision**: 생성 요청은 `generating` 상태의 코스와 함께 202를 돌려주고, 백엔드 프로세스 안에서 처리하며, 프런트엔드는 2초 간격으로 조회한다. 재시작 시 오래된 `generating`은 `failed`로 정리한다.
- **Rationale**: SD_03에 이미 `generating` 상태가 있고, 모델 호출이 길어도 프록시 시간 제한에 걸리지 않는다. 단일 인스턴스 규모에는 별도 큐가 과하다.

## R10. 변동 감시와 알림

- **Decision**: node-cron으로 5분마다 이용 중 코스를 점검하고, MariaDB `GET_LOCK`으로 중복 실행을 막는다. 같은 스케줄러가 행사 종료 비활성화, 자동 이용 완료, 만료 제안 정리를 맡는다. 알림은 `notification` 테이블에 저장한다. 화면은 30초마다 조회해 배지를 갱신하고, 회원은 Web Push로도 받는다.
- **Rationale**: Nginx 추가 설정이 필요한 SSE나 WebSocket보다 조회 방식이 단순하다. 5분 주기는 SC-005의 "감지 후 2분" 측정 기준과 충돌하지 않는다. 감지 시점부터 재기 때문이다.

## R11. 프런트엔드 디자인

- **Decision**: SD_04의 CSS 토큰을 `frontend/src/styles/tokens.css`로 그대로 옮기고 C1·C2·C3와 버튼, 입력, 배지를 직접 컴포넌트로 만든다. Pretendard는 자체 호스팅한다. UI 라이브러리는 쓰지 않는다. 프로토타입 7종의 흐름과 UX 문구를 화면 기준으로 삼는다.
- **Rationale**: SD_04가 정의한 디자인 시스템을 가장 직접적으로 따른다. UI 라이브러리는 게이트 차단 표현과 토큰 체계를 덮어쓰는 비용이 크다.

## R12. 테스트 격리

- **Decision**: 통합 테스트는 로컬 Docker의 MariaDB 12.1 컨테이너에서 실행한다. 팀 DB에서는 테스트하지 않는다. 테스트 도구는 Vitest, Supertest, Playwright, axe를 쓴다.
- **Rationale**: 초기화와 위반 데이터 삽입을 팀 서버에서 하면 안 된다. Docker 데몬은 현재 꺼져 있어 구현 전에 실행해야 한다.

## R13. 배포

- **Decision**: 프런트엔드(정적 서빙)와 백엔드 컨테이너 두 개로 구성한다. Nginx가 HTTPS를 종료하고 `/`는 프런트엔드로, `/api`는 백엔드로 보낸다. 포트와 도메인은 환경 설정으로 분리한다. 운영 DB는 내부 주소를 환경 변수로 쓴다. GitLab CI로 빌드, 테스트, 배포한다.
- **Rationale**: Intent-Plan의 지정 구성이다.

## R14. 개인정보 저장

- **Decision**: 이메일은 평문으로 저장해 고유 조회에 쓰고, 관리 화면에서는 마스킹한다. 애플리케이션 계층 암호화는 하지 않는다.
- **Rationale**: SD_03 §15의 암호화는 [추론] 항목이며, 조회용 블라인드 인덱스 구조가 추가로 필요하다. 동의 기록, 권한 제한, 통계 익명화를 먼저 적용한다. 개인정보 처리방침 확정 시 재검토한다.

## 구현 전 사용자 입력이 필요한 항목

설계는 막지 않지만, 해당 기능을 실제로 가동하려면 필요하다. 없으면 시뮬레이터로 동작한다.

| 항목 | 필요한 시점 | 없을 때 |
|---|---|---|
| 배포 서버, 포트, 도메인, GitLab 구성 | 배포 | 로컬에서만 실행 |
| `ANTHROPIC_API_KEY` | AI 코스 실제 생성 | 규칙 엔진으로 동작 |
| 지도·날씨 키, 예약 파트너 계약 | 실제 연동 | 추정·시뮬레이션 |
| VAPID 키 | Web Push | 자동 생성 가능 |
| Node 22 전환 여부, 성공 기준 수치 | 구현 시작 전 | Node 20, 제안값 사용 |

## Sources

- [End of life for Node.js v20](https://customerhub.wpvip.com/lobby/2026/01/29/end-of-life-for-node-js-v20/)
- [Node.js 20 Version Status](https://endoflife.ai/nodejs/20)
- [Node.js End-of-Life Dates](https://herodevs.com/blog-posts/node-js-end-of-life-dates-you-should-be-aware-of)
- [카카오내비 API 문서](https://developers.kakao.com/docs/latest/kakaonavi)
- [카카오모빌리티 Directions API 사용 신청 답변](https://devtalk.kakao.com/t/directions-api-navigation-api/149487)
- [캐치테이블 네이버 예약 연동 안내](https://docs.channel.io/catchtable/ko/articles/%EB%84%A4%EC%9D%B4%EB%B2%84-%EC%98%88%EC%95%BD-%EC%BA%90%EC%B9%98%ED%85%8C%EC%9D%B4%EB%B8%94%EB%A1%9C-%EA%B4%80%EB%A6%AC%ED%95%98%EA%B8%B0-b3fca984)
