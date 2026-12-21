import { clinicDefaults, type Clinic } from '../data/clinic'
import { doctors } from '../data/doctors'
import { parseClinicHours, parseExtraOpenDays, parseExtraClosedDays } from './clinic-hours'

/** 관리자에서 수정 가능한 기본정보 키 (한 곳에서 수정 → 전체 반영). type 'list' = 한 줄에 주소 하나. */
export const EDITABLE_KEYS: { key: string; label: string; type?: 'text' | 'textarea' | 'list'; help?: string }[] = [
  { key: 'name', label: '병원 공식 이름', help: '페이지 제목·로고 설명·검색엔진용 병원 정보(Dentist·WebSite 스키마 name)에 쓰입니다.' },
  { key: 'nameEn', label: '영문 병원 이름', help: '검색엔진용 병원 정보의 alternateName 입니다. 예: Seoul Dodam Dental Clinic' },
  { key: 'shortName', label: '병원 이름 (본문용 짧은 이름)', help: '"서울도담치과는 …"처럼 문장 속에 들어가는 이름입니다.' },
  { key: 'slogan', label: '슬로건', type: 'textarea' },
  { key: 'mission', label: '미션 문장', type: 'textarea' },
  { key: 'phone', label: '대표 전화', help: '예: 031-256-2872. 전화 걸기 버튼과 검색엔진용 전화번호도 함께 바뀝니다.' },
  { key: 'address', label: '도로명 주소', help: '예: 경기 수원시 팔달구 화양로 34 신우상가 2층 206, 207호. 하단 사업자 표기·오시는 길·검색엔진용 주소에 쓰입니다.' },
  { key: 'addressJibun', label: '지번 주소', help: '예: 경기 수원시 팔달구 화서동 206-8. 오시는 길에 함께 표시됩니다.' },
  { key: 'addressEn', label: '영문 주소 (외국어 페이지용)', help: '영어·일본어·중국어 페이지(/en·/ja·/zh)와 그 검색엔진용 주소에 쓰입니다. 예: 2F (Units 206–207), Sinu Sangga, 34 Hwayang-ro, Paldal-gu, Suwon-si, Gyeonggi-do' },
  { key: 'postalCode', label: '우편번호 (5자리)', help: '오시는 길 화면과 검색엔진용 주소(postalCode)에 쓰입니다.' },
  { key: 'addressShort', label: '주소 (짧게)', help: '페이지 아래 상담 안내 줄 등 짧은 자리에 쓰입니다.' },
  { key: 'hoursNote', label: '진료시간 비고' },
  { key: 'hoursException', label: '예외 진료 안내', type: 'textarea' },
  { key: 'directions.subway', label: '오시는길 - 지하철' },
  { key: 'directions.bus', label: '오시는길 - 버스' },
  { key: 'directions.parking', label: '오시는길 - 주차', type: 'textarea' },
  { key: 'directions.landmark', label: '오시는길 - 건물 안내' },
  { key: 'channels.naverPlace', label: '네이버 플레이스 URL' },
  { key: 'channels.naverBooking', label: '네이버 예약 URL (booking.naver.com 예약 페이지)' },
  { key: 'channels.naverBlog', label: '네이버 블로그 URL' },
  { key: 'channels.instagram', label: '인스타그램 URL' },
  { key: 'channels.kakao', label: '카카오톡 채널 URL' },
  { key: 'sameAs', label: '병원 공식 채널 주소 (검색엔진용 sameAs)', type: 'list', help: '한 줄에 주소 하나씩 적어 주세요. 네이버 플레이스·예약·블로그·인스타그램 등 병원 공식 채널만 넣습니다. 화면의 버튼 링크는 위 URL 칸에서 바꿉니다.' },
  ...doctors.map(d => ({ key: `doctorSameAs.${d.slug}`, label: `${d.name} ${d.title} 공개 프로필 주소 (원장 sameAs)`, type: 'list' as const, help: '한 줄에 주소 하나씩. 의료진 페이지의 원장 정보(Person 스키마)에 들어갑니다.' })),
  { key: 'reviews.count', label: '네이버 방문자 리뷰 수' },
  { key: 'reviews.asOf', label: '리뷰 수 기준 시점 (예: 2026년 8월)' },
  { key: 'email', label: '예약 알림 수신 이메일' },
  { key: 'ga4', label: 'GA4 측정 ID (G-XXXX)' },
  { key: 'gsc', label: 'Google Search Console 인증 메타 content' },
  { key: 'naverVerify', label: '네이버 서치어드바이저 인증 content' },
  { key: 'bingVerify', label: 'Bing 웹마스터 도구 인증 content (msvalidate.01)' },
]

const LIST_KEYS = new Set(EDITABLE_KEYS.filter(k => k.type === 'list').map(k => k.key))
export const isListKey = (key: string) => LIST_KEYS.has(key)
const MAX_LIST = 20

/** 공개 링크로 써도 되는 http(s) 주소인지 (계정정보·공백·역슬래시 포함 금지) */
export function safeHttpUrl(value: string): boolean {
  try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password && !/[\u0000-\u0020\\\\]/.test(value) } catch { return false }
}
/** 목록 입력(한 줄에 하나) → 앞뒤 공백 제거·빈 줄 제거·중복 제거한 배열 */
export function parseUrlList(value: string): string[] {
  return [...new Set(String(value || '').split(/\r?\n/).map(v => v.trim()).filter(Boolean))]
}
/** 저장 전 정리: 목록은 줄 단위로 정리, 나머지는 앞뒤 공백만 제거 */
export function normalizeSetting(key: string, value: string): string {
  return isListKey(key) ? parseUrlList(value).join('\n') : String(value ?? '').trim()
}
/** 대표 전화(031-256-2872) → 국제 표기(+82-31-256-2872). 이미 +로 시작하면 그대로. */
export function telFromPhone(phone: string): string {
  const p = String(phone || '').trim().replace(/[()\s]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')
  if (p.startsWith('+')) return p
  return p.startsWith('0') ? '+82-' + p.slice(1) : p
}

export function validSetting(key: string, value: string): boolean {
  if (key === 'hours') return value === '' || (value.length <= 3000 && parseClinicHours(value) !== null)
  if (key === 'extraOpenDays') return value === '' || (value.length <= 16000 && parseExtraOpenDays(value) !== null)
  if (key === 'extraClosedDays') return value === '' || (value.length <= 8000 && parseExtraClosedDays(value) !== null)
  if (!EDITABLE_KEYS.some(k => k.key === key) || value.length > 3000) return false
  if (!value) return true
  if (isListKey(key)) { const list = parseUrlList(value); return list.length <= MAX_LIST && list.every(safeHttpUrl) }
  if (key === 'postalCode') return /^\d{5}$/.test(value)
  if (['name', 'nameEn', 'shortName'].includes(key)) return value.length <= 100 && !/[<>]/.test(value)
  if (['address', 'addressJibun', 'addressShort', 'addressEn'].includes(key)) return value.length <= 200 && !/[<>]/.test(value)
  if (key === 'ga4') return /^G-[A-Z0-9]{4,20}$/.test(value)
  if (key === 'gsc' || key === 'naverVerify' || key === 'bingVerify') return /^[A-Za-z0-9_-]{8,256}$/.test(value)
  if (key === 'reviews.count') return /^\d{1,8}$/.test(value)
  if (key === 'phone') return /^[+\d() -]{8,30}$/.test(value)
  if (key === 'email') return /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(value)
  if (key.startsWith('channels.')) return safeHttpUrl(value)
  return true
}

function setPath(obj: any, path: string, value: any) {
  const parts = path.split('.')
  let cur = obj
  for (let i = 0; i < parts.length - 1; i++) {
    cur[parts[i]] = cur[parts[i]] ?? {}
    cur = cur[parts[i]]
  }
  const last = parts[parts.length - 1]
  cur[last] = typeof cur[last] === 'number' ? Number(value) : value
}

export function getPath(obj: any, path: string) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj)
}

/** 관리자 입력칸에 보여 줄 현재 값 (목록은 한 줄에 하나, 원장 sameAs 는 저장값이 없으면 기본 목록) */
export function settingDisplayValue(clinic: any, key: string): string {
  if (key.startsWith('doctorSameAs.')) {
    const slug = key.slice('doctorSameAs.'.length)
    return (clinic.doctorSameAs?.[slug] ?? doctors.find(d => d.slug === slug)?.sameAs ?? []).join('\n')
  }
  const v = getPath(clinic, key)
  return Array.isArray(v) ? v.join('\n') : String(v ?? '')
}

let cache: { at: number; clinic: Clinic } | null = null

export async function loadClinic(db: D1Database | undefined): Promise<Clinic & { ga4?: string; gsc?: string; naverVerify?: string }> {
  const base: any = structuredClone(clinicDefaults)
  if (!db) return base
  if (cache && Date.now() - cache.at < 30_000) return cache.clinic as any
  try {
    const { results } = await db.prepare('SELECT key, value FROM site_settings').all<{ key: string; value: string }>()
    for (const r of results || []) if (r.value !== null && (r.value !== '' || ['hoursNote', 'hoursException'].includes(r.key)) && validSetting(r.key, r.value)) {
      if (r.key === 'hours') base.hours = parseClinicHours(r.value)!
      else if (r.key === 'extraOpenDays') base.extraOpenDays = r.value ? parseExtraOpenDays(r.value)! : []
      else if (r.key === 'extraClosedDays') base.extraClosedDays = r.value ? parseExtraClosedDays(r.value)! : []
      else if (r.key === 'sameAs') base.sameAs = parseUrlList(r.value)
      else if (r.key.startsWith('doctorSameAs.')) base.doctorSameAs = { ...base.doctorSameAs, [r.key.slice('doctorSameAs.'.length)]: parseUrlList(r.value) }
      else setPath(base, r.key, r.value)
    }
    // 전화 버튼(tel:)·스키마 telephone 은 대표 전화에서 만든다 — 관리자에서 전화만 바꿔도 함께 바뀌도록.
    if (base.phone) base.phoneTel = telFromPhone(base.phone)
  } catch {
    /* 테이블 없을 수 있음 (마이그레이션 전) */
  }
  cache = { at: Date.now(), clinic: base }
  return base
}

export function invalidateClinicCache() {
  cache = null
}

export async function saveSettings(db: D1Database, entries: Record<string, string>) {
  entries = Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, EDITABLE_KEYS.some(e => e.key === k) ? normalizeSetting(k, v) : v]))
  if (Object.entries(entries).some(([k,v]) => !validSetting(k,v))) throw new Error('Invalid setting')
  const stmts = Object.entries(entries).map(([k, v]) =>
    db.prepare('INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP').bind(k, v),
  )
  if (stmts.length) await db.batch(stmts)
  invalidateClinicCache()
}
