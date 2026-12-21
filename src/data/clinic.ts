export type ClinicHour = { day: string; open: string | null; close: string | null; lunch: string | null; note?: string }
/** 관리자에서 지정하는 날짜별 예외 (원장 요청 2026-10-01). date는 KST 'YYYY-MM-DD'. */
export type ExtraOpenDay = { date: string; open: string; close: string; lunch: string | null; note: string }
export type ExtraClosedDay = { date: string; note: string }

// 병원 기본 정보 — 기본값. 관리자 > 기본정보에서 D1(site_settings)로 덮어쓸 수 있음.
export const clinicDefaults = {
  name: '서울도담치과의원',
  shortName: '서울도담치과',
  nameEn: 'Seoul Dodam Dental Clinic',
  slogan: '이해될 때까지 설명하고, 필요한 만큼만 치료합니다.',
  mission: '환자가 자신의 상태를 충분히 이해하고, 부담 가능한 범위에서 꼭 필요한 치료를 제때 받을 수 있도록 돕습니다.',
  phone: '031-256-2872',
  // Bing 웹마스터 도구 소유 확인(msvalidate.01) — 한휘림 원장 2026-12-21 카톡. 관리자 > 기본정보에서 바꿀 수 있음.
  bingVerify: '3D537D9E7B3B07B536EFCAD789596A36',
  phoneTel: '+82-31-256-2872',
  // 주소·우편번호·전화 표기 기준 = 원장 지정 (2026-12-02 카톡). 네이버 플레이스 도로명·지번과 같고,
  // 우편번호 16439는 행정안전부 도로명주소 DB(카카오 우편번호 서비스)에서 '화양로 34'로 확인.
  address: '경기 수원시 팔달구 화양로 34 신우상가 2층 206, 207호',
  addressShort: '수원시 팔달구 화양로 34 신우상가 2층 206, 207호',
  addressJibun: '경기 수원시 팔달구 화서동 206-8',
  // 외국어판(/en·/ja·/zh) 주소 — 도로명주소 영문 표기(행안부 로마자 표기 순서: 상세 → 도로명 → 구 → 시 → 도). 관리자에서 수정 가능(addressEn).
  addressEn: '2F (Units 206–207), Sinu Sangga, 34 Hwayang-ro, Paldal-gu, Suwon-si, Gyeonggi-do',
  region: '수원시 팔달구 화서동',
  city: '수원',
  district: '팔달구',
  dong: '화서동',
  postalCode: '16439',
  // 네이버 플레이스 좌표 (2026-11-10 확인)
  geo: { lat: 37.2810569, lng: 126.9971351 },
  directions: {
    subway: '1호선 화서역에서 도보 약 10분',
    bus: '블루밍푸른숲아파트 정류장 하차 후 도보 1분',
    parking: '건물 사정상 주차가 어렵습니다. 인근 공영주차장 또는 대중교통 이용을 권장드립니다.',
    landmark: '신우상가 2층 (1층 입구에 서울도담치과 파란 간판)',
  },
  hours: [
    { day: '월', open: '09:00', close: '18:00', lunch: '13:00–14:00' },
    { day: '화', open: '14:00', close: '20:30', lunch: null, note: '야간진료' },
    { day: '수', open: null, close: null, lunch: null },
    { day: '목', open: '09:00', close: '18:00', lunch: '13:00–14:00' },
    { day: '금', open: '09:00', close: '18:00', lunch: '13:00–14:00' },
    { day: '토', open: '09:00', close: '14:00', lunch: null },
    { day: '일', open: null, close: null, lunch: null },
  ] as ClinicHour[],
  // 임시 진료일·임시 휴진일 — 관리자 '진료시간·기본정보'에서 추가 (site_settings extraOpenDays / extraClosedDays)
  extraOpenDays: [] as ExtraOpenDay[],
  extraClosedDays: [] as ExtraClosedDay[],
  hoursNote: '공휴일 휴진. 마감 30분 전 접수 마감.',
  hoursException: '공휴일이 있는 주에는 수요일에도 평일 시간으로 진료합니다. 해당 주의 일정은 예약 전 확인해 주세요.',
  founded: '2022-05-10',
  foundedNote: '2002년 반석치과 → 2020년 서울도담치과 개원 → 2022년 5월 한휘림 원장 인수',
  business: {
    name: '서울도담치과의원',
    owner: '한휘림',
    regNo: '631-01-02911',
    openDate: '2022년 5월 10일',
    type: '보건업 / 치과의원',
  },
  channels: {
    naverPlace: 'https://map.naver.com/p/search/서울도담치과/place/13229580',
    // Verified from this clinic's Naver Place booking button, 2026-09-07.
    naverBooking: 'https://m.booking.naver.com/booking/13/bizes/1258951?theme=place&lang=ko&area=ple',
    naverBlog: 'https://blog.naver.com/verygood2875',
    instagram: 'https://www.instagram.com/seouldodam',
    kakao: 'http://pf.kakao.com/_pLxlBn',
  },
  // 검색엔진용 공식 채널(Dentist 스키마 sameAs) — 원장 지정 목록 (2026-12-02). 유튜브는 개인 채널이라 제외.
  // 관리자 > 진료시간·기본정보에서 한 줄에 하나씩 수정 (site_settings sameAs).
  sameAs: [
    'https://m.place.naver.com/hospital/13229580/home',
    'https://m.booking.naver.com/booking/13/bizes/1258951',
    'https://blog.naver.com/verygood2875',
    'https://dodamdc.tistory.com/',
    'https://medium.com/@huilimhan',
    'https://www.quora.com/profile/Huilim-Han',
    'https://www.instagram.com/seouldodam',
    'http://pf.kakao.com/_pLxlBn',
  ] as string[],
  // 의료진 Person 스키마 sameAs 덮어쓰기 (slug → 주소 목록). 비어 있으면 data/doctors.ts 의 sameAs 사용.
  doctorSameAs: {} as Record<string, string[]>,
  reviews: { count: 782, asOf: '2026년 8월', source: '네이버 방문자 리뷰' },
  email: 'verygood2875@gmail.com',
  // 신청서 Q24–25 + 회신서 A9 원문 재확인 (2026-09-06): 깔끔·모던 + 따뜻·친근.
  // 블루를 메인으로 유지하고 생명·자연의 그린을 포인트로 사용하도록 원장 승인.
  // 블루는 기존 로고 기준. 아래 그린 HEX는 승인된 색상 방향을 구현한 디자인 선택.
  brand: { primary: '#0069B3', primaryDark: '#00548F', accent: '#B9E7A6', ink: '#23303A', charcoal: '#575757', bg: '#F7F4EF', peach: '#F7E4D6', mint: '#E1EEE8' },
}

export type Clinic = typeof clinicDefaults

export function getNaverBookingUrl(clinic: Pick<Clinic, 'channels'>): string {
  try {
    const url = new URL(clinic.channels.naverBooking)
    if (url.protocol === 'https:' && ['booking.naver.com', 'm.booking.naver.com'].includes(url.hostname) && /^\/booking\/\d+\/bizes\/\d+/.test(url.pathname) && !url.username && !url.password) return url.href
  } catch { /* Unconfigured/invalid links must not become public booking buttons. */ }
  return ''
}

// 인근 유입 지역 (지역 SEO 조합용)
export const nearbyAreas = [
  { slug: 'hwaseo', name: '화서동', full: '수원시 팔달구 화서동', note: '병원 소재지' },
  { slug: 'hwaseo-station', name: '화서역', full: '수원시 팔달구 화서역', note: '1호선 화서역 도보 10분' },
  { slug: 'paldal', name: '팔달구', full: '수원시 팔달구', note: '' },
  { slug: 'jeongja', name: '정자동', full: '수원시 장안구 정자동', note: '' },
  { slug: 'yulcheon', name: '율전동', full: '수원시 장안구 율전동', note: '' },
  { slug: 'cheoncheon', name: '천천동', full: '수원시 장안구 천천동', note: '' },
  { slug: 'seodun', name: '서둔동', full: '수원시 권선구 서둔동', note: '' },
  { slug: 'gugun', name: '구운동', full: '수원시 권선구 구운동', note: '' },
  { slug: 'tap', name: '탑동', full: '수원시 권선구 탑동', note: '' },
  { slug: 'suwon-station', name: '수원역', full: '수원시 팔달구 수원역', note: '' },
  { slug: 'jangan', name: '장안구', full: '수원시 장안구', note: '' },
  { slug: 'gwonseon', name: '권선구', full: '수원시 권선구', note: '' },
  { slug: 'suwon', name: '수원', full: '수원시', note: '' },
]
