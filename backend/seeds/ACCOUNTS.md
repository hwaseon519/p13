# 시드 계정 목록

`npx tsx src/db/seed.ts`가 만든 계정이다. 비밀번호는 `SEED_PASSWORD` 환경 변수(backend/.env)이며, 모든 계정이 같은 값을 argon2id로 해시해 쓴다. 저장소에는 비밀번호를 두지 않는다.

| 이메일 | 역할 | 닉네임 | 상태 | 소속·담당 | 비고 |
|---|---|---|---|---|---|
| admin1@seed.harucourse.test | 운영자 (admin) | 운영자 한결 | 활성 |  |  |
| admin2@seed.harucourse.test | 운영자 (admin) | 운영자 이든 | 활성 |  |  |
| store1@seed.harucourse.test | 제휴매장관리자 (store_admin) | 마포 로스터리 김사장 | 활성 | 하루제휴그룹 (시드) · 장소 6곳 |  |
| store2@seed.harucourse.test | 제휴매장관리자 (store_admin) | 연남 식당 박대표 | 활성 | 하루제휴그룹 (시드) · 장소 5곳 |  |
| store3@seed.harucourse.test | 제휴매장관리자 (store_admin) | 성수 공방 최대표 | 활성 | 성수 로컬상점 협동조합 (시드) · 장소 7곳 |  |
| store4@seed.harucourse.test | 제휴매장관리자 (store_admin) | 강남 다이닝 정매니저 | 활성 | 성수 로컬상점 협동조합 (시드) · 장소 4곳 |  |
| gov1@seed.harucourse.test | 지자체담당자 (gov_admin) | 성동구 관광팀 박주무관 | 활성 | 성동구청 관광과 (시드) · 장소 12곳 |  |
| gov2@seed.harucourse.test | 지자체담당자 (gov_admin) | 종로구 문화관광 이주무관 | 활성 | 종로구청 문화관광과 (시드) · 장소 11곳 |  |
| user01@seed.harucourse.test | 일반 사용자 (user) | 하늘산책 | 활성 |  |  |
| user02@seed.harucourse.test | 일반 사용자 (user) | 별빛여행자 | 활성 |  |  |
| user03@seed.harucourse.test | 일반 사용자 (user) | 모모네 | 활성 |  |  |
| user04@seed.harucourse.test | 일반 사용자 (user) | 느린걸음 | 활성 |  |  |
| user05@seed.harucourse.test | 일반 사용자 (user) | 커피한잔 | 활성 |  |  |
| user06@seed.harucourse.test | 일반 사용자 (user) | 서울나들이 | 활성 |  |  |
| user07@seed.harucourse.test | 일반 사용자 (user) | 도토리 | 활성 |  | G3 시연: 극단 별점 반복 |
| user08@seed.harucourse.test | 일반 사용자 (user) | 바람결 | 활성 |  |  |
| user09@seed.harucourse.test | 일반 사용자 (user) | 봄날의곰 | 활성 |  |  |
| user10@seed.harucourse.test | 일반 사용자 (user) | 하루살이 | 활성 |  |  |
| user11@seed.harucourse.test | 일반 사용자 (user) | 구름빵 | 활성 |  |  |
| user12@seed.harucourse.test | 일반 사용자 (user) | 소소한행복 | 활성 |  | G3 시연: 전 장소 1점 |
| user13@seed.harucourse.test | 일반 사용자 (user) | 길냥이 | 활성 |  |  |
| user14@seed.harucourse.test | 일반 사용자 (user) | 파랑새 | 활성 |  |  |
| user15@seed.harucourse.test | 일반 사용자 (user) | 달빛산책 | 활성 |  |  |
| user16@seed.harucourse.test | 일반 사용자 (user) | 귤이 | 활성 |  |  |
| user17@seed.harucourse.test | 일반 사용자 (user) | 여우비 | 활성 |  |  |
| user18@seed.harucourse.test | 일반 사용자 (user) | 초록잎 | 활성 |  |  |
| user19@seed.harucourse.test | 일반 사용자 (user) | 미니멀러 | 활성 |  |  |
| user20@seed.harucourse.test | 일반 사용자 (user) | 주말탐험가 | 활성 |  |  |
| user21@seed.harucourse.test | 일반 사용자 (user) | 라떼아트 | 활성 |  |  |
| user22@seed.harucourse.test | 일반 사용자 (user) | 두루미 | 활성 |  |  |
| user23@seed.harucourse.test | 일반 사용자 (user) | 한강러버 | 활성 |  |  |
| user24@seed.harucourse.test | 일반 사용자 (user) | 골목대장 | 활성 |  |  |
| user25@seed.harucourse.test | 일반 사용자 (user) | 호두과자 | 활성 |  | 이력 없음 |
| user26@seed.harucourse.test | 일반 사용자 (user) | 꿈꾸는나비 | 활성 |  | 이력 없음 |
| user27@seed.harucourse.test | 일반 사용자 (user) | 노을빛 | 활성 |  | 이력 없음 |
| user28@seed.harucourse.test | 일반 사용자 (user) | 뚜벅이 | 활성 |  | 이력 없음 |
| user29@seed.harucourse.test | 일반 사용자 (user) | 솜사탕 | 활성 |  | 이력 없음 |
| user30@seed.harucourse.test | 일반 사용자 (user) | 시월의하루 | 활성 |  | 이력 없음 |
| inactive@seed.harucourse.test | 일반 사용자 (user) | 휴면계정 | 비활성 |  | 비활성 계정(로그인 거부 시연) |

총 39개 계정. 이메일 도메인 `@seed.harucourse.test`가 시드 식별자이며 `--reset`은 이 도메인 회원과 그에 연결된 시드 행만 지운다.
