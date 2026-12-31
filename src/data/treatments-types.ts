export type FAQ = { q: string; a: string }
export type Section = { h: string; lead: string; body: string[]; list?: string[] }
export type Step = { title: string; desc: string }
export type Treatment = {
  slug: string
  name: string
  nameEn: string
  category: string
  core: boolean // 핵심 TOP3
  order: number
  keywords: string[] // SEO / 지역 조합
  areaKey?: string // 지역 SEO URL 슬러그 (예: implant)
  short: string // 카드 한 줄
  seoTitle?: string // <title> 앞부분을 따로 쓸 때(없으면 '이름 | 과정·주의사항·FAQ — 수원 화서동')
  metaDescription: string // 페이지별로 작성한 완성 문장. 본문을 글자 수로 자르지 않음.
  heroTitle: string
  heroLead: string
  heroImage?: string
  summary: string[] // 결론 요약 박스
  sections: Section[]
  steps?: Step[]
  compare?: { caption: string; head: string[]; rows: string[][] }
  sideEffects: string[]
  related: string[] // 관련 진료 slugs
  encyclopedia: string[] // 관련 백과사전 용어 slugs
  faqs: FAQ[]
  reviewedAt: string
}
