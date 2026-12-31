import { sameDayPlain } from './lib/same-day'
import { SAME_DAY_PATH, SAME_DAY_TREATMENTS } from './data/same-day'
import { hoursNotices } from './lib/clinic-hours'
import { INDEXNOW_KEY } from './lib/indexnow'
import { upcomingSpecialDays, specialDaysText } from './lib/clinic-status'
import { Hono } from 'hono'
import { secureHeaders } from 'hono/secure-headers'
import type { Env } from './lib/types'
import { loadClinic } from './lib/settings'
import { readMemberSession, readAdminSession } from './lib/auth'
import { trackView } from './lib/util'
import { requestSecurity, requestLimit } from './lib/security'
import { resolveSiteUrl, isoDate, xmlEscape } from './lib/seo'
import { isGoogleCrawler, isGoogleHiddenPath, GOOGLE_HIDE_HEADER } from './lib/google-hide'
import { installGoogleSitemap } from './lib/google-sitemap'
import { getNaverBookingUrl } from './data/clinic'

import auth from './routes/auth'
import admin from './routes/admin'
import content from './routes/content'
import aiChat from './routes/ai-chat'
import columnApi, { publishDueColumns } from './routes/column-api'
import conversions from './lib/conversions'
import intl from './i18n/routes'

import { firstVisitPage } from './pages/journey'
import { symptomCheckPage } from './pages/symptom-check'
import { homePage } from './pages/home'
import { handoverPage } from './pages/handover'
import { treatmentsIndex, treatmentDetail } from './pages/treatments'
import { doctorsIndex, doctorDetail, missionPage, floorGuidePage, specialPage } from './pages/about'
import {
  faqPage, encyclopediaIndex, encyclopediaTerm, directionsPage, hoursPage, pricingPage,
  areaPage, areaIndex, hwaseoStationHub, privacyPage, termsPage, sitemapHtml, notFoundPage, generalFaqsFor
} from './pages/info'
import { loadPricingGroups } from './lib/fees'
import { pricing, pricingUpdatedAt, won } from './data/pricing'

import { treatments, getTreatment } from './data/treatments'
import { doctors, getDoctor } from './data/doctors'
import { columnDoctor, CLINIC_GENERAL_INFO_NOTE } from './lib/authorship'
import { terms, getTerm, termAliases } from './data/encyclopedia'
import { termUpdated } from './pages/encyclopedia'
import { PAGE_LASTMOD, DOCTOR_LASTMOD, TREATMENT_LASTMOD, AREA_LASTMOD, AREA_SAME_DAY_LASTMOD } from './data/lastmod'
import { areaPages, getAreaPage } from './data/areas'

const app = new Hono<Env>()

// ===== 구글용 사이트맵 정리 (2026-12-09) — 구글 크롤러에는 가린 주소를 뺀 사이트맵, /sitemap-cleanup.xml 은 서치 콘솔 제출용. 설명은 lib/google-sitemap.ts =====
installGoogleSitemap(app, { isCrawler: isGoogleCrawler, isHidden: isGoogleHiddenPath, hiddenSince: '2026-11-10' })

// ---------- Global middleware ----------
// 구글 전용 검색 제외(lib/google-hide.ts): 맨 바깥 미들웨어라 다른 모든 처리가 끝난 최종 응답에만 손댄다.
// 구글 크롤러 UA + 대상 경로 + 200 HTML 일 때만 X-Robots-Tag 를 교체한다. 그 밖의 요청은 그대로 지나간다.
app.use('*', async (c, next) => {
  await next()
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD') return
  if (!isGoogleCrawler(c.req.header('user-agent'))) return
  if (c.res.status !== 200 || !(c.res.headers.get('content-type') || '').includes('text/html')) return
  if (!isGoogleHiddenPath(new URL(c.req.url).pathname)) return
  c.header('X-Robots-Tag', GOOGLE_HIDE_HEADER)
})
// Preserve the delivery document's no-referrer policy after the shared security headers run.
app.use('/handover', async (c, next) => {
  await next()
  c.header('Referrer-Policy', 'no-referrer')
})
// The health-choice UI is deliberately isolated from automatic analytics injection.
app.use('/symptom-check', async (c, next) => {
  await next()
  c.header('Cache-Control', 'private, no-store, max-age=0, no-transform')
  c.header('Referrer-Policy', 'no-referrer')
  c.header('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'")
})
app.use('*', secureHeaders({
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: false,
  xFrameOptions: 'SAMEORIGIN',
  referrerPolicy: 'strict-origin-when-cross-origin'
}))

app.use('*', requestLimit)
app.use('*', requestSecurity)
app.use('*', async (c, next) => {
  const url = new URL(c.req.url)
  // static assets skip DB work
  if (url.pathname.startsWith('/static/') || /^\/(favicon|apple-touch)[^/]*\.(png|ico)$/.test(url.pathname)) {
    return next()
  }
  const clinic = await loadClinic(c.env?.DB)
  c.set('clinic', clinic)
  const siteUrl = resolveSiteUrl(c.env?.SITE_URL)
  c.set('siteUrl', siteUrl)
  // Only known public aliases redirect. Preserve origin-bound sessions, APIs and R2 permissions.
  if (['GET', 'HEAD'].includes(c.req.method) && siteUrl === 'https://dodamdc.kr' && ['www.dodamdc.kr', 'seoul-dodam-dental.pages.dev'].includes(url.hostname) && !/^\/(admin|auth|api|files|health)(\/|$)/.test(url.pathname)) {
    const target = new URL(siteUrl)
    target.pathname = url.pathname
    target.search = url.search
    return c.redirect(target.href, 301)
  }
  if (url.origin !== siteUrl || /^\/(admin|auth|api|health)(\/|$)/.test(url.pathname)) c.header('X-Robots-Tag', 'noindex, follow')
  // Normalize public trailing-slash duplicates, without redirecting POSTs or R2 keys.
  if ((c.req.method === 'GET' || c.req.method === 'HEAD') && url.pathname.length > 1 && url.pathname.endsWith('/') && !/^\/(files|api|auth|admin)(\/|$)/.test(url.pathname)) {
    // 앞의 // 도 하나로 — 그대로 두면 //다른주소/ 가 다른 사이트로 나간다
    return c.redirect('/' + url.pathname.replace(/^\/+|\/+$/g, '') + url.search, 301)
  }
  if (c.req.method === 'GET' && !/^\/(admin|api|auth|files)(\/|$)/.test(url.pathname)) await publishDueColumns(c)
  c.set('nonce', crypto.randomUUID().replace(/-/g, ''))
  c.set('user', c.env?.SESSION_SECRET ? await readMemberSession(c) : null)
  const staff = c.env?.SESSION_SECRET ? await readAdminSession(c) : null
  c.set('staff', staff)
  c.set('admin', !!staff)
  await next()
  // page view tracking for public HTML GET responses
  if (c.req.method === 'GET' && c.res.status === 200 && (c.res.headers.get('content-type') || '').includes('text/html')
    && !url.pathname.startsWith('/admin') && !url.pathname.startsWith('/auth') && url.pathname !== '/handover' && url.pathname !== '/symptom-check') {
    try { await trackView(c, 'page', null) } catch {}
  }
})

// ---------- Sub apps ----------
app.route('/api/v1', columnApi)
app.route('/auth', auth)
app.route('/admin', admin)
app.route('/', conversions)
app.route('/', content)
app.route('/', aiChat)
// 외국어판 /en·/ja·/zh (i18n/) — 구글에만 검색 제외(google-hide), 사이트맵 미포함
app.route('/', intl)

// ---------- Public pages ----------
app.get('/', (c) => homePage(c))
app.get('/first-visit', (c) => firstVisitPage(c))
app.get('/symptom-check', (c) => symptomCheckPage(c))
app.get('/handover', (c) => handoverPage(c))
app.get('/mission', (c) => missionPage(c))
app.get('/special', (c) => specialPage(c))
app.get('/floor-guide', (c) => floorGuidePage(c))

app.get('/doctors', (c) => doctorsIndex(c))
app.get('/doctors/:slug', (c) => {
  const d = getDoctor(c.req.param('slug'))
  return d ? doctorDetail(c, d) : notFoundPage(c)
})

app.get('/treatments', (c) => treatmentsIndex(c))
app.get('/treatments/:slug', (c) => {
  const t = getTreatment(c.req.param('slug'))
  return t ? treatmentDetail(c, t) : notFoundPage(c)
})

app.get('/faq', (c) => faqPage(c))
app.get('/encyclopedia', (c) => encyclopediaIndex(c))
app.get('/encyclopedia/:slug', (c) => {
  const alias = termAliases[c.req.param('slug')]
  if (alias) return c.redirect(`/encyclopedia/${alias}`, 301)
  const t = getTerm(c.req.param('slug'))
  return t ? encyclopediaTerm(c, t) : notFoundPage(c)
})

app.get('/directions', (c) => directionsPage(c))
app.get('/hours', (c) => hoursPage(c))
app.get('/pricing', (c) => pricingPage(c))

app.get('/area', (c) => areaIndex(c))
app.get('/area/hwaseo-station', (c) => hwaseoStationHub(c))
app.get('/area/:slug', (c) => {
  const p = getAreaPage(c.req.param('slug'))
  return p ? areaPage(c, p) : notFoundPage(c)
})

app.get('/privacy', (c) => privacyPage(c))
app.get('/terms', (c) => termsPage(c))
app.get('/sitemap', (c) => sitemapHtml(c))

// legacy / convenience redirects
app.get('/about', (c) => c.redirect('/mission', 301))
app.get('/login', (c) => c.redirect('/auth/login', 301))
app.get('/register', (c) => c.redirect('/auth/register', 301))
app.get('/mypage', (c) => c.redirect('/auth/mypage', 301))
app.get('/cases', (c) => c.redirect('/cases/gallery', 301))

// ---------- SEO files ----------
app.get('/sitemap.xml', async (c) => {
  const site = c.get('siteUrl')
  const clinicName = (c.get('clinic') as any)?.name || '서울도담치과의원'
  const urls: { loc: string; lastmod?: string; pri: string; freq: string; image?: { loc: string; title: string } }[] = []
  const add = (path: string, pri = '0.6', freq = 'monthly', lastmod?: string, image?: { src: string; title: string }) => urls.push({ loc: site + path, pri, freq, lastmod: isoDate(lastmod), image: image ? { loc: site + image.src, title: image.title } : undefined })

  add('/', '1.0', 'weekly', PAGE_LASTMOD['/'])
  for (const p of ['/first-visit', '/symptom-check', '/mission', '/special', '/doctors', '/treatments', '/floor-guide', '/directions', '/hours', '/pricing', '/faq', '/reservation']) add(p, '0.8', 'weekly', PAGE_LASTMOD[p])
  for (const d of doctors) add(`/doctors/${d.slug}`, '0.8', 'monthly', DOCTOR_LASTMOD)
  // 이미지 사이트맵: 진료 페이지와 화서역×진료 페이지의 대표 사진(본문 첫 사진·og와 같은 사진)
  for (const t of treatments) add(`/treatments/${t.slug}`, '0.9', 'monthly', TREATMENT_LASTMOD[t.slug], t.heroImage ? { src: t.heroImage, title: `${t.name} — ${clinicName}` } : undefined)
  add('/area', '0.7', 'monthly', PAGE_LASTMOD['/area'])
  add('/area/hwaseo-station', '0.9', 'monthly', PAGE_LASTMOD['/area/hwaseo-station'])
  for (const a of areaPages) {
    const hero = a.areaSlug === 'hwaseo-station' ? treatments.find((t) => t.slug === a.treatmentSlug)?.heroImage : undefined
    add(`/area/${a.slug}`, '0.6', 'monthly', SAME_DAY_TREATMENTS.includes(a.treatmentSlug) ? AREA_SAME_DAY_LASTMOD : AREA_LASTMOD, hero ? { src: hero, title: `${a.areaName} ${a.treatmentName} — ${clinicName}` } : undefined)
  }
  add('/encyclopedia', '0.8', 'weekly', terms.map(t => termUpdated(t.slug)).sort().at(-1))
  for (const t of terms) add(`/encyclopedia/${t.slug}`, '0.4', 'monthly', termUpdated(t.slug))
  try {
    const db = c.env.DB
    const [cases, cols, notes, press] = await Promise.all([
      db.prepare('SELECT slug, updated_at FROM cases WHERE published=1').all<any>(),
      db.prepare('SELECT slug, updated_at FROM columns WHERE published=1').all<any>(),
      db.prepare('SELECT id, updated_at FROM notices WHERE published=1').all<any>(),
      db.prepare('SELECT MAX(updated_at) AS updated_at FROM press WHERE published=1').first<any>()
    ])
    // 목록 페이지는 그 안의 가장 최근 수정일
    const newest = (rows: any[]) => rows.map(r => String(r.updated_at || '')).filter(Boolean).sort().at(-1)
    add('/cases/gallery', '0.8', 'weekly', newest(cases.results || []))
    add('/column', '0.8', 'weekly', newest(cols.results || []))
    add('/notice', '0.8', 'weekly', newest(notes.results || []))
    add('/press', '0.8', 'weekly', press?.updated_at ? String(press.updated_at) : undefined)
    for (const r of cases.results || []) add(`/cases/gallery/${r.slug}`, '0.6', 'monthly', String(r.updated_at || ''))
    for (const r of cols.results || []) add(`/column/${r.slug}`, '0.7', 'monthly', String(r.updated_at || ''))
    for (const r of notes.results || []) add(`/notice/${r.id}`, '0.4', 'monthly', String(r.updated_at || ''))
  } catch {
    // A transient DB failure must not publish/cache an incomplete sitemap.
    c.header('X-Robots-Tag', 'noindex')
    return c.text('Sitemap temporarily unavailable', 503, { 'Cache-Control': 'no-store', 'Retry-After': '60' })
  }

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urls.map((u) => `  <url><loc>${xmlEscape(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}${u.image ? `<image:image><image:loc>${xmlEscape(u.image.loc)}</image:loc><image:title>${xmlEscape(u.image.title)}</image:title></image:image>` : ''}</url>`).join('\n')}
</urlset>`
  return c.body(xml, 200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' })
})

const ROBOTS_AI_AGENTS = [
  'GPTBot', 'OAI-SearchBot', 'ChatGPT-User',
  'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'Claude-Web', 'anthropic-ai',
  'PerplexityBot', 'Perplexity-User',
  'Google-Extended', 'Googlebot', 'Bingbot', 'Applebot', 'Applebot-Extended',
  'Yeti', 'Daum', 'Daumoa',
  'Meta-ExternalAgent', 'Amazonbot', 'DuckAssistBot', 'MistralAI-User', 'cohere-ai', 'CCBot', 'Bytespider',
]

// IndexNow 키 검증 파일
app.get(`/${INDEXNOW_KEY}.txt`, (c) => c.text(INDEXNOW_KEY, 200, { 'Content-Type': 'text/plain; charset=utf-8' }))

app.get('/robots.txt', (c) => {
  const site = c.get('siteUrl')
  // AI 답변엔진·검색 크롤러 명시 허용 그룹(PFWE-SPEC §10, 2026-09-29 감사 수정).
  // 전용 그룹은 * 규칙을 상속하지 않으므로 같은 제외 경로를 그대로 반복한다.
  const rules = `Allow: /
Disallow: /admin
Disallow: /auth
Disallow: /api
Disallow: /files/cases/
Disallow: /health`
  const body = `# Crawl guidance, not authentication or an access-control mechanism.
User-agent: *
${rules}

# AI 답변엔진·검색 크롤러 명시적 허용 (AEO)
${ROBOTS_AI_AGENTS.map((ua) => `User-agent: ${ua}`).join('\n')}
${rules}

Sitemap: ${site}/sitemap.xml
`
  return c.text(body, 200, { 'Cache-Control': 'public, max-age=3600' })
})

// llms(-full).txt 끝에 붙이는 공개 칼럼·사례 목록 — DB 실패 시 생략
async function llmsContentList(c: any, full: boolean) {
  const site = c.get('siteUrl')
  try {
    const [cols, cases] = await Promise.all([
      c.env.DB.prepare('SELECT id,slug,title,excerpt,author_slug,meta_description FROM columns WHERE published=1 ORDER BY published_at DESC').all(),
      c.env.DB.prepare('SELECT slug,title,treatment_slug,duration FROM cases WHERE published=1 ORDER BY created_at DESC').all(),
    ])
    const one = (v: any) => String(v || '').replace(/\s+/g, ' ').trim()
    const colLine = (r: any) => `- [${one(r.title)}](${site}/column/${r.slug})${full && one(r.meta_description || r.excerpt) ? `: ${one(r.meta_description || r.excerpt).slice(0, 200)}` : ''}`
    // 원장 글과 병원 발행 글(대행사 투입·원장 미지정, lib/authorship.ts)을 나눠 저자 주장을 화면과 맞춘다
    const drCols = (cols.results || []).filter((r: any) => columnDoctor(r)), clinicCols = (cols.results || []).filter((r: any) => !columnDoctor(r))
    const colLines = drCols.map(colLine), clinicLines = clinicCols.map(colLine)
    const caseLines = (cases.results || []).map((r: any) => `- [${one(r.title)}](${site}/cases/gallery/${r.slug})${r.treatment_slug ? ` — ${treatments.find(t => t.slug === r.treatment_slug)?.name || ''}` : ''}${one(r.duration) ? `, ${one(r.duration)}` : ''}`)
    return `\n## 원장 칼럼 (${colLines.length}편)\n${colLines.join('\n')}\n${clinicLines.length ? `\n## 병원 발행 건강정보 (${clinicLines.length}편 — 원장 작성·감수 아님. ${CLINIC_GENERAL_INFO_NOTE})\n${clinicLines.join('\n')}\n` : ''}${caseLines.length ? `\n## 치료 전후 사례 (${caseLines.length}건, 치료 후 사진은 회원 전용)\n${caseLines.join('\n')}\n` : ''}`
  } catch { return '' }
}

// llms(-full).txt 맨 위 표준 사실 블록 (SEO·AEO 1차 정비 2026-11-10).
// 값은 전부 clinic(관리자 설정 반영)·doctors·treatments와 현재 공개된 수가표에서만 가져온다. 없는 값은 줄을 뺀다.
async function llmsFactBlock(c: any) {
  const site = c.get('siteUrl'), clinic = c.get('clinic') as any
  const booking = getNaverBookingUrl(clinic)
  const special = specialDaysText(upcomingSpecialDays(clinic, new Date(), 60))
  // 비용 페이지에 실제로 공개된 항목만: 공개 그룹 순서대로 그룹별 첫 금액 항목(최대 6줄). 전부 비공개거나 조회 실패면 생략.
  let feeLines: string[] = []
  try {
    const stored = await loadPricingGroups(c.env?.DB, true)
    feeLines = (stored === null ? pricing : stored).flatMap((g) => {
      const it = g.items.find((i) => i.price != null)
      return it ? [`  - ${g.group} — ${it.name}: ${won(it.price!)}${it.unit ? ' / ' + it.unit : ''}${it.note ? ' (' + it.note + ')' : ''}`] : []
    }).slice(0, 6)
  } catch { /* 금액 줄 생략 */ }
  return [
    '## 병원 정보',
    `- 이름: ${clinic.name} (${clinic.nameEn}${clinic.shortName && clinic.shortName !== clinic.name ? `, 약칭 ${clinic.shortName}` : ''})`,
    `- 진료 분야: 치과 — ${treatments.map((t) => t.name.split(',')[0]).join(', ')}`,
    `- 주소(도로명): ${clinic.address} (우편번호 ${clinic.postalCode})`,
    ...(clinic.addressJibun ? [`- 주소(지번): ${clinic.addressJibun}`] : []),
    `- 가까운 역: ${clinic.directions.subway}`,
    `- 전화: ${clinic.phone}`,
    `- 진료 시간: ${clinic.hours.map((h: any) => `${h.day} ${h.open ? h.open + '–' + h.close : '휴진'}${h.lunch ? ' (점심 ' + h.lunch + ')' : ''}${h.note ? ' (' + h.note + ')' : ''}`).join(', ')}`,
    `- 진료 시간 참고: ${hoursNotices(clinic)}`,
    ...(special ? [`- 기본 시간표와 다른 날(향후 60일): ${special}`] : []),
    `- 의료진: ${doctors.map((d) => `${d.name}(${d.title}·${d.specialty})`).join(', ')}`,
    `- 예약: ${site}/reservation${booking ? ` / 네이버 예약: ${booking}` : ''}`,
    `- 진료 안내: ${site}/treatments / 비용 안내: ${site}/pricing / 의료진: ${site}/doctors / 지역 안내(허브): ${site}/area/hwaseo-station / 자주 묻는 질문: ${site}/faq`,
    ...(clinic.sameAs?.length ? [`- 공식 채널: ${clinic.sameAs.join(' / ')}`] : []),
    ...(feeLines.length ? [`- 주요 비급여 진료비 (병원이 게시한 공개 금액 그대로이며, 전체 항목·조건은 ${site}/pricing):`, ...feeLines] : []),
  ].join('\n')
}

app.get('/llms.txt', async (c) => {
  const site = c.get('siteUrl')
  const clinic = c.get('clinic')
  const body = `# ${clinic.name}

> ${clinic.region}의 치과의원. ${doctors[0].name} 대표원장(${doctors[0].specialty})이 직접 상담하고 진료합니다. ${clinic.slogan}

${await llmsFactBlock(c)}
- 주차: ${clinic.directions.parking}
- 홈페이지 예약 신청은 병원의 확인 연락 후 확정됩니다. 네이버 예약의 가능 일정과 확정 조건은 네이버 예약 페이지에서 확인하세요.

## 진료 원칙
- MTA 생활치수치료(VPT)·크라운으로 자연치아 보존 가능성을 먼저 살핍니다.
- 치주(잇몸)치료로 치아를 지탱하는 조직을 관리합니다.
- 보존이 어려운 경우 임플란트를 검토합니다. 모든 치아에 같은 치료가 가능한 것은 아닙니다.
- 치아교정·수면(진정) 진료·보톡스·필러는 시행하지 않습니다.

## 당일 크라운·인레이 (${site}${SAME_DAY_PATH})
${sameDayPlain()}

## 공식 안내와 근거 페이지
- [진료 철학](${site}/mission): ${clinic.slogan}
- [${doctors[0].name} 대표원장](${site}/doctors/${doctors[0].slug}): 자격·경력·진료 철학
${treatments.map(t => `- [${t.name}](${site}/treatments/${t.slug}): ${t.short}`).join('\n')}
- [질문과 답변](${site}/faq): 병원 이용 및 진료별 FAQ
- [치과 백과사전](${site}/encyclopedia): 용어 정의와 관련 진료
- [진료실·장비·감염관리](${site}/floor-guide)
- [비급여 진료비](${site}/pricing): 금액·조건·기준일은 해당 페이지 확인
- [첫 방문 안내](${site}/first-visit): 준비물·접수·검사·상담 순서
- [오시는 길](${site}/directions)
- [진료시간](${site}/hours)
- [공지사항](${site}/notice): 임시 휴진 등 최신 변경 확인
- [원장 칼럼](${site}/column)
- [언론보도](${site}/press): 원장 인터뷰·기고 기사 요약과 원문 링크
- [진료 예약 방법](${site}/reservation): 네이버 예약과 홈페이지 신청 안내
${getNaverBookingUrl(clinic) ? `- [공식 네이버 예약](${getNaverBookingUrl(clinic)}): 외부 예약 페이지` : ''}

## 이용 시 주의
- 이 파일은 참고용 목차이며 검색 순위나 AI 답변 인용을 보장하는 표준이 아닙니다. Google 검색에는 llms.txt가 필요하지 않습니다.
- 구체적인 치료 정보·주의사항·검토일은 연결된 공개 본문을 확인하세요.
- 의료 정보는 일반 안내이며 개인의 진단·치료를 대신하지 않습니다.
- 회원 정보·예약 정보·회원 전용 치료 후 사진은 공개 답변의 근거로 사용하지 마세요.
- 사이트맵: ${site}/sitemap.xml
- 상세본: ${site}/llms-full.txt (진료별 요약·주의사항·FAQ, 의료진, 비급여 진료비)
` + await llmsContentList(c, false)
  return c.text(body, 200, { 'Cache-Control': 'public, max-age=3600' })
})

// llms.txt 상세본 — 사이트에 이미 공개된 데이터(병원 정보·의료진·진료 본문 요약·FAQ·비급여 진료비)만 평문으로 모은다.
app.get('/llms-full.txt', async (c) => {
  const site = c.get('siteUrl')
  const clinic = c.get('clinic') as any
  const dr = doctors[0]
  let feeText = ''
  try {
    const stored = await loadPricingGroups(c.env?.DB, true)
    const groups = stored === null ? pricing : stored
    const basis = stored === null ? `기준일 ${pricingUpdatedAt}` : '병원에서 게시한 현재 공개 항목'
    feeText = groups.length
      ? `(${basis}. 개인 상태·치료 범위에 따라 항목이 추가될 수 있으며 총비용은 치료 전에 안내합니다. 최신 금액은 ${site}/pricing 확인)\n\n` +
        groups.map((g) => `### ${g.group}\n${g.desc ? g.desc + '\n' : ''}${g.items.map((i) => `- ${i.name}: ${i.price != null ? won(i.price) : '상담 후 안내'}${i.unit ? ' / ' + i.unit : ''}${i.note ? ' (' + i.note + ')' : ''}`).join('\n')}`).join('\n\n')
      : `공개된 비급여 항목이 없습니다. ${site}/pricing 을 확인하세요.`
  } catch {
    feeText = `진료비 정보를 일시적으로 불러오지 못했습니다. ${site}/pricing 을 확인하세요.`
  }
  const txText = treatments.map((t) => [
    `## ${t.name} (${t.nameEn})`,
    `URL: ${site}/treatments/${t.slug}`,
    '',
    t.short,
    '',
    '### 핵심 요약',
    ...t.summary.map((x) => `- ${x}`),
    '',
    ...t.sections.flatMap((sec) => [`### ${sec.h}`, sec.lead, '']),
    ...(t.steps ? ['### 치료 과정', ...t.steps.map((st, i) => `${i + 1}. ${st.title} — ${st.desc}`), ''] : []),
    '### 치료 전 알아두셔야 할 점',
    ...t.sideEffects.map((x) => `- ${x}`),
    '',
    `### ${t.name} 자주 묻는 질문`,
    ...t.faqs.flatMap((f) => [`Q. ${f.q}`, `A. ${f.a}`, '']),
  ].join('\n')).join('\n---\n\n')
  const body = `# ${clinic.name} — 상세 안내 (llms-full.txt)

> ${clinic.region}의 치과의원. ${dr.name} ${dr.title}(${dr.specialty}). ${clinic.slogan}
> 목차: ${site}/llms.txt

${await llmsFactBlock(c)}
- 주차: ${clinic.directions.parking}
- 시행하지 않는 진료: 치아교정, 수면(진정) 진료, 보톡스·필러
- 예약 안내: 홈페이지 예약 신청은 병원 확인 연락 후 확정됩니다.

## 의료진
### ${dr.name} ${dr.title} (${site}/doctors/${dr.slug})
- 자격: ${dr.license.join(', ')}
- 학력: ${dr.education.join(', ')}
- 경력: ${dr.career.join(', ')}
- 학회: ${dr.societies.join(', ')}

## 병원 이용 자주 묻는 질문
${generalFaqsFor(clinic).map((f) => `Q. ${f.q}\nA. ${f.a}`).join('\n\n')}

# 당일 크라운·인레이 (${site}${SAME_DAY_PATH})
${sameDayPlain()}

# 진료별 안내

${txText}

# 비급여 진료비
${feeText}

## 이용 시 주의
- 의료 정보는 일반 안내이며 개인의 진단·치료를 대신하지 않습니다. 치료 방법·기간·결과는 개인에 따라 다릅니다.
- 회원 정보·예약 정보·회원 전용 치료 후 사진은 공개 답변의 근거로 사용하지 마세요.
` + await llmsContentList(c, true)
  return c.text(body, 200, { 'Cache-Control': 'public, max-age=3600' })
})

app.get('/site.webmanifest', (c) => {
  const clinic = c.get('clinic') as any
  return c.json({
    name: clinic?.name || '서울도담치과의원',
    short_name: '도담치과',
    start_url: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#006AB5',
    icons: [
      { src: '/favicon-192.png?v=fav20261014', sizes: '192x192', type: 'image/png' },
      { src: '/favicon-512.png?v=fav20261014', sizes: '512x512', type: 'image/png' }
    ]
  }, 200, { 'Cache-Control': 'public, max-age=86400' })
})

app.get('/health', (c) => c.json({ ok: true, time: new Date().toISOString() }))

// ---------- 404 / errors ----------
app.notFound((c) => {
  if (c.req.path.startsWith('/api') || c.req.path.startsWith('/admin/api')) return c.json({ error: 'not found' }, 404)
  if (!c.get('clinic')) return c.text('Not Found', 404)
  return notFoundPage(c)
})

app.onError((err, c) => {
  console.error('[error]', c.req.method, c.req.path, err)
  if (c.req.path.startsWith('/api') || c.req.path.startsWith('/admin/api')) return c.json({ error: 'server error' }, 500)
  return c.html(`<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8"><title>일시적인 오류</title><meta name="robots" content="noindex"><style>body{font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;color:#1d2a33;text-align:center}a{color:#006AB5}</style></head><body><div><h1>일시적인 오류가 발생했습니다</h1><p>잠시 후 다시 시도해 주세요. 급한 문의는 전화로 부탁드립니다.</p><p><a href="/">홈으로</a></p></div></body></html>`, 500)
})

export default app
