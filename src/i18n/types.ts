import type { Clinic } from '../data/clinic'
import type { IntlLang } from './locales'

export type QA = { q: string; a: string }
export type TxDetail = {
  /** 진료 이름(카드·메뉴·빵부스러기) */
  name: string
  /** <title> 앞부분 */
  metaTitle: string
  description: string
  eyebrow: string
  title: string
  lead: string
  /** 한 줄 답(한국어 t.short 번역) */
  answer: string
  imageAlt: string
  summary: string[]
  sections: { h: string; lead: string; p?: string[]; list?: string[] }[]
  steps: { title: string; desc: string }[]
  compare?: { caption: string; head: string[]; rows: string[][]; note: string }
  cautions: string[]
  faqs: QA[]
}

export type Dict = {
  lang: IntlLang
  /** 이 언어로 표시할 병원 이름 */
  name: (clinic: Clinic) => string
  /** 원장 표기(호칭 포함) */
  drName: string
  /** 원장 이름만(구조화 데이터 Person.name) */
  drPlain: string
  drShort: string
  ui: {
    skip: string; mainNav: string; mobileNav: string; langLabel: string; langListLabel: string; menuOpen: string; menuClose: string
    nav: { home: string; doctor: string; treatments: string; directions: string; firstVisit: string }
    home: string; call: string; callAbroad: string; kakao: string; directions: string; naverBooking: string; onlineForm: string
    koreanPage: string; koreanBadge: string; readMore: string; seeAll: string
    footerTitle: string; footerSub: (clinic: Clinic) => string; footerNotice: string; footerTranslated: string
    business: (clinic: Clinic) => string; contactLine: (clinic: Clinic) => string; rights: string
    quickActions: string; callShort: string; mapShort: string
  }
  hours: {
    title: string; day: string; time: string; note: string; closed: string
    days: Record<string, string>
    lunch: (t: string) => string
    notes: Record<string, string>
    wedClosedNote: string
    /** 한국어 관리자 문구 → 번역 (원문이 바뀌면 번역 대신 한국어 원문을 그대로 보여 준다) */
    sources: Record<string, string>
    upcoming: string
    autoWed: string
    tempOpen: string
    tempClosed: string
    date: (ymd: string) => string
  }
  /** 오시는 길 관리자 문구(한국어) → 번역 */
  dirSources: Record<string, string>
  home: {
    metaTitle: string; description: (c: { tueClose: string; clinic: Clinic }) => string
    eyebrow: string; lead: string; sub: string; trust: string[]; photoAlt: string
    facts: { address: string; station: string; stationValue: string; phone: string; late: string; lateValue: (close: string) => string }
    approach: { eyebrow: string; title: string; mission: string; order: string; principles: { title: string; text: string }[] }
    doctor: { eyebrow: string; title: string; quote: string; text: string; creds: string[]; link: string }
    care: { eyebrow: string; title: string; text: string; others: string; notOffered: string }
    basics: { eyebrow: string; title: string; items: { title: string; text: string }[] }
    hoursTitle: string
    location: { eyebrow: string; title: string; link: string }
    book: { eyebrow: string; title: string; phone: string; phoneHint: string; kakao: string; kakaoHint: string; naver: string; naverHint: string; form: string; formHint: string; walkIn: string }
    abroad: { title: string; text: string; link: string }
  }
  doctor: {
    metaTitle: string; description: string; eyebrow: string; quote: string; photoAlt: string
    philosophyEyebrow: string; philosophyTitle: string; philosophy: string[]
    storyEyebrow: string; story: { h: string; p: string }[]
    credEyebrow: string; credTitle: string
    labels: { education: string; license: string; career: string; training: string; societies: string }
    education: string[]; license: string[]; career: string[]; training: string[]; societies: string[]
    treatmentsLink: string
  }
  treatments: {
    metaTitle: string; description: string; eyebrow: string; title: string; lead: string
    coreTitle: string; otherTitle: string; otherLead: string
    names: Record<string, string>; shorts: Record<string, string>
    notOfferedTitle: string; notOffered: string
    feesTitle: string; fees: string; feesLink: string
    labels: { summary: string; steps: string; cautions: string; cautionsNote: string; faq: string; related: string; compareHint: string; detailsKorean: string; book: string }
    details: Record<string, TxDetail>
  }
  directions: {
    metaTitle: string; description: (clinic: Clinic) => string; eyebrow: string; title: string; lead: string
    addressTitle: string; addressLocal: string; taxiTitle: string; taxiHint: string; jibun: string; postal: string
    mapTitle: string; naverMap: string; kakaoMap: string; googleMap: string
    subwayTitle: string; subwayHint: string; busTitle: string; parkingTitle: string; landmarkTitle: string
    phoneTitle: string; phoneHint: string
  }
  firstVisit: {
    metaTitle: string; description: string; eyebrow: string; title: string; lead: string
    bookTitle: string; bookLead: string; bookItems: { title: string; text: string }[]; bookNote: string
    bringTitle: string; bring: { title: string; text: string }[]
    stepsTitle: string; steps: { title: string; text: string }[]
    anxietyTitle: string; anxiety: string; noSedation: string
    feesTitle: string; fees: string
    notOfferedTitle: string; notOffered: string
    healthTitle: string; health: string
    afterTitle: string; after: (phone: string) => string
    faqTitle: string; faqs: QA[]
  }
}
