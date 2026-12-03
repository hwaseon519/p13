/** 지역·조직·계정 정의. 시드 식별 규칙: 회원 이메일 도메인, 조직 이름, 지역 코드(고정 목록). */
export const SEED_DOMAIN = 'seed.harucourse.test';

export interface RegionDef {
  code: string;
  name: string;
  short: string;
  lat: number;
  lng: number;
  radiusKm: number;
  places: number; // festival 포함 총 장소 수
  hoods: string[];
  streets: string[];
  adjacent: string[];
}

export const REGIONS: RegionDef[] = [
  { code: 'seoul-seongdong', name: '서울특별시 성동구', short: '성동구', lat: 37.5634, lng: 127.0369, radiusKm: 2.4, places: 40,
    hoods: ['성수', '서울숲', '왕십리', '옥수', '금호', '행당', '뚝섬', '마장'], streets: ['성수이로', '왕십리로', '아차산로', '서울숲2길'],
    adjacent: ['seoul-gwangjin', 'seoul-dongdaemun', 'seoul-jongno', 'seoul-yongsan'] },
  { code: 'seoul-mapo', name: '서울특별시 마포구', short: '마포구', lat: 37.5663, lng: 126.9019, radiusKm: 2.8, places: 45,
    hoods: ['합정', '망원', '연남', '홍대', '상암', '공덕', '서교', '당인리'], streets: ['와우산로', '양화로', '월드컵북로', '독막로'],
    adjacent: ['seoul-seodaemun', 'seoul-yongsan'] },
  { code: 'seoul-jongno', name: '서울특별시 종로구', short: '종로구', lat: 37.5735, lng: 126.979, radiusKm: 2.2, places: 42,
    hoods: ['익선동', '북촌', '서촌', '삼청동', '혜화', '광장시장', '인사동', '종각'], streets: ['종로', '삼일대로', '율곡로', '자하문로'],
    adjacent: ['seoul-seodaemun', 'seoul-dongdaemun', 'seoul-seongdong', 'seoul-yongsan'] },
  { code: 'seoul-gangnam', name: '서울특별시 강남구', short: '강남구', lat: 37.5172, lng: 127.0473, radiusKm: 2.6, places: 40,
    hoods: ['역삼', '선릉', '논현', '신사', '압구정', '삼성', '청담', '대치'], streets: ['테헤란로', '논현로', '언주로', '도산대로'],
    adjacent: ['seoul-songpa', 'seoul-yongsan'] },
  { code: 'seoul-songpa', name: '서울특별시 송파구', short: '송파구', lat: 37.5145, lng: 127.1059, radiusKm: 2.6, places: 38,
    hoods: ['잠실', '석촌호수', '방이', '송리단길', '가락', '문정', '올림픽공원', '위례'], streets: ['올림픽로', '백제고분로', '송이로', '위례성대로'],
    adjacent: ['seoul-gangnam', 'seoul-gwangjin'] },
  { code: 'seoul-yongsan', name: '서울특별시 용산구', short: '용산구', lat: 37.5326, lng: 126.9906, radiusKm: 2.0, places: 34,
    hoods: ['이태원', '한남', '경리단', '용리단길', '해방촌', '삼각지', '용산역', '서빙고'], streets: ['이태원로', '한강대로', '녹사평대로', '서빙고로'],
    adjacent: ['seoul-mapo', 'seoul-jongno', 'seoul-seongdong', 'seoul-gangnam'] },
  // G0 미달 지역: 장소는 적고 인접 지역은 충분하다
  { code: 'seoul-seodaemun', name: '서울특별시 서대문구', short: '서대문구', lat: 37.5791, lng: 126.9368, radiusKm: 1.6, places: 11,
    hoods: ['신촌', '연희동', '홍제', '독립문'], streets: ['연세로', '통일로', '가좌로', '신촌로'], adjacent: ['seoul-mapo', 'seoul-jongno'] },
  { code: 'seoul-gwangjin', name: '서울특별시 광진구', short: '광진구', lat: 37.5385, lng: 127.0823, radiusKm: 1.5, places: 9,
    hoods: ['건대입구', '어린이대공원', '광나루', '자양'], streets: ['능동로', '아차산로', '자양로', '동일로'], adjacent: ['seoul-seongdong', 'seoul-songpa', 'seoul-dongdaemun'] },
  { code: 'seoul-dongdaemun', name: '서울특별시 동대문구', short: '동대문구', lat: 37.5744, lng: 127.04, radiusKm: 1.5, places: 8,
    hoods: ['회기', '청량리', '장안동', '답십리'], streets: ['왕산로', '천호대로', '한천로', '휘경로'], adjacent: ['seoul-seongdong', 'seoul-jongno', 'seoul-gwangjin'] },
];

export const ORGS = [
  { key: 'S1', name: '하루제휴그룹 (시드)', type: 'store', region: 'seoul-mapo' },
  { key: 'S2', name: '성수 로컬상점 협동조합 (시드)', type: 'store', region: 'seoul-seongdong' },
  { key: 'G1', name: '성동구청 관광과 (시드)', type: 'government', region: 'seoul-seongdong' },
  { key: 'G2', name: '종로구청 문화관광과 (시드)', type: 'government', region: 'seoul-jongno' },
] as const;

export type Role = 'user' | 'store_admin' | 'gov_admin' | 'admin';
export interface AccountDef {
  key: string; // 이메일 아이디
  role: Role;
  nickname: string;
  org?: 'S1' | 'S2' | 'G1' | 'G2';
  status: 'active' | 'disabled';
  note?: string;
}

const NICKS = ['하늘산책', '별빛여행자', '모모네', '느린걸음', '커피한잔', '서울나들이', '도토리', '바람결', '봄날의곰', '하루살이', '구름빵', '소소한행복',
  '길냥이', '파랑새', '달빛산책', '귤이', '여우비', '초록잎', '미니멀러', '주말탐험가', '라떼아트', '두루미', '한강러버', '골목대장', '호두과자', '꿈꾸는나비', '노을빛', '뚜벅이', '솜사탕', '시월의하루'];

export const ACCOUNTS: AccountDef[] = [
  { key: 'admin1', role: 'admin', nickname: '운영자 한결', status: 'active' },
  { key: 'admin2', role: 'admin', nickname: '운영자 이든', status: 'active' },
  { key: 'store1', role: 'store_admin', nickname: '마포 로스터리 김사장', org: 'S1', status: 'active' },
  { key: 'store2', role: 'store_admin', nickname: '연남 식당 박대표', org: 'S1', status: 'active' },
  { key: 'store3', role: 'store_admin', nickname: '성수 공방 최대표', org: 'S2', status: 'active' },
  { key: 'store4', role: 'store_admin', nickname: '강남 다이닝 정매니저', org: 'S2', status: 'active' },
  { key: 'gov1', role: 'gov_admin', nickname: '성동구 관광팀 박주무관', org: 'G1', status: 'active' },
  { key: 'gov2', role: 'gov_admin', nickname: '종로구 문화관광 이주무관', org: 'G2', status: 'active' },
  ...NICKS.map<AccountDef>((n, i) => ({
    key: `user${String(i + 1).padStart(2, '0')}`,
    role: 'user',
    nickname: n,
    status: 'active',
    note: i >= 24 ? '이력 없음' : i === 6 ? 'G3 시연: 극단 별점 반복' : i === 11 ? 'G3 시연: 전 장소 1점' : undefined,
  })),
  { key: 'inactive', role: 'user', nickname: '휴면계정', status: 'disabled', note: '비활성 계정(로그인 거부 시연)' },
];

export const emailOf = (key: string) => `${key}@${SEED_DOMAIN}`;
