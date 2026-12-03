/** 장소 이름 조합 재료, 업종별 속성, 후기 문구. 업종 코드는 catalog.ts와 같다. */
export interface CatSpec {
  adjs: string[];
  nouns: string[];
  pattern: 'hood-adj-noun' | 'adj-noun-hood' | 'hood-adj-noun-suffix';
  suffixes?: string[];
  price: [number, number];
  stay: [number, number];
  indoor: ('indoor' | 'outdoor' | 'both')[];
  open: [number, number]; // 분
  close: [number, number];
  alwaysOpenChance: number; // 영업시간 null
  breakChance: number;
  booking: number;
  parking: number;
  closure: { day: number; chance: number }[];
  moods: string[];
  desc: string[];
  weight: number;
}

export const CAT: Record<string, CatSpec> = {
  korean: {
    adjs: ['할매', '원조', '옛날', '진심', '고향', '푸근한', '큰집', '시골', '장인', '오래된'],
    nouns: ['손칼국수', '순대국', '한우구이', '보쌈', '삼겹살', '백반', '냉면', '비빔밥', '갈비탕', '곱창', '감자탕', '닭한마리', '생선구이', '국밥', '한정식', '설렁탕', '추어탕', '불고기', '막국수', '해장국', '수제비', '쌈밥', '두부요리', '족발', '장어구이', '김치찌개'],
    pattern: 'hood-adj-noun-suffix', suffixes: ['집', '식당', ' 본점'],
    price: [9000, 45000], stay: [50, 80], indoor: ['indoor'], open: [630, 690], close: [1260, 1320], alwaysOpenChance: 0, breakChance: 0.4,
    booking: 0.35, parking: 0.5, closure: [{ day: 0, chance: 0.2 }, { day: 1, chance: 0.08 }],
    moods: ['relaxed', 'lively', 'quiet'],
    desc: ['{hood}에서 오랫동안 사랑받는 한식당입니다. 직접 우린 육수와 정갈한 밑반찬이 특징입니다.', '점심 손님이 많은 동네 맛집으로, 푸짐한 양과 합리적인 가격이 장점입니다.', '국산 재료만 사용하며 매일 아침 재료를 손질해 맛이 한결같습니다.', '가족 단위 손님이 많고 단체석이 마련돼 있습니다.'],
    weight: 18,
  },
  western: {
    adjs: ['모어', '소소한', '더 플레이트', '오늘의', '블루 테이블', '그린 포크', '마리', '베이', '로즈', '어반'],
    nouns: ['파스타 바', '스테이크하우스', '브런치 키친', '화덕피자', '비스트로', '이탈리안 키친', '그릴', '수제버거', '오븐 키친', '와인 다이닝'],
    pattern: 'adj-noun-hood',
    price: [14000, 60000], stay: [60, 90], indoor: ['indoor'], open: [660, 690], close: [1290, 1350], alwaysOpenChance: 0, breakChance: 0.5,
    booking: 0.6, parking: 0.4, closure: [{ day: 1, chance: 0.3 }],
    moods: ['romantic', 'sentimental', 'lively'],
    desc: ['생면 파스타와 화덕 요리를 내는 양식당입니다. 와인 페어링 메뉴가 준비돼 있습니다.', '분위기 좋은 테라스석이 있어 데이트 코스로 인기가 많습니다.', '주말 브런치 메뉴를 운영하며 예약을 권장합니다.'],
    weight: 9,
  },
  japanese: {
    adjs: ['하나', '사쿠라', '스즈', '미야', '타케', '소라', '유키', '히노', '카제', '아카'],
    nouns: ['스시', '라멘', '이자카야', '돈카츠', '우동', '오마카세', '덮밥', '규카츠', '소바', '야키토리'],
    pattern: 'adj-noun-hood', suffixes: ['점'],
    price: [9000, 90000], stay: [50, 90], indoor: ['indoor'], open: [660, 720], close: [1260, 1380], alwaysOpenChance: 0, breakChance: 0.45,
    booking: 0.55, parking: 0.25, closure: [{ day: 0, chance: 0.2 }, { day: 1, chance: 0.15 }],
    moods: ['quiet', 'romantic', 'relaxed'],
    desc: ['일본에서 수련한 셰프가 운영하는 일식당입니다. 제철 재료로 메뉴가 바뀝니다.', '카운터석 중심의 작은 가게라 조용히 식사하기 좋습니다.', '점심 한정 세트 메뉴가 합리적입니다.'],
    weight: 8,
  },
  chinese: {
    adjs: ['홍룡', '금성', '대륙', '만리', '황금', '용문', '북경', '복만', '동방', '청해'],
    nouns: ['중화요리', '마라탕', '짬뽕', '딤섬', '양꼬치', '탕수육', '반점', '훠궈', '북경오리', '샤오롱바오'],
    pattern: 'adj-noun-hood',
    price: [8000, 40000], stay: [50, 75], indoor: ['indoor'], open: [660, 690], close: [1260, 1320], alwaysOpenChance: 0, breakChance: 0.3,
    booking: 0.3, parking: 0.45, closure: [{ day: 1, chance: 0.2 }],
    moods: ['lively', 'relaxed'],
    desc: ['직접 뽑은 면과 불맛 나는 요리가 자랑인 중식당입니다.', '단체 손님을 위한 룸이 있고 코스 요리도 가능합니다.', '배달보다 매장에서 먹는 맛이 낫다는 후기가 많습니다.'],
    weight: 5,
  },
  cafe: {
    adjs: ['오후의', '느린', '작은', '햇살', '온도', '숲속', '모퉁이', '달빛', '초록', '베이지', '한결', '소담', '연두', '구름', '잔잔한'],
    nouns: ['커피', '카페', '로스터스', '티룸', '베이커리', '커피랩', '디저트랩', '브루잉', '다방', '스튜디오'],
    pattern: 'adj-noun-hood',
    price: [5500, 13000], stay: [40, 70], indoor: ['indoor', 'both'], open: [480, 660], close: [1200, 1350], alwaysOpenChance: 0, breakChance: 0,
    booking: 0.06, parking: 0.2, closure: [{ day: 1, chance: 0.12 }],
    moods: ['quiet', 'sentimental', 'relaxed', 'romantic'],
    desc: ['직접 로스팅한 원두로 내리는 핸드드립이 인기인 카페입니다.', '통창으로 햇살이 들어오는 조용한 공간이라 오래 머물기 좋습니다.', '매일 구워내는 수제 디저트와 커피 조합이 좋습니다.', '반려견 동반이 가능한 카페입니다.'],
    weight: 20,
  },
  exhibition: {
    adjs: ['모던', '오브제', '빛의', '여백', '시간의', '도시의', '이음', '새벽', '결', '온'],
    nouns: ['현대미술관', '아트센터', '사진갤러리', '디자인뮤지엄', '미디어아트관', '공예박물관', '전시관', '아트스페이스', '갤러리', '아카이브관'],
    pattern: 'hood-adj-noun',
    price: [0, 20000], stay: [60, 100], indoor: ['indoor'], open: [600, 600], close: [1080, 1200], alwaysOpenChance: 0, breakChance: 0,
    booking: 0.4, parking: 0.5, closure: [{ day: 1, chance: 0.85 }],
    moods: ['quiet', 'sentimental', 'relaxed'],
    desc: ['기획전과 상설전을 함께 운영하는 전시 공간입니다. 도슨트 투어가 하루 두 번 있습니다.', '사진과 미디어아트 중심의 전시가 열리며 관람 후 카페를 이용할 수 있습니다.', '비 오는 날에도 즐길 수 있는 실내 전시 공간입니다.'],
    weight: 7,
  },
  sightseeing: {
    adjs: ['옛', '정겨운', '고즈넉한', '시간여행', '이야기', '도심 속', '한눈에', '추억의', '풍경', '서울'],
    nouns: ['전망대', '한옥길', '역사문화관', '고택', '성곽 전망쉼터', '기념관', '문화유산 해설길', '광장', '전통시장 투어', '근대사 박물관', '돌담길'],
    pattern: 'hood-adj-noun',
    price: [0, 15000], stay: [60, 100], indoor: ['outdoor', 'both'], open: [540, 540], close: [1080, 1140], alwaysOpenChance: 0.3, breakChance: 0,
    booking: 0.1, parking: 0.4, closure: [{ day: 1, chance: 0.15 }],
    moods: ['sentimental', 'relaxed', 'quiet'],
    desc: ['지역의 역사와 이야기를 만날 수 있는 관광 명소입니다. 해설 프로그램을 운영합니다.', '도심 풍경을 한눈에 볼 수 있어 사진 명소로도 알려져 있습니다.', '걸으며 둘러보기 좋은 코스로 외국인 관광객도 많이 찾습니다.'],
    weight: 7,
  },
  shopping: {
    adjs: ['모던', '어반', '아뜰리에', '수집가의', '하루', '동네', '골목', '오브제', '소소', '세컨드'],
    nouns: ['편집숍', '소품샵', '플리마켓', '독립서점', '빈티지숍', '복합쇼핑몰', '디저트 마켓', '로컬 상점가', '아울렛', '레코드숍', '향초 공방숍'],
    pattern: 'hood-adj-noun',
    price: [0, 30000], stay: [50, 90], indoor: ['indoor', 'both'], open: [630, 690], close: [1230, 1320], alwaysOpenChance: 0, breakChance: 0,
    booking: 0.05, parking: 0.55, closure: [{ day: 1, chance: 0.15 }, { day: 0, chance: 0.05 }],
    moods: ['lively', 'active', 'sentimental'],
    desc: ['지역 작가의 소품과 독특한 상품을 만날 수 있는 쇼핑 공간입니다.', '구경하는 재미가 있는 거리 상점가로 간식거리도 다양합니다.', '엄선한 브랜드를 모아 둔 편집숍으로 선물 고르기 좋습니다.'],
    weight: 6,
  },
  walk: {
    adjs: ['물결', '노을', '은행나무', '벚꽃', '느티나무', '바람', '초록', '단풍', '별빛', '오솔'],
    nouns: ['공원', '숲길', '하천 산책로', '둘레길', '수변 산책로', '근린공원', '정원', '언덕길', '둑길', '생태공원'],
    pattern: 'hood-adj-noun',
    price: [0, 0], stay: [40, 80], indoor: ['outdoor'], open: [360, 360], close: [1320, 1320], alwaysOpenChance: 0.6, breakChance: 0,
    booking: 0, parking: 0.5, closure: [],
    moods: ['relaxed', 'quiet', 'active', 'romantic'],
    desc: ['도심에서 가볍게 걷기 좋은 산책 코스입니다. 벤치와 쉼터가 곳곳에 있습니다.', '계절마다 다른 풍경을 볼 수 있어 사진 찍기 좋습니다.', '저녁 노을이 아름다워 연인과 함께 걷기 좋습니다.'],
    weight: 7,
  },
  experience: {
    adjs: ['손끝', '하루', '몽글', '소소한', '오롯이', '스튜디오', '아틀리에', '모아', '담담', '온기'],
    nouns: ['도자기 공방', '쿠킹클래스', '향수 만들기 공방', '방탈출 카페', 'VR 체험관', '가죽공방', '보드게임 카페', '꽃꽂이 클래스', '실내 클라이밍', '양궁 체험장', '캔들 공방', '전통주 클래스', '목공방', '베이킹 스튜디오'],
    pattern: 'adj-noun-hood',
    price: [15000, 65000], stay: [80, 120], indoor: ['indoor'], open: [600, 720], close: [1140, 1260], alwaysOpenChance: 0, breakChance: 0.1,
    booking: 0.85, parking: 0.35, closure: [{ day: 1, chance: 0.2 }, { day: 0, chance: 0.1 }],
    moods: ['active', 'lively', 'romantic'],
    desc: ['직접 만들어 가져갈 수 있는 체험 공간입니다. 초보자도 강사가 도와드립니다.', '2인 이상 예약제로 운영하며 재료비가 포함된 가격입니다.', '친구나 연인과 함께 즐기기 좋은 실내 체험입니다.'],
    weight: 8,
  },
};

export const CAT_ORDER = ['korean', 'western', 'japanese', 'chinese', 'cafe', 'exhibition', 'sightseeing', 'shopping', 'walk', 'experience'] as const;

export interface FestivalDef {
  name: string;
  region: string;
  phase: 'ongoing' | 'soon' | 'ended';
  startOffset: number;
  endOffset: number;
  owner: 'gov1' | 'gov2' | 'admin1';
  isActive: boolean;
  price: number;
  desc: string;
  mood: string;
}

export const FESTIVALS: FestivalDef[] = [
  { name: '서울숲 가을 재즈 페스티벌', region: 'seoul-seongdong', phase: 'ongoing', startOffset: -2, endOffset: 3, owner: 'gov1', isActive: true, price: 0,
    desc: '서울숲 일대에서 열리는 야외 재즈 공연과 플리마켓입니다. 누구나 무료로 입장할 수 있습니다.', mood: 'lively,romantic' },
  { name: '종로 한옥마을 가을 야행', region: 'seoul-jongno', phase: 'ongoing', startOffset: -5, endOffset: 10, owner: 'gov2', isActive: true, price: 5000,
    desc: '북촌과 서촌 한옥 골목을 밤에 걸으며 전통 공연과 체험을 즐기는 야간 행사입니다.', mood: 'sentimental,romantic' },
  { name: '홍대 거리예술 페스티벌', region: 'seoul-mapo', phase: 'soon', startOffset: 9, endOffset: 16, owner: 'admin1', isActive: true, price: 0,
    desc: '홍대 걷고싶은거리에서 버스킹, 거리 공연, 전시가 이어지는 축제입니다.', mood: 'lively,active' },
  { name: '석촌호수 단풍 산책 축제', region: 'seoul-songpa', phase: 'ended', startOffset: -25, endOffset: -18, owner: 'admin1', isActive: true, price: 0,
    desc: '석촌호수 주변 단풍길에서 열린 가을 산책 축제입니다. (종료, 기간 규칙으로 후보에서 제외)', mood: 'relaxed,romantic' },
  { name: '코엑스 푸드 위크', region: 'seoul-gangnam', phase: 'ended', startOffset: -14, endOffset: -7, owner: 'admin1', isActive: false, price: 8000,
    desc: '강남 일대 음식점이 참여한 푸드 행사입니다. (종료 후 비활성 처리)', mood: 'lively' },
];

// ---------- 후기 문구 ----------
export const SPOT_POS: Record<string, string[]> = {
  meal: ['음식이 정말 맛있었고 직원분들이 친절했어요.', '양이 푸짐하고 가격 대비 만족스러웠습니다.', '코스 중간에 점심으로 가기 딱 좋았어요. 다시 가고 싶어요.', '웨이팅이 조금 있었지만 기다린 보람이 있었습니다.', '국물이 진하고 반찬이 깔끔해서 좋았어요.', '분위기가 아늑해서 대화하기 좋았어요.', '예약하고 가니 바로 앉을 수 있어서 편했습니다.', '재료가 신선하고 간이 딱 맞았어요.'],
  cafe: ['커피 향이 좋고 조용해서 쉬어가기 좋았어요.', '디저트가 달지 않고 맛있었습니다. 좌석도 넉넉해요.', '창가 자리에서 보이는 풍경이 예뻤어요.', '산책하다가 들르기 좋은 위치예요.', '사장님이 친절하고 음료가 빨리 나왔어요.', '인테리어가 감각적이라 사진 찍기 좋았어요.', '라떼 아트가 예쁘고 맛도 좋았습니다.'],
  act: ['생각보다 볼거리가 많아서 시간 가는 줄 몰랐어요.', '코스에 넣기 좋은 곳이에요. 동선도 편했습니다.', '아이와 함께 와도 좋겠다는 생각이 들었어요.', '직원 설명이 친절해서 이해하기 쉬웠어요.', '날씨가 좋아서 더 즐거웠습니다. 추천해요.', '혼잡하지 않아서 여유롭게 둘러봤어요.', '체험 시간이 알차고 결과물도 마음에 들었어요.'],
};
export const SPOT_NEU: string[] = ['무난했어요. 특별하진 않지만 나쁘지 않았습니다.', '가격은 보통이고 분위기도 평범했어요.', '사람이 조금 많아서 정신이 없었지만 괜찮았어요.', '기대한 것만큼은 아니었어요. 한 번쯤은 괜찮습니다.', '위치는 좋은데 대기 시간이 길었어요.'];
export const SPOT_NEG: string[] = ['대기 시간이 너무 길었고 응대가 아쉬웠어요.', '가격에 비해 양이 적고 맛도 평범했습니다.', '영업시간 안내와 달라서 헛걸음할 뻔했어요.', '매장이 지저분하고 소음이 심했어요.', '예약했는데도 한참 기다렸습니다.', '기대했는데 관리가 안 되는 느낌이라 실망했어요.'];
export const EXTRA: string[] = ['다음에 또 올게요.', '친구에게 추천했어요.', '주차는 조금 불편했어요.', '주말엔 붐빌 것 같아요.', '가성비가 좋아요.', '화장실이 깨끗했어요.'];

export const FAIL_REASONS = [
  'AI 추천 엔진 응답 시간 초과로 코스를 만들지 못했습니다.',
  '지도 경로 정보를 가져오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  '날씨 정보 조회에 실패했습니다.',
  '결과 검증 실패: 영업시간 밖 방문이 포함되어 코스를 폐기했습니다.',
  '예산 안에서 조건에 맞는 후보 장소가 부족했습니다.',
];
