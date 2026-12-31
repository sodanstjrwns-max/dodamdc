/**
 * 사이트맵 lastmod — 페이지 본문이 실제로 바뀐 날짜(git 기록 기준, 고정값).
 * 내용을 바꿀 때 해당 경로의 날짜를 함께 고친다. new Date()·빌드 시각 사용 금지.
 * DB 콘텐츠(칼럼·사례·공지·언론보도)는 각 행의 updated_at을 쓴다.
 */
export const PAGE_LASTMOD: Record<string, string> = {
  '/': '2026-12-31', // 당일 크라운·인레이 안내
  '/first-visit': '2026-12-31', // 당일 크라운·인레이 안내
  '/symptom-check': '2026-09-15',
  '/mission': '2026-12-31', // 당일 크라운·인레이 안내
  '/special': '2026-12-31', // 당일 크라운·인레이 안내
  '/doctors': '2026-12-31', // 당일 크라운·인레이 안내
  '/floor-guide': '2026-12-31', // 당일 크라운·인레이 안내
  '/treatments': '2026-12-31', // 당일 크라운·인레이 안내
  '/directions': '2026-10-01',
  '/hours': '2026-10-01',
  '/pricing': '2026-10-01',
  '/faq': '2026-12-31', // 당일 크라운·인레이 안내
  '/reservation': '2026-10-01',
  '/area': '2026-10-08', // 화서역 치과 안내 연결
  '/area/hwaseo-station': '2026-12-31', // 당일 크라운·인레이 안내
}
export const DOCTOR_LASTMOD = '2026-12-31'
/** 진료 상세: 진료 데이터 파일과 상세 템플릿(2026-09-29 제목 변경) 중 늦은 날짜 */
export const TREATMENT_LASTMOD: Record<string, string> = {
  'vpt-crown': '2026-12-31', periodontal: '2026-09-29', implant: '2026-09-29',
  endodontics: '2026-09-29', 'wisdom-tooth': '2026-09-29', restorative: '2026-12-31', prosthodontics: '2026-12-31',
  pediatric: '2026-10-01', 'oral-surgery': '2026-10-01', tmj: '2026-10-01', preventive: '2026-10-01', whitening: '2026-10-01',
}
/** 지역×진료 페이지: 진료시간 안내 문구가 마지막으로 바뀐 날(2026-10-01) */
export const AREA_LASTMOD = '2026-10-01'
/** 당일 크라운·인레이 안내를 넣은 지역×진료(충치·크라운·생활치수치료) */
export const AREA_SAME_DAY_LASTMOD = '2026-12-31'
