// 외국어판 라우트: /en, /ja, /zh 아래 홈·원장·진료(목록·핵심 3개)·오시는 길·첫 방문 안내
// 사이트맵(sitemap.xml)에는 넣지 않는다 — 구글에 알리지 않기 위해(AGENTS.md 구글 대량 공개 금지·google-hide 참조).
import { Hono } from 'hono'
import type { Env } from '../lib/types'
import { INTL_LANGS, INTL_TREATMENTS } from './locales'
import { intlHome, intlDoctor, intlTreatments, intlTreatment, intlDirections, intlFirstVisit } from './pages'
import { doctors } from '../data/doctors'

const intl = new Hono<Env>()

for (const lang of INTL_LANGS) {
  intl.get(`/${lang}`, (c) => intlHome(c, lang))
  intl.get(`/${lang}/doctors/${doctors[0].slug}`, (c) => intlDoctor(c, lang))
  intl.get(`/${lang}/doctors`, (c) => c.redirect(`/${lang}/doctors/${doctors[0].slug}`, 301))
  intl.get(`/${lang}/treatments`, (c) => intlTreatments(c, lang))
  for (const slug of INTL_TREATMENTS) intl.get(`/${lang}/treatments/${slug}`, (c) => intlTreatment(c, lang, slug) || c.notFound())
  intl.get(`/${lang}/directions`, (c) => intlDirections(c, lang))
  intl.get(`/${lang}/hours`, (c) => c.redirect(`/${lang}/directions#hours`, 301))
  intl.get(`/${lang}/first-visit`, (c) => intlFirstVisit(c, lang))
}

export default intl
