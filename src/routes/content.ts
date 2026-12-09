import { hoursNotices, dayHoursText } from '../lib/clinic-hours'
import { thisWeekSpecialLines, SUBSTITUTE_WEDNESDAY_NOTE } from '../lib/clinic-status'
import { Hono } from 'hono'
import { safeFileKey, hasPublishedEditorialImage } from '../lib/content-safety'
import { canAccessStaff } from '../lib/security'
import { conversionScope, conversionStatement, cleanupConversions } from '../lib/conversions'
import { html, raw } from 'hono/html'
import type { Env } from '../lib/types'
import { Layout } from '../lib/layout'
import { columnHubLine, htmlHasHubLink } from '../lib/hub-link'
import { articleLd, truncate, physicianLd, isoDate, paginationPage, pressListLd, faqsFromArticleHtml, withFaqLd, absUrl, itemListLd, answerSummaryFromHtml, metaDescription } from '../lib/seo'
import { pingIndexNow } from '../lib/indexnow'
import { treatments, getTreatment } from '../data/treatments'
import { doctors, getDoctor } from '../data/doctors'
import { columnDoctor, CLINIC_GENERAL_INFO_NOTE } from '../lib/authorship'
import { autoLink } from '../data/encyclopedia'
import { pageHero, ctaStrip, articleHtml, imageAttrs, paginate, alertBox, naverBookingLink } from '../lib/ui'
import { getNaverBookingUrl } from '../data/clinic'
import { fmtDate, trackView, stripTags, formData, isEmail, normPhone } from '../lib/util'
import { sendReservationPush } from '../lib/push'
import { PRESS_SELECT, pressItem } from '../lib/press'

const content = new Hono<Env>()

// 중앙 대시보드 실예약 집계 — 최근 28일 vs 직전 28일 (created_at 은 UTC CURRENT_TIMESTAMP)
content.get('/api/local-stats', async (c) => {
  c.header('Cache-Control', 'private, no-store')
  // Dedicated server-to-server secret only; never query-string or repository keys.
  const expected = c.env.LOCAL_STATS_TOKEN
  if (!expected || c.req.header('authorization') !== `Bearer ${expected}`) return c.notFound()
  try {
    const row = await c.env.DB.prepare(
      `SELECT
         SUM(CASE WHEN created_at >= datetime('now','-28 days') THEN 1 ELSE 0 END) AS cur,
         SUM(CASE WHEN created_at >= datetime('now','-56 days') AND created_at < datetime('now','-28 days') THEN 1 ELSE 0 END) AS prev
       FROM reservations`
    ).first<{ cur: number | null; prev: number | null }>()
    const cur = Number(row?.cur ?? 0), prev = Number(row?.prev ?? 0)
    return c.json({ supported: true, tables: [{ name: 'reservations', cur, prev }], total: { cur, prev } })
  } catch { return c.json({ supported: false }) }
})
const PER = 12

// ── 파일 서빙 (R2) — 치료 후 사진은 로그인 필요 ──────────
content.get('/files/:key{.+}', async (c) => {
  const key = c.req.param('key')
  const reviewer = canAccessStaff(c.get('staff'), '/admin/cases') && !c.get('staff')?.bootstrap
  const namedAfter = /^cases\/after\//i.test(key) || /_after\.[a-z0-9]+$/i.test(key)
  if (namedAfter && !c.get('user') && !reviewer) return c.text('로그인이 필요합니다', 401)
  if (!safeFileKey(key)) return c.notFound()
  const refs = (await c.env.DB.prepare('SELECT published,CASE WHEN intra_after=? OR pano_after=? THEN 1 ELSE 0 END is_after FROM cases WHERE intra_before=? OR pano_before=? OR intra_after=? OR pano_after=?').bind(key,key,key,key,key,key).all<any>()).results || []
  const isAfter = namedAfter || refs.some(r => r.is_after)
  if (isAfter && !c.get('user') && !reviewer) return c.text('로그인이 필요합니다', 401)
  // A clinical reference wins over an editorial reference, even when the case is
  // unpublished or the same key is reused as a column cover. Staff review access
  // must not make a draft image indexable.
  const clinical = /^cases\//i.test(key) || isAfter || refs.length > 0
  const editorialPublished = !clinical && await hasPublishedEditorialImage(c.env.DB, key)
  const published = refs.some(r => r.published === 1 && (!isAfter || r.is_after === 1)) || editorialPublished
  if (!reviewer && !published) return c.notFound()
  const indexable = editorialPublished && new URL(c.req.url).origin === c.get('siteUrl')
  const obj = await c.env.R2.get(key)
  if (!obj) return c.notFound()
  // MIME tokens are case-insensitive; discard legacy parameters before emitting
  // our fixed image Content-Type. Missing/unsupported types still fail closed.
  const type = (obj.httpMetadata?.contentType || '').split(';', 1)[0].trim().toLowerCase()
  if (!['image/jpeg','image/png','image/webp','image/gif'].includes(type)) return c.notFound()
  return new Response(obj.body, { headers: {
    'Content-Type': type, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options':'nosniff',
    'Content-Disposition': 'inline', 'Cross-Origin-Resource-Policy':'same-origin',
    // Keep every R2 response non-cacheable so unpublishing is checked on the next
    // request. Search eligibility is separate from access and cache policy.
    'X-Robots-Tag': indexable ? 'index, follow' : 'noindex, noimageindex',
    ...(indexable ? { Link: `<${c.get('siteUrl')}/files/${key}>; rel="canonical"` } : {}),
    'Referrer-Policy':'no-referrer',
  } })
})

// ── 지역 자동완성 API ────────────────────────────────────
const REGIONS = [
  ...['화서동', '화서1동', '화서2동', '매교동', '매산동', '고등동', '지동', '우만동', '인계동', '행궁동', '매탄동', '원천동', '영통동', '망포동', '광교동', '정자동', '정자1동', '정자2동', '정자3동', '율전동', '천천동', '조원동', '송죽동', '파장동', '영화동', '연무동', '서둔동', '구운동', '탑동', '평동', '세류동', '권선동', '곡선동', '금곡동', '호매실동', '입북동', '당수동', '오목천동', '고색동'].map((d) => {
    const gu = ['화서동', '화서1동', '화서2동', '매교동', '매산동', '고등동', '지동', '우만동', '인계동', '행궁동'].includes(d) ? '팔달구' : ['매탄동', '원천동', '영통동', '망포동', '광교동'].includes(d) ? '영통구' : ['정자동', '정자1동', '정자2동', '정자3동', '율전동', '천천동', '조원동', '송죽동', '파장동', '영화동', '연무동'].includes(d) ? '장안구' : '권선구'
    return `수원시 ${gu} ${d}`
  }),
  '안산시 상록구 초지동', '안산시 단원구 고잔동', '안산시 상록구 사동', '화성시 봉담읍', '화성시 병점동', '화성시 향남읍', '화성시 동탄', '오산시 오산동', '용인시 수지구', '용인시 기흥구', '의왕시 내손동', '군포시 산본동', '안양시 만안구', '안양시 동안구 평촌동', '성남시 분당구', '서울시 관악구', '서울시 금천구',
]
content.get('/api/regions', (c) => {
  const q = (c.req.query('q') || '').trim()
  if (!q) return c.json({ results: [] })
  const results = REGIONS.filter((r) => r.includes(q)).slice(0, 8)
  return c.json({ results })
})

// ── 치료 전후 ────────────────────────────────────────────
const caseCard = (k: any) => html`<a href="/cases/gallery/${k.slug}" class="case-card reveal">
  <div class="case-thumb">${k.intra_before || k.pano_before ? html`<img src="/files/${k.intra_before || k.pano_before}" alt="${getTreatment(k.treatment_slug)?.name || k.title} 치료 전" width="480" height="320" loading="lazy" decoding="async">` : html`<span class="lock">사진 준비 중</span>`}<span class="tag">${getTreatment(k.treatment_slug)?.name || k.treatment_slug}</span></div>
  <div class="case-body"><h3>${k.title}</h3><p class="case-meta">${[k.age_group, k.gender, k.region, k.duration].filter(Boolean).join(' · ')}</p></div>
</a>`

content.get('/cases/gallery', async (c) => {
  const clinic = c.get('clinic') as any
  const tx = c.req.query('treatment') || '', dr = c.req.query('doctor') || ''
  const page = paginationPage(c.req.query('page'))
  const where = ['published=1']; const args: any[] = []
  if (tx) { where.push('treatment_slug=?'); args.push(tx) }
  if (dr) { where.push('doctor_slug=?'); args.push(dr) }
  const w = where.join(' AND ')
  const total = (await c.env.DB.prepare(`SELECT COUNT(*) n FROM cases WHERE ${w}`).bind(...args).first<any>())?.n || 0
  const rows = (await c.env.DB.prepare(`SELECT slug,title,treatment_slug,age_group,gender,region,duration,intra_before,pano_before FROM cases WHERE ${w} ORDER BY created_at DESC LIMIT ? OFFSET ?`).bind(...args, PER, (page - 1) * PER).all<any>()).results || []
  const filters = new URLSearchParams()
  if (tx) filters.set('treatment', tx)
  if (dr) filters.set('doctor', dr)
  const base = `/cases/gallery${filters.size ? '?' + filters.toString() : ''}`
  const body = html`${pageHero({ eyebrow: '치료 전후', title: html`사진으로 보는<br>치료 과정`, lead: '공개된 사례의 치료 전 사진은 누구나, 치료 후 사진은 병원 정책에 따라 회원에게 제공합니다. 모든 사례는 환자분 동의를 받아 개인정보를 제외하고 게시합니다.', crumbs: [{ name: '홈', href: '/' }, { name: '치료 전후', href: '/cases/gallery' }] })}
<section class="section"><div class="container">
  <h2 class="sr-only">진료별 게시물 목록</h2>
  <nav class="faq-filter reveal in" aria-label="진료별 보기"><a href="/cases/gallery" class="${!tx ? 'active' : ''}">전체</a>${treatments.map((t) => html`<a href="/cases/gallery?treatment=${t.slug}" class="${tx === t.slug ? 'active' : ''}">${t.name}</a>`)}</nav>
  ${rows.length && !c.get('user') ? html`<div class="locked-box reveal in"><p><strong>치료 후 사진은 회원에게만 공개됩니다.</strong> 회원가입 후 로그인하면 전후 비교 슬라이더를 볼 수 있습니다.</p><div class="hero-actions"><a href="/auth/login?next=${encodeURIComponent(c.req.path + (tx ? '?treatment=' + tx : ''))}" class="btn btn-primary btn-sm">로그인</a><a href="/auth/register?next=${encodeURIComponent(c.req.path)}" class="btn btn-outline btn-sm">회원가입</a></div></div>` : ''}
  ${rows.length ? html`<div class="case-grid">${rows.map(caseCard)}</div>${paginate(base, page, total, PER)}` : html`<section class="empty-content"><p class="edition-label">CARE, WITH YOUR CONSENT</p><h2>공개된 치료 사례를 준비하고 있습니다.</h2><p>환자분의 동의를 받은 사례만 게시합니다.<br>궁금한 치료의 과정과 주의사항은 진료 안내에서 먼저 확인하실 수 있습니다.</p><a href="/treatments" class="editorial-link">진료 안내 살펴보기 <span aria-hidden="true">↗</span></a></section>`}
</div></section>
${ctaStrip(clinic)}`
  return c.html(Layout(c, { title: tx ? `${getTreatment(tx)?.name || ''} 치료 전후` : '치료 전후 사진', description: '서울도담치과 치료 전후 사례. 생활치수치료·잇몸치료·임플란트·충치치료의 진단과 치료 과정을 사례별로 설명합니다. 치료 후 사진은 병원의 공개 정책에 따라 회원에게 제공합니다.', path: '/cases/gallery', noindex: !!tx || !!dr || (page > 1 && !rows.length), jsonld: rows.length ? [itemListLd(rows.map((r: any) => ({ name: r.title, path: `/cases/gallery/${r.slug}` })), c.get('siteUrl'), '/cases/gallery' + (page > 1 ? `?page=${page}` : ''), (page - 1) * PER)] : [], crumbs: [{ name: '홈', href: '/' }, { name: '치료 전후', href: '/cases/gallery' }] }, body))
})

content.get('/cases/gallery/:slug', async (c) => {
  const clinic = c.get('clinic') as any
  const siteUrl = c.get('siteUrl')
  const k = await c.env.DB.prepare('SELECT * FROM cases WHERE slug=? AND published=1').bind(c.req.param('slug')).first<any>()
  if (!k) return c.notFound()
  await trackView(c, 'case', k.id, 'cases')
  const user = c.get('user')
  const t = getTreatment(k.treatment_slug), d = getDoctor(k.doctor_slug) || doctors[0]
  const txName = t?.name || '치료'
  // 구조 필드만으로 만든 사례 요약(데이터에 있는 값만) — 텍스트는 공개·색인, 치료 후 사진만 회원 게이트
  const summary = [`${txName} 사례`, [k.age_group, k.gender].filter(Boolean).join(' ') ? `${[k.age_group, k.gender].filter(Boolean).join(' ')} 환자` : '', k.duration ? `치료 기간 ${k.duration}` : '', `담당 ${d.name} ${d.title}`].filter(Boolean).join(' · ') + '.'
  const headTitle = `${txName} 사례 — ${k.title}${k.duration && !String(k.title).includes(k.duration) ? `, ${k.duration}` : ''}`
  const [relCases, relCols] = await Promise.all([
    c.env.DB.prepare('SELECT slug,title,duration FROM cases WHERE published=1 AND treatment_slug=? AND id<>? ORDER BY created_at DESC LIMIT 3').bind(k.treatment_slug, k.id).all<any>().then((r: any) => r.results || []),
    c.env.DB.prepare('SELECT slug,title,published_at FROM columns WHERE published=1 AND treatment_slug=? ORDER BY published_at DESC LIMIT 3').bind(k.treatment_slug).all<any>().then((r: any) => r.results || []),
  ])
  const pair = (label: string, before?: string, after?: string) => {
    if (!before && !after) return ''
    if (!user) return html`<figure class="reveal"><figcaption class="h3">${label}</figcaption>${before ? html`<img src="/files/${before}" alt="${txName} 치료 전 — ${label}" width="960" height="640" class="case-single" loading="lazy">` : ''}<div class="locked-box"><p><strong>치료 후 사진은 회원 로그인 후 볼 수 있습니다.</strong> 사진 게시에는 환자 동의와 별도의 적법성 검토가 필요합니다.</p><div class="hero-actions"><a href="/auth/login?next=${encodeURIComponent(c.req.path)}" class="btn btn-primary btn-sm">로그인</a><a href="/auth/register?next=${encodeURIComponent(c.req.path)}" class="btn btn-outline btn-sm">회원가입</a></div></div></figure>`
    if (before && after) return html`<figure class="reveal"><figcaption class="h3">${label} <small class="hint">슬라이더를 좌우로 움직여 비교하세요</small></figcaption><div class="ba"><img src="/files/${before}" alt="${txName} 치료 전 — ${label}" width="960" height="640"><img src="/files/${after}" alt="${txName} 치료 후 — ${label}" width="960" height="640" class="after"><span class="ba-label l">BEFORE</span><span class="ba-label r">AFTER</span><span class="ba-handle" aria-hidden="true"></span><input type="range" min="0" max="100" value="50" aria-label="${label} 전후 비교"></div></figure>`
    return html`<figure class="reveal"><figcaption class="h3">${label} (${before ? '치료 전' : '치료 후'})</figcaption><img src="/files/${before || after}" alt="${txName} ${before ? '치료 전' : '치료 후'} — ${label}" width="960" height="640" class="case-single" loading="lazy"></figure>`
  }
  const body = html`${pageHero({ eyebrow: `치료 전후 · ${t?.name || k.treatment_slug}`, title: k.title, crumbs: [{ name: '홈', href: '/' }, { name: '치료 전후', href: '/cases/gallery' }, { name: k.title, href: `/cases/gallery/${k.slug}` }] })}
<div class="container tx-layout">
  <article class="tx-body case-detail-grid">
    <aside class="summary-box answer-summary" aria-label="사례 요약"><h2 class="h3">사례 요약</h2><p>${summary}</p></aside>
    ${pair('구내 사진', k.intra_before, k.intra_after)}
    ${pair('파노라마 방사선', k.pano_before, k.pano_after)}
    <section class="prose reveal"><h2>치료 설명</h2>${k.description ? raw(autoLink(String(k.description).split(/\n{2,}|\n/).map((p: string) => `<p>${p.replace(/</g, '&lt;')}</p>`).join(''), { max: 5 })) : ''}</section>
    <p class="reviewed">본 사례는 해당 환자의 치료 결과이며 개인의 구강 상태에 따라 결과는 다를 수 있습니다. 환자 동의 하에 개인정보를 제외하고 게시하였으며, 무단 복제를 금합니다. 전후 사진은 같은 촬영 조건을 기준으로 하며 개인차가 있습니다. 담당: ${d.name} ${d.title}.</p>
    ${relCols.length ? html`<section class="reveal"><h2 class="h3">${txName} 관련 칼럼</h2><ul class="notice-list">${relCols.map((m: any) => html`<li class="notice-row"><a href="/column/${m.slug}">${m.title}</a><span class="date">${fmtDate(m.published_at)}</span></li>`)}</ul></section>` : ''}
    ${relCases.length ? html`<section class="reveal"><h2 class="h3">다른 ${txName} 사례</h2><ul class="notice-list">${relCases.map((m: any) => html`<li class="notice-row"><a href="/cases/gallery/${m.slug}">${m.title}</a><span class="date">${m.duration || ''}</span></li>`)}</ul></section>` : ''}
  </article>
  <aside class="tx-side">
    <div class="side-card"><p class="side-title">사례 정보</p><table class="meta-table"><tbody>
      <tr><th>진료</th><td>${t ? html`<a href="/treatments/${t.slug}">${t.name}</a>` : k.treatment_slug}</td></tr>
      ${k.age_group ? html`<tr><th>연령</th><td>${k.age_group}</td></tr>` : ''}${k.gender ? html`<tr><th>성별</th><td>${k.gender}</td></tr>` : ''}${k.region ? html`<tr><th>거주 지역</th><td>${k.region}</td></tr>` : ''}${k.duration ? html`<tr><th>치료 기간</th><td>${k.duration}</td></tr>` : ''}
      <tr><th>담당</th><td><a href="/doctors/${d.slug}">${d.name} ${d.title}</a></td></tr>
    </tbody></table></div>
    ${t ? html`<div class="side-card"><p class="side-title">이 진료 알아보기</p><p>${t.short}</p><a href="/treatments/${t.slug}" class="link-arrow">${t.name} 안내</a></div>` : ''}
    <div class="side-card side-cta"><p class="side-title">상담 예약</p><p class="side-phone"><a href="tel:${clinic.phoneTel}">${clinic.phone}</a></p><a href="/reservation?treatment=${k.treatment_slug}" class="btn btn-primary btn-block">온라인 예약</a></div>
  </aside>
</div>
${ctaStrip(clinic)}`
  return c.html(Layout(c, { title: headTitle.length > 52 ? headTitle.slice(0, 51).trimEnd() + '…' : headTitle, description: metaDescription(k.description ? `${summary} ${stripTags(String(k.description))}` : '', `${summary} 서울도담치과 치료 전후 사례이며 결과는 개인에 따라 다를 수 있습니다.`), path: `/cases/gallery/${k.slug}`, imageAlt: k.title, type: 'article', reviewer: d, reviewedAt: k.updated_at || k.created_at, publishedAt: k.created_at, modifiedAt: k.updated_at, aboutPath: t ? `/treatments/${t.slug}` : undefined, speakable: ['.page-hero h1', '.answer-summary'], jsonld: [physicianLd(d, clinic, siteUrl)], crumbs: [{ name: '홈', href: '/' }, { name: '치료 전후', href: '/cases/gallery' }, { name: k.title, href: `/cases/gallery/${k.slug}` }] }, body))
})

// ── 원장 칼럼 ────────────────────────────────────────────
content.get('/column', async (c) => {
  const clinic = c.get('clinic') as any
  const tx = c.req.query('treatment') || ''
  const page = paginationPage(c.req.query('page'))
  const w = tx ? 'published=1 AND treatment_slug=?' : 'published=1'; const args = tx ? [tx] : []
  const total = (await c.env.DB.prepare(`SELECT COUNT(*) n FROM columns WHERE ${w}`).bind(...args).first<any>())?.n || 0
  const rows = (await c.env.DB.prepare(`SELECT id,slug,title,excerpt,thumbnail,author_slug,treatment_slug,published_at,views FROM columns WHERE ${w} ORDER BY published_at DESC LIMIT ? OFFSET ?`).bind(...args, PER, (page - 1) * PER).all<any>()).results || []
  const [first, ...rest] = page === 1 ? rows : [null, ...rows]
  // 작성 주체 — 대행사 투입 글·원장 미지정 글은 병원 발행 (lib/authorship.ts)
  const byline = (p: any) => { const dr = columnDoctor(p); return dr ? `${dr.name} 원장` : `${clinic.shortName} 발행` }
  const card = (p: any) => html`<a href="/column/${p.slug}" class="post-card reveal">${p.thumbnail ? html`<div class="post-thumb"><img src="/files/${p.thumbnail}" alt="${p.title}" width="640" height="400" loading="lazy" decoding="async"></div>` : ''}<div class="post-body"><p class="post-meta">${fmtDate(p.published_at)} · ${byline(p)}${p.treatment_slug ? ` · ${getTreatment(p.treatment_slug)?.name || ''}` : ''}</p><h3>${p.title}</h3><p>${p.excerpt || ''}</p></div></a>`
  const body = html`${pageHero({ eyebrow: '원장 칼럼', title: html`진료실에서<br>못 다한 이야기`, lead: '상담 시간에 다 설명하지 못한 것들을 글로 남깁니다. 광고가 아니라 설명입니다.', crumbs: [{ name: '홈', href: '/' }, { name: '원장 칼럼', href: '/column' }] })}
<section class="section"><div class="container">
  <h2 class="sr-only">진료별 게시물 목록</h2>
  <nav class="faq-filter reveal in" aria-label="진료별 보기"><a href="/column" class="${!tx ? 'active' : ''}">전체</a>${treatments.map((t) => html`<a href="/column?treatment=${t.slug}" class="${tx === t.slug ? 'active' : ''}">${t.name}</a>`)}</nav>
  ${first ? html`<a href="/column/${first.slug}" class="post-featured reveal">${first.thumbnail ? html`<div class="post-thumb"><img src="/files/${first.thumbnail}" alt="${first.title}" width="960" height="600" decoding="async"></div>` : ''}<div class="post-body"><p class="post-meta">${fmtDate(first.published_at)} · ${byline(first)}</p><h2 class="h2">${first.title}</h2><p class="lead">${first.excerpt || ''}</p><span class="link-arrow">읽기</span></div></a>` : ''}
  ${rest.length ? html`<div class="post-grid">${rest.map(card)}</div>` : ''}
  ${!rows.length ? html`<section class="empty-content"><p class="edition-label">DODAM JOURNAL</p><h2>차근차근, 진료 이야기를 채워갑니다.</h2><p>이 분류에 아직 게시된 칼럼이 없습니다.<br>먼저 진료 안내에서 치아 건강에 필요한 정보를 살펴보세요.</p><a href="/treatments" class="editorial-link">진료 이야기 읽기 <span aria-hidden="true">↗</span></a></section>` : ''}
  ${paginate(`/column${tx ? `?treatment=${encodeURIComponent(tx)}` : ''}`, page, total, PER)}
</div></section>`
  return c.html(Layout(c, { title: '원장 칼럼', description: '서울도담치과 한휘림 원장이 진료실에서 못 다한 이야기를 씁니다. 생활치수치료, 신경치료, 잇몸관리, 임플란트, 사랑니에 대한 솔직한 설명과 치료 전 알아둘 점을 정리했습니다.', path: '/column', noindex: !!tx || (page > 1 && !rows.length), jsonld: rows.length ? [itemListLd(rows.map((r: any) => ({ name: r.title, path: `/column/${r.slug}` })), c.get('siteUrl'), '/column' + (page > 1 ? `?page=${page}` : ''), (page - 1) * PER)] : [], crumbs: [{ name: '홈', href: '/' }, { name: '원장 칼럼', href: '/column' }] }, body))
})

// /rss.xml 은 같은 칼럼 피드의 별칭(다른 PF 사이트와 같은 주소). 대표 주소는 /column/rss.xml.
content.on('GET', ['/column/rss.xml', '/rss.xml'], async (c) => {
  const clinic = c.get('clinic') as any, siteUrl = c.get('siteUrl')
  const rows = (await c.env.DB.prepare('SELECT id,slug,title,excerpt,author_slug,published_at FROM columns WHERE published=1 ORDER BY published_at DESC LIMIT 30').all<any>()).results || []
  const x = (s: string) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const xml = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><title>${x(clinic.name)} 원장 칼럼</title><link>${siteUrl}/column</link><description>${x(clinic.mission)}</description><language>ko</language>${rows.map((r: any) => `<item><title>${x(r.title)}</title><link>${siteUrl}/column/${r.slug}</link><guid>${siteUrl}/column/${r.slug}</guid>${isoDate(r.published_at) ? `<pubDate>${new Date(isoDate(r.published_at)!).toUTCString()}</pubDate>` : ''}<description>${x(r.excerpt)}</description><dc:creator>${x(columnDoctor(r) ? `${columnDoctor(r)!.name} ${columnDoctor(r)!.title}` : clinic.name)}</dc:creator></item>`).join('')}</channel></rss>`
  return c.body(xml, 200, { 'content-type': 'application/rss+xml; charset=utf-8', 'cache-control': 'public, max-age=3600' })
})

content.get('/column/:slug', async (c) => {
  const clinic = c.get('clinic') as any, siteUrl = c.get('siteUrl')
  const p = await c.env.DB.prepare('SELECT * FROM columns WHERE slug=? AND published=1').bind(c.req.param('slug')).first<any>()
  if (!p) return c.notFound()
  await trackView(c, 'column', p.id, 'columns')
  // 작성 주체: 대행사 투입 글·원장 미지정 글은 병원 발행 — 원장 저자·감수 표시 없음 (lib/authorship.ts)
  const dr = columnDoctor(p), d = dr || doctors[0], t = p.treatment_slug ? getTreatment(p.treatment_slug) : undefined
  // 관련 칼럼: 같은 진료 최신 3편(부족하면 최신 글로 채움) + 같은 진료 치료 사례 3건
  const sameTx = t ? ((await c.env.DB.prepare('SELECT slug,title,published_at FROM columns WHERE published=1 AND id<>? AND treatment_slug=? ORDER BY published_at DESC LIMIT 3').bind(p.id, t.slug).all<any>()).results || []) : []
  const fill = sameTx.length < 3 ? ((await c.env.DB.prepare('SELECT slug,title,published_at FROM columns WHERE published=1 AND id<>? ORDER BY published_at DESC LIMIT 6').bind(p.id).all<any>()).results || []) : []
  const more = [...sameTx, ...fill.filter((m: any) => !sameTx.some((x: any) => x.slug === m.slug))].slice(0, 3)
  const relCases = t ? ((await c.env.DB.prepare('SELECT slug,title,duration FROM cases WHERE published=1 AND treatment_slug=? ORDER BY created_at DESC LIMIT 3').bind(t.slug).all<any>()).results || []) : []
  const tags = String(p.tags || '').split(',').map((s: string) => s.trim()).filter(Boolean)
  // 화면에 보이는 정제 본문 하나로 렌더와 FAQPage 추출을 같이 한다(내용 일치).
  // 본문 이미지 alt 가 비어 있으면 글 제목 기반 alt 보강(내용 변경 없음)
  let imgN = 0
  const articleBody = String(articleHtml(p.content_html)).replace(/<img\b[^>]*>/gi, (tag) => {
    imgN++
    return /\salt="[^"]+"/i.test(tag) ? tag : tag.replace(/\salt="[^"]*"/i, '').replace(/^<img\b/i, `<img alt="${String(p.title).replace(/[&"<>]/g, (ch) => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' } as any)[ch])} 이미지 ${imgN}"`)
  })
  // 대표 이미지: 썸네일이 없으면 본문 첫 사이트 내 이미지(/files/·/static/)를 og·Article.image로 승격(기본 로고 og 대체)
  const firstBodyImg = String(articleBody).match(/<img\b[^>]*\ssrc="(\/(?:files|static)\/[^"?#]+)"/i)?.[1]
  const leadImage = p.thumbnail ? `/files/${p.thumbnail}` : firstBodyImg
  const faqs = faqsFromArticleHtml(articleBody)
  const answer = answerSummaryFromHtml(articleBody)
  const description = metaDescription(p.meta_description || p.excerpt, answer || stripTags(p.content_html))
  const reviewedYmd = String(p.updated_at || p.published_at || '').slice(0, 10)
  const body = html`<article class="container container-narrow article">
  <header class="article-head">
    <nav class="crumbs" aria-label="현재 위치"><ol><li><a href="/">홈</a></li><li><a href="/column">원장 칼럼</a></li><li aria-current="page">${p.title}</li></ol></nav>
    ${t ? html`<a href="/treatments/${t.slug}" class="tag green">${t.name}</a>` : ''}
    <h1 class="h1">${p.title}</h1>
    ${p.excerpt ? html`<p class="lead">${p.excerpt}</p>` : ''}
    ${dr ? html`<div class="article-author"><img src="${d.photoAvatar}" alt="${d.photoAlt}" ${imageAttrs(d.photoAvatar, '48px', 48, 48)}><div><strong><a href="/doctors/${d.slug}">${d.name} ${d.title}</a></strong><br><small>${d.specialty} · <time datetime="${isoDate(p.published_at)}">${fmtDate(p.published_at)}</time>${p.updated_at && p.updated_at.slice(0, 10) !== p.published_at.slice(0, 10) ? ` (수정 ${fmtDate(p.updated_at)})` : ''}</small></div><button type="button" class="btn btn-outline btn-sm" data-share>공유</button></div>` : html`<div class="article-author"><div><strong>${clinic.shortName} 발행</strong><br><small><time datetime="${isoDate(p.published_at)}">${fmtDate(p.published_at)}</time>${p.updated_at && p.updated_at.slice(0, 10) !== p.published_at.slice(0, 10) ? ` (수정 ${fmtDate(p.updated_at)})` : ''}</small></div><button type="button" class="btn btn-outline btn-sm" data-share>공유</button></div>`}
  </header>
  ${p.thumbnail ? html`<figure class="article-hero-img"><img src="/files/${p.thumbnail}" alt="${p.title} 대표 이미지" width="1200" height="700" fetchpriority="high" decoding="async"></figure>` : ''}
  ${answer ? html`<aside class="summary-box answer-summary" aria-label="핵심 요약"><h2 class="h3">핵심 요약</h2><p>${answer}</p></aside>` : ''}
  <div class="article-body prose">${raw(autoLink(articleBody, { exclude: t ? [t.slug] : [], max: 10 }))}</div>
  ${htmlHasHubLink(articleBody) ? '' : columnHubLine(p.slug)}
  <footer class="article-foot">
    ${tags.length ? html`<ul class="pill-list">${tags.map((s: string) => html`<li>#${s}</li>`)}</ul>` : ''}
    ${t ? html`<div class="summary-box"><h2 class="h3">이 글과 관련된 진료</h2><p>${t.short}</p><a href="/treatments/${t.slug}" class="link-arrow">${t.name} 안내 보기</a></div>` : ''}
    <p class="reviewed">이 글은 일반적인 정보 제공을 위한 것으로 개인의 상태에 따라 다를 수 있습니다. 치료 효과를 보장하거나 다른 의료기관과 비교하는 내용은 포함하지 않습니다.</p>
    ${dr ? html`<div class="article-author author-box"><img src="${d.photoAvatar}" alt="${d.photoAlt}" ${imageAttrs(d.photoAvatar, '48px', 48, 48)} loading="lazy"><div><small>글쓴이</small><br><strong><a href="/doctors/${d.slug}">${d.name} ${d.title}</a></strong><br><small>${d.specialty}${d.career.find((x) => !/^現/.test(x)) ? ` · 前 ${d.career.find((x) => !/^現/.test(x))}` : ''}${reviewedYmd ? html` · 최종 검토일 <time datetime="${reviewedYmd}">${fmtDate(p.updated_at || p.published_at)}</time>` : ''}</small></div></div>` : html`<div class="article-author author-box"><div><small>작성·발행</small><br><strong>${clinic.shortName}</strong><br><small>${CLINIC_GENERAL_INFO_NOTE}${reviewedYmd ? html` · 최종 수정 <time datetime="${reviewedYmd}">${fmtDate(p.updated_at || p.published_at)}</time>` : ''}</small></div></div>`}
    ${relCases.length ? html`<h2 class="h3">${t!.name} 치료 사례</h2><ul class="notice-list">${relCases.map((k: any) => html`<li class="notice-row"><a href="/cases/gallery/${k.slug}">${k.title}</a><span class="date">${k.duration || ''}</span></li>`)}</ul>` : ''}
    ${more.length ? html`<h2 class="h3">${sameTx.length ? `${t!.name} 관련 칼럼` : '다른 글'}</h2><ul class="notice-list">${more.map((m: any) => html`<li class="notice-row"><a href="/column/${m.slug}">${m.title}</a><span class="date">${fmtDate(m.published_at)}</span></li>`)}</ul>` : ''}
  </footer>
</article>
${ctaStrip(clinic, { cta: 'article-end' })}`
  return c.html(Layout(c, { title: p.meta_title || p.title, description, path: `/column/${p.slug}`, image: leadImage, imageAlt: p.title, type: 'article', author: dr, reviewer: dr, reviewedAt: dr ? p.updated_at || p.published_at : undefined, publishedAt: p.published_at, modifiedAt: p.updated_at, aboutPath: t ? `/treatments/${t.slug}` : undefined, speakable: ['.article-head h1', ...(answer ? ['.answer-summary'] : [])], jsonld: withFaqLd([...(dr ? [physicianLd(dr, clinic, siteUrl)] : []), articleLd({ type: 'BlogPosting', title: p.title, description, path: `/column/${p.slug}`, image: leadImage, author: dr ? `${dr.name}` : undefined, authorPath: dr ? `/doctors/${dr.slug}` : undefined, publishedAt: p.published_at, modifiedAt: p.updated_at, aboutPath: t ? `/treatments/${t.slug}` : undefined, keywords: p.tags || undefined }, clinic, siteUrl)], faqs, absUrl(siteUrl, `/column/${p.slug}`)), crumbs: [{ name: '홈', href: '/' }, { name: '원장 칼럼', href: '/column' }, ...(t ? [{ name: t.name, href: `/column?treatment=${t.slug}` }] : []), { name: p.title, href: `/column/${p.slug}` }] }, body))
})

// ── 언론보도 ─────────────────────────────────────────────
// 기사 본문은 저작권상 게시하지 않는다. 요약과 원문 링크만 보여준다.
content.get('/press', async (c) => {
  const clinic = c.get('clinic') as any, siteUrl = c.get('siteUrl')
  const rows = (await c.env.DB.prepare(PRESS_SELECT).all<any>()).results || []
  const body = html`${pageHero({ eyebrow: '언론보도', title: html`언론이 전한<br>도담의 이야기`, lead: `${doctors[0].name} 원장의 인터뷰와 기고, 병원 관련 보도를 모았습니다. 기사 본문은 원문 링크에서 확인해 주세요.`, crumbs: [{ name: '홈', href: '/' }, { name: '언론보도', href: '/press' }] })}
<section class="section"><div class="container container-narrow">
  ${rows.length ? html`<ul class="press-list reveal in">${rows.map((p: any) => pressItem(p))}</ul><p class="press-note">기사 저작권은 각 매체에 있으며, 이 페이지에는 요약과 원문 링크만 게시합니다. 보도 내용은 일반적인 정보이며 개인의 진단·치료를 대신하지 않습니다.</p>` : html`<section class="empty-content"><p class="edition-label">IN THE PRESS</p><h2>아직 등록된 보도가 없습니다.</h2><p>원장 칼럼에서 진료실의 이야기를 먼저 읽어보세요.</p><a href="/column" class="editorial-link">원장 칼럼 읽기 <span aria-hidden="true">↗</span></a></section>`}
</div></section>
${ctaStrip(clinic)}`
  return c.html(Layout(c, { title: '언론보도', description: `서울도담치과 언론보도. ${doctors[0].name} 원장의 인터뷰·기고와 병원 관련 기사를 날짜·매체·요약과 원문 링크로 정리했습니다.`, path: '/press', jsonld: rows.length ? [pressListLd(rows, siteUrl)] : [], crumbs: [{ name: '홈', href: '/' }, { name: '언론보도', href: '/press' }] }, body))
})

// ── 공지사항 ─────────────────────────────────────────────
content.get('/notice', async (c) => {
  const page = paginationPage(c.req.query('page'))
  const total = (await c.env.DB.prepare('SELECT COUNT(*) n FROM notices WHERE published=1').first<any>())?.n || 0
  const rows = (await c.env.DB.prepare('SELECT id,title,pinned,image,created_at FROM notices WHERE published=1 ORDER BY pinned DESC, created_at DESC LIMIT ? OFFSET ?').bind(20, (page - 1) * 20).all<any>()).results || []
  const body = html`${pageHero({ eyebrow: '공지사항', title: '병원 소식', lead: '휴진 안내, 진료시간 변경 등 병원 소식을 알려드립니다.', crumbs: [{ name: '홈', href: '/' }, { name: '공지사항', href: '/notice' }] })}
<section class="section"><div class="container container-narrow">
  ${rows.length ? html`<ul class="notice-list reveal in">${rows.map((n: any) => html`<li class="notice-row ${n.pinned ? 'pinned' : ''}">${n.pinned ? html`<span class="tag">공지</span>` : ''}<a href="/notice/${n.id}">${n.title}</a><span class="date">${fmtDate(n.created_at)}</span></li>`)}</ul>${paginate('/notice', page, total, 20)}` : html`<section class="empty-content"><p class="edition-label">CLINIC NEWS</p><h2>현재 등록된 공지가 없습니다.</h2><p>진료시간과 내원 안내는 아래에서 확인해 주세요.<br>방문 전 궁금한 점은 전화로 문의하실 수 있습니다.</p><a href="/hours" class="editorial-link">진료시간 확인하기 <span aria-hidden="true">↗</span></a></section>`}
</div></section>`
  return c.html(Layout(c, { title: '공지사항', description: '수원시 팔달구 화서동 서울도담치과의원 공지사항. 휴진 안내, 진료시간 변경, 병원 소식을 전합니다. 내원하시기 전에 최근 공지를 확인해 주세요.', path: '/notice', noindex: page > 1 && !rows.length, crumbs: [{ name: '홈', href: '/' }, { name: '공지사항', href: '/notice' }] }, body))
})

content.get('/notice/:id', async (c) => {
  const n = await c.env.DB.prepare('SELECT * FROM notices WHERE id=? AND published=1').bind(Number(c.req.param('id')) || 0).first<any>()
  if (!n) return c.notFound()
  await trackView(c, 'notice', n.id, 'notices')
  const body = html`<article class="container container-narrow article">
  <header class="article-head"><nav class="crumbs" aria-label="현재 위치"><ol><li><a href="/">홈</a></li><li><a href="/notice">공지사항</a></li><li aria-current="page">${n.title}</li></ol></nav>${n.pinned ? html`<span class="tag">대표 공지</span>` : ''}<h1 class="h1">${n.title}</h1><p class="post-meta"><time datetime="${isoDate(n.created_at)}">${fmtDate(n.created_at)}</time></p></header>
  ${n.image ? html`<figure class="article-hero-img"><img src="/files/${n.image}" alt="" width="1200" height="700" decoding="async"></figure>` : ''}
  <div class="article-body prose">${articleHtml(n.content_html)}</div>
  <footer class="article-foot"><a href="/notice" class="link-arrow">목록으로</a></footer>
</article>`
  return c.html(Layout(c, { title: n.title, description: truncate(stripTags(n.content_html)), path: `/notice/${n.id}`, image: n.image ? `/files/${n.image}` : undefined, type: 'article', publishedAt: n.created_at, modifiedAt: n.updated_at, jsonld: [articleLd({ title: n.title, description: truncate(stripTags(n.content_html)), path: `/notice/${n.id}`, image: n.image ? `/files/${n.image}` : undefined, publishedAt: n.created_at, modifiedAt: n.updated_at }, c.get('clinic'), c.get('siteUrl'))], crumbs: [{ name: '홈', href: '/' }, { name: '공지사항', href: '/notice' }, { name: n.title, href: `/notice/${n.id}` }] }, body))
})

// ── 예약 ─────────────────────────────────────────────────
// Completion is a server-side aggregate in the same transaction as reservation insertion.
function reservationForm(c: any, o: { error?: string; v?: Record<string, any>; ok?: boolean }) {
  const clinic = c.get('clinic') as any, user = c.get('user')
  const v = o.v || {}
  const tx = v.treatment || c.req.query('treatment') || ''
  const body = html`${pageHero({ eyebrow: '진료 예약', title: html`첫 만남의 시작은,<br>편안한 대화부터.`, lead: '어떤 치료가 필요한지 아직 모르셔도 괜찮습니다. 불편한 점과 편한 시간을 남겨주시면 확인 후 연락드리겠습니다.', crumbs: [{ name: '홈', href: '/' }, { name: '진료 예약', href: '/reservation' }], actions: html`<div class="reservation-progress" aria-label="홈페이지 예약 신청 진행 순서"><span><b>01</b> 예약 신청</span><span><b>02</b> 병원 확인 연락</span><span><b>03</b> 일정 확정 · 내원</span></div>` })}
${!o.ok && getNaverBookingUrl(clinic) ? html`<section class="section-sm naver-reservation-section" aria-labelledby="naver-reservation-title"><div class="container"><div class="naver-reservation-card"><div><p class="edition-label"><span class="naver-mark" aria-hidden="true">N</span> NAVER BOOKING</p><h2 id="naver-reservation-title">네이버로 편하게 예약하세요.</h2><p>서울도담치과의 공식 네이버 예약 페이지로 연결됩니다.<br>예약 가능 일정과 확정 안내는 네이버 화면에서 확인해 주세요.</p></div><div class="naver-reservation-actions">${naverBookingLink(clinic, 'btn btn-primary btn-lg', '네이버 예약 바로가기')}<a href="#reservation-form" class="naver-reservation-alternative">홈페이지로 예약 신청하기 ↓</a><small>네이버 페이지가 새 창으로 열립니다.</small></div></div></div></section>` : ''}
<section class="section-sm"><div class="container grid-2 reservation-grid res-grid">
  <div>
    ${o.ok ? html`<div class="form-card reservation-success center" role="status"><span class="success-mark" aria-hidden="true">✓</span><p class="edition-label">THANK YOU FOR REACHING OUT</p><h2>예약 신청이 접수되었습니다.</h2><p class="lead" style="margin-top:18px">진료시간 내에 확인 연락을 드리겠습니다.<br>병원과 통화하신 후 예약이 최종 확정됩니다.</p><div class="hero-actions" style="justify-content:center"><a href="/" class="btn btn-primary">홈으로 돌아가기</a>${user ? html`<a href="/auth/mypage" class="btn btn-outline">내 예약 보기</a>` : ''}</div></div>` : html`
    ${alertBox(o.error)}
    <form method="post" action="/reservation" id="reservation-form" class="form form-card" data-once>
      <div class="reservation-intro"><h2>홈페이지 예약 신청</h2><p>네이버 예약 대신 병원의 확인 연락을 원하시면 아래 정보를 남겨주세요. * 표시는 필수 항목이며, 신청만으로 예약이 확정되지는 않습니다.</p></div>
      <div class="form-row">
        <div class="field"><label for="name">이름 <span class="req">*</span></label><input id="name" name="name" required maxlength="40" value="${v.name || user?.name || ''}" autocomplete="name"></div>
        <div class="field"><label for="phone">연락처 <span class="req">*</span></label><input id="phone" name="phone" type="tel" required inputmode="numeric" placeholder="010-0000-0000" value="${v.phone || ''}" autocomplete="tel"></div>
      </div>
      <div class="field"><label for="email">이메일 <small>(선택)</small></label><input id="email" name="email" type="email" value="${v.email || user?.email || ''}" autocomplete="email"></div>
      <div class="field"><label for="treatment">희망 진료</label><select id="treatment" name="treatment"><option value="">잘 모르겠어요 / 상담 먼저</option>${treatments.map((t) => html`<option value="${t.name}" ${tx === t.slug || tx === t.name ? 'selected' : ''}>${t.name}</option>`)}<option value="정기검진·스케일링" ${tx === '정기검진·스케일링' ? 'selected' : ''}>정기검진·스케일링</option></select></div>
      <div class="form-row">
        <div class="field"><label for="preferred_date">희망 날짜</label><input id="preferred_date" name="preferred_date" type="date" value="${v.preferred_date || ''}" min="${new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10)}" aria-describedby="preferred_date_hint"><small id="preferred_date_hint" class="hint">${dayHoursText(clinic, '수')}. ${SUBSTITUTE_WEDNESDAY_NOTE}${(() => { const lines = thisWeekSpecialLines(clinic); return lines.length ? ` (${lines.join(', ')})` : '' })()} 공휴일은 휴진입니다.</small></div>
        <div class="field"><label for="preferred_time">희망 시간</label><select id="preferred_time" name="preferred_time">${['상관없음', '오전 (09:00–12:00)', '오후 (14:00–18:00)', '화요일 야간 (18:00–20:30)', '토요일 오전'].map((s) => html`<option ${v.preferred_time === s ? 'selected' : ''}>${s}</option>`)}</select></div>
      </div>
      <div class="field"><label for="message">증상·문의 내용</label><textarea id="message" name="message" rows="4" maxlength="1000" placeholder="예: 오른쪽 아래 어금니가 찬물에 시립니다. 다른 치과에서 신경치료를 권했는데 상담받고 싶습니다.">${v.message || ''}</textarea></div>
      <label class="check"><input type="checkbox" name="agree" value="1" required> <span>예약 확인 연락을 위한 <a href="/privacy" target="_blank">개인정보 수집·이용</a>에 동의합니다 (보유 1년)</span></label>
      <button type="submit" class="btn btn-primary btn-lg btn-block" data-loading="접수 중…">예약 신청하기 <span aria-hidden="true">↗</span></button>
    </form>`}
  </div>
  <aside class="res-side" aria-label="예약 및 첫 방문 안내">
    <div class="info-card info-card-cta"><h3>빠른 문의는 전화로</h3><p class="info-phone"><a href="tel:${clinic.phoneTel}">${clinic.phone}</a></p><p>진료 시간 내 전화가 가장 빠릅니다. 통증이 심하시면 전화로 먼저 말씀해 주세요.</p><a href="${clinic.channels.kakao}" target="_blank" rel="noopener" class="btn btn-light btn-sm">카카오톡 채널 상담</a></div>
    <div class="info-card" style="margin-top:16px"><h3>진료시간</h3><table class="hours-table"><tbody>${clinic.hours.map((h: any) => html`<tr data-day="${h.day}"><th>${h.day}</th><td>${h.open ? `${h.open} – ${h.close}` : html`<span class="closed">휴진</span>`}</td><td class="note">${h.note || (h.lunch ? `점심 ${h.lunch}` : '')}</td></tr>`)}</tbody></table><p class="hint">${hoursNotices(clinic)}</p></div>
    <div class="info-card" style="margin-top:16px"><h3>첫 방문 준비</h3><ul class="info-list"><li>신분증 (건강보험 확인)</li><li>복용 중인 약 이름</li><li>다른 병원 방사선 사진 (있다면)</li></ul><a href="/first-visit" class="text-link">첫 방문 순서와 준비물 자세히 ↗</a></div>
  </aside>
</div></section>`
  return c.html(Layout(c, { title: '진료 예약', description: `서울도담치과 네이버 예약과 홈페이지 진료 예약 신청 안내. 홈페이지에 이름·연락처·희망 일시를 남기시면 확인 후 연락드립니다. 전화 ${clinic.phone}. 화요일 야간진료.`, path: '/reservation', crumbs: [{ name: '홈', href: '/' }, { name: '진료 예약', href: '/reservation' }] }, body))
}
content.get('/reservation', (c) => reservationForm(c, { ok: c.req.query('ok') === '1' }))
content.post('/reservation', async (c) => {
  const f = await formData(c)
  const name = String(f.name || '').trim(), phone = normPhone(String(f.phone || '')), email = String(f.email || '').trim().toLowerCase()
  if (!name || name.length > 40 || email.length > 254 || phone.replace(/\D/g, '').length < 9 || phone.replace(/\D/g, '').length > 11) return reservationForm(c, { error: '이름과 연락처를 확인해 주세요.', v: f })
  if (email && !isEmail(email)) return reservationForm(c, { error: '이메일 형식을 확인해 주세요.', v: f })
  if (!f.agree) return reservationForm(c, { error: '개인정보 수집·이용 동의가 필요합니다.', v: f })
  // 간단 스팸 방지: 동일 번호 10분 내 3회 이상
  const recent = await c.env.DB.prepare("SELECT COUNT(*) n FROM reservations WHERE phone=? AND created_at > datetime('now','-10 minutes')").bind(phone).first<any>()
  if ((recent?.n || 0) >= 3) return reservationForm(c, { error: '잠시 후 다시 시도해 주세요.', v: f })
  const user = c.get('user')
  const insert = c.env.DB.prepare('INSERT INTO reservations (name, phone, email, treatment, preferred_date, preferred_time, message, user_id) VALUES (?,?,?,?,?,?,?,?)').bind(name, phone, email || null, f.treatment || null, f.preferred_date || null, f.preferred_time || null, String(f.message || '').slice(0, 1000) || null, user?.id || null)
  const scope = conversionScope(c)
  await c.env.DB.batch([insert, ...(scope ? [conversionStatement(c.env.DB, scope, '/reservation', 'form_completed', 'form')] : [])])
  // Cleanup is independent of the saved reservation, and must not turn success into an error.
  c.executionCtx?.waitUntil?.(cleanupConversions(c.env.DB).catch(() => {}))
  // 관리자 기기 Web Push 알림 (실패해도 접수에는 영향 없음)
  c.executionCtx?.waitUntil?.(sendReservationPush(c.env, c.env.DB, { title: '새 예약 신청', body: `${name} · ${f.treatment || '상담'} · ${f.preferred_date || '날짜 미정'}`, url: '/admin/reservations', tag: 'reservation-' + Date.now() }))
  // 이메일 알림 (Resend)
  if (c.env.RESEND_API_KEY && c.env.NOTIFICATION_EMAIL) {
    const clinic = c.get('clinic') as any
    const esc = (s: any) => String(s ?? '').replace(/</g, '&lt;')
    const send = fetch('https://api.resend.com/emails', { method: 'POST', headers: { authorization: `Bearer ${c.env.RESEND_API_KEY}`, 'content-type': 'application/json' }, body: JSON.stringify({ from: `${clinic.shortName} 예약 <noreply@dodamdc.kr>`, to: [c.env.NOTIFICATION_EMAIL], subject: `[예약 신청] ${name} · ${f.treatment || '상담'} · ${f.preferred_date || '날짜 미정'}`, html: `<h2>새 예약 신청</h2><table border="1" cellpadding="6" style="border-collapse:collapse"><tr><th>이름</th><td>${esc(name)}</td></tr><tr><th>연락처</th><td>${esc(phone)}</td></tr><tr><th>이메일</th><td>${esc(email)}</td></tr><tr><th>희망 진료</th><td>${esc(f.treatment)}</td></tr><tr><th>희망 일시</th><td>${esc(f.preferred_date)} ${esc(f.preferred_time)}</td></tr><tr><th>내용</th><td>${esc(f.message).replace(/\n/g, '<br>')}</td></tr></table><p><a href="${c.get('siteUrl')}/admin/reservations">관리자에서 보기</a></p>` }) }).catch(() => {})
    c.executionCtx?.waitUntil?.(send)
  }
  return c.redirect('/reservation?ok=1')
})

export default content
