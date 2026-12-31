// 외국어판 페이지 — 홈·원장·진료 안내(핵심 3개 상세)·오시는 길과 진료시간·첫 방문 안내.
// 병원 이름·주소·전화·진료시간·채널 주소는 관리자 설정(clinic)에서 가져오고, 문장은 언어별 사전(en/ja/zh.ts)에서 가져온다.
import { sameDayBanner, sameDayServiceLd } from '../lib/same-day'
import { cerecEquipment } from '../data/same-day'
import { SAME_DAY_INTL } from './same-day'
import { html, raw } from 'hono/html'
import type { Context } from 'hono'
import type { Env } from '../lib/types'
import type { Clinic } from '../data/clinic'
import { getNaverBookingUrl } from '../data/clinic'
import { absUrl, dentistLd, OG_IMAGE, ogImageFor } from '../lib/seo'
import { imageAttrs, faqList } from '../lib/ui'
import { doctors } from '../data/doctors'
import { treatments, getTreatment } from '../data/treatments'
import { upcomingSpecialDays } from '../lib/clinic-status'
import { LANGS, intlHref, INTL_TREATMENTS, type IntlLang } from './locales'
import { IntlLayout, DICTS, ko, trSrc } from './layout'
import type { Dict, TxDetail } from './types'

const arrow = raw('<span aria-hidden="true">→</span>')
const ext = raw('<span aria-hidden="true">↗</span>')

// ── 구조화 데이터 ──────────────────────────────────────
/** 영문 주소 한 줄 → PostalAddress (끝 두 칸 = 시·도, 나머지 = 상세·도로명·구) */
function intlPostalAddress(clinic: Clinic) {
  const parts = String(clinic.addressEn || '').split(',').map((s) => s.trim()).filter(Boolean)
  const region = parts.length >= 3 ? parts.pop()! : 'Gyeonggi-do'
  const locality = parts.length >= 2 ? parts.pop()! : 'Suwon-si'
  return { '@type': 'PostalAddress', streetAddress: parts.join(', ') || clinic.addressEn, addressLocality: locality, addressRegion: region, ...(clinic.postalCode ? { postalCode: clinic.postalCode } : {}), addressCountry: 'KR' }
}
const CITY: Record<IntlLang, string> = { en: 'Suwon', ja: '水原市', zh: '水原市' }
/** 한국어 Dentist 노드와 같은 대상(@id 동일)을 이 언어 이름으로 — 이름·주소·지역만 바꾸고 나머지(전화·좌표·진료시간·sameAs)는 설정값 그대로 */
function intlDentistLd(clinic: Clinic, siteUrl: string, lang: IntlLang) {
  const d = DICTS[lang]
  const base = dentistLd(clinic, siteUrl) as Record<string, unknown>
  const name = d.name(clinic)
  const { slogan: _slogan, ...rest } = base
  const sd = SAME_DAY_INTL[lang]
  return { ...rest, availableService: [sameDayServiceLd(siteUrl, { name: sd.title, description: sd.text, howPerformed: sd.steps.join(' → '), url: intlHref(lang, '/treatments') + '#same-day' })], name, alternateName: [...new Set([clinic.name, clinic.nameEn].filter((n) => n && n !== name))], address: intlPostalAddress(clinic), areaServed: [{ '@type': 'City', name: CITY[lang] }] }
}
function webPageLd(siteUrl: string, lang: IntlLang, path: string, o: { title: string; description: string; type?: string; mainEntity?: string; about?: string; image?: string }) {
  return {
    '@context': 'https://schema.org', '@type': o.type || 'WebPage', '@id': absUrl(siteUrl, path + '#webpage'), url: absUrl(siteUrl, path), name: o.title,
    description: o.description, inLanguage: LANGS[lang].htmlLang, isPartOf: { '@id': siteUrl + '/#website' }, publisher: { '@id': siteUrl + '/#clinic' },
    ...(o.mainEntity ? { mainEntity: { '@id': o.mainEntity } } : {}), ...(o.about ? { about: { '@id': o.about } } : {}),
    ...(o.image ? { primaryImageOfPage: { '@type': 'ImageObject', url: absUrl(siteUrl, o.image) } } : {}),
    breadcrumb: { '@id': absUrl(siteUrl, path + '#breadcrumb') },
  }
}
function crumbLd(siteUrl: string, path: string, items: [string, string][]) {
  return { '@context': 'https://schema.org', '@type': 'BreadcrumbList', '@id': absUrl(siteUrl, path + '#breadcrumb'), itemListElement: items.map(([name, href], i) => ({ '@type': 'ListItem', position: i + 1, name, item: absUrl(siteUrl, href) })) }
}
const faqLdIntl = (faqs: { q: string; a: string }[], lang: IntlLang, url: string) => ({ '@context': 'https://schema.org', '@type': 'FAQPage', '@id': url + '#faq', inLanguage: LANGS[lang].htmlLang, mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) })

// ── 공통 조각 ──────────────────────────────────────────
const CRUMB_LABEL: Record<IntlLang, string> = { en: 'Breadcrumb', ja: '現在位置', zh: '当前位置' }
const crumbsNav = (d: Dict, items: [string, string][]) => html`<nav class="crumbs" aria-label="${CRUMB_LABEL[d.lang]}"><ol>${items.map(([name, href], i) => (i === items.length - 1 ? html`<li aria-current="page">${name}</li>` : html`<li><a href="${href}">${name}</a></li>`))}</ol></nav>`

function hero(o: { top?: unknown; crumbs?: unknown; eyebrow: string; title: unknown; lead?: unknown; actions?: unknown; image?: string; imageAlt?: string; imgW?: number; imgH?: number }) {
  return html`<section class="page-hero intl-hero ${o.image ? 'has-img' : ''}">
  <div class="container page-hero-grid">
    <div class="page-hero-text">
      ${o.top || ''}
      ${o.crumbs || ''}
      <p class="eyebrow">${o.eyebrow}</p>
      <h1 class="h1">${o.title}</h1>
      ${o.lead ? html`<p class="lead">${o.lead}</p>` : ''}
      ${o.actions ? html`<div class="hero-actions">${o.actions}</div>` : ''}
    </div>
    ${o.image ? html`<figure class="page-hero-img intl-hero-img${(o.imgH || 0) > (o.imgW || 0) ? ' intl-hero-portrait' : ''}"><img src="${o.image}" alt="${o.imageAlt || ''}" ${imageAttrs(o.image, '(max-width: 760px) calc(100vw - 44px), (max-width: 1000px) 50vw, 600px', o.imgW || 960, o.imgH || 640)} fetchpriority="high" decoding="async"></figure>` : ''}
  </div>
</section>`
}

// ── 당일 크라운·인레이 ──
const sameDayHref = (lang: IntlLang) => intlHref(lang, '/treatments') + '#same-day'
const intlSameDayNote = (lang: IntlLang) => { const s = SAME_DAY_INTL[lang]; return html`<section class="section-sm same-day-section"><div class="container"><aside class="same-day-note" aria-label="${s.title}"><h2>${s.title}</h2><p>${s.text}</p><p class="same-day-links"><a class="intl-link" href="${sameDayHref(lang)}">${s.more} ${arrow}</a></p></aside></div></section>` }
const intlSameDayDetail = (lang: IntlLang) => { const s = SAME_DAY_INTL[lang]; return html`<section class="section" id="same-day"><div class="container intl-narrow"><div class="same-day-detail">
  <h2 class="h2">${s.how}</h2><p class="lead">${s.text}</p>
  <h3>${s.inHouse}</h3><ol class="same-day-steps">${s.steps.map((x, i) => html`<li><span aria-hidden="true">${i + 1}</span><div><strong>${x}</strong></div></li>`)}</ol>
  <h3>${s.lab}</h3><p>${s.labText}</p>
  <h3>${s.why}</h3><ul class="same-day-reasons">${s.reasons.map((x) => html`<li><p>${x}</p></li>`)}</ul>
  <h3>${s.equipment}</h3><div class="same-day-photos">${s.devices.map(([name, text], i) => { const src = `/static/img/${cerecEquipment[i].img}.webp`; return html`<figure><img src="${src}" alt="${name}" ${imageAttrs(src, '(max-width: 760px) calc(100vw - 44px), 400px', 1200, 900)} loading="lazy" decoding="async"><figcaption><strong>${name}</strong>${text}<small>${s.credit}</small></figcaption></figure>` })}</div>
</div></div></section>` }

function noteFor(d: Dict, h: Clinic['hours'][number]) {
  if (h.note) return h.note in d.hours.notes ? d.hours.notes[h.note] : ko(h.note)
  if (h.lunch) return d.hours.lunch(h.lunch)
  return h.day === '수' && !h.open ? d.hours.wedClosedNote : ''
}
export function hoursBlock(d: Dict, clinic: Clinic) {
  const upcoming = upcomingSpecialDays(clinic, new Date(), 35).filter((x) => x.kind === 'open' || x.baseOpen).slice(0, 6)
  return html`<table class="hours-table intl-hours-table"><caption class="sr-only">${d.hours.title}</caption><thead><tr><th scope="col">${d.hours.day}</th><th scope="col">${d.hours.time}</th><th scope="col">${d.hours.note}</th></tr></thead><tbody>
  ${clinic.hours.map((h) => html`<tr data-day="${h.day}"><th scope="row">${d.hours.days[h.day] || h.day}</th><td>${h.open ? `${h.open} – ${h.close}` : html`<span class="closed">${d.hours.closed}</span>`}</td><td class="note">${noteFor(d, h)}</td></tr>`)}
  </tbody></table>
  <ul class="intl-hours-notes">${[clinic.hoursException, clinic.hoursNote].filter(Boolean).map((s) => html`<li>${trSrc(d.hours.sources, s)}</li>`)}</ul>
  ${upcoming.length ? html`<div class="intl-upcoming"><p><strong>${d.hours.upcoming}</strong></p><ul>${upcoming.map((x) => html`<li>${d.hours.date(x.ymd)}: ${x.kind === 'open' && x.row ? `${x.source === 'auto' ? d.hours.autoWed : d.hours.tempOpen}, ${x.row.open}–${x.row.close}` : d.hours.tempClosed}</li>`)}</ul></div>` : ''}`
}

function bookingList(d: Dict, clinic: Clinic) {
  const naver = getNaverBookingUrl(clinic)
  const b = d.home.book
  return html`<div class="intl-book-grid">
    <div class="intl-book-item"><h3>${b.phone}</h3><p class="intl-big"><a href="tel:${clinic.phoneTel}">${clinic.phone}</a></p><p class="hint">${d.ui.callAbroad}: <a href="tel:${clinic.phoneTel}">${clinic.phoneTel}</a></p><p>${b.phoneHint}</p></div>
    <div class="intl-book-item"><h3>${b.kakao}</h3><p><a class="btn btn-outline btn-sm" href="${clinic.channels.kakao}" target="_blank" rel="noopener">${d.ui.kakao} ${ext}</a></p><p>${b.kakaoHint}</p></div>
    ${naver ? html`<div class="intl-book-item"><h3>${b.naver}</h3><p><a class="btn btn-outline btn-sm" href="${naver}" target="_blank" rel="noopener noreferrer" data-booking-provider="naver">${d.ui.naverBooking} ${ext}</a></p><p>${b.naverHint}</p></div>` : ''}
    <div class="intl-book-item"><h3>${b.form}</h3><p><a class="btn btn-outline btn-sm" href="/reservation" hreflang="ko">${d.ui.onlineForm} ${ext}</a></p><p>${b.formHint}</p></div>
  </div>
  <p class="intl-note">${b.walkIn}</p>`
}

/** 이 언어로 보여 줄 주소: 영어는 관리자 영문 주소, 일·중은 한국어 도로명 주소의 번역(원문이 바뀌면 한국어 원문) */
const localAddress = (d: Dict, clinic: Clinic) => (d.lang === 'en' ? `${clinic.addressEn}, ${clinic.postalCode}` : trSrc(d.dirSources, clinic.address))

const txImage = (slug: string) => treatments.find((t) => t.slug === slug)?.heroImage
const coreCards = (d: Dict, lang: IntlLang) => html`<div class="intl-cards">${INTL_TREATMENTS.map((slug) => {
  const img = txImage(slug)
  return html`<a class="intl-card" href="${intlHref(lang, `/treatments/${slug}`)}">${img ? html`<span class="intl-card-img"><img src="${img}" alt="" ${imageAttrs(img, '(max-width: 760px) calc(100vw - 44px), 33vw', 960, 640)} loading="lazy" decoding="async"></span>` : ''}<span class="intl-card-body"><strong>${d.treatments.names[slug]}</strong><span>${d.treatments.shorts[slug]}</span><span class="intl-card-more">${d.ui.readMore} ${arrow}</span></span></a>`
})}</div>`

// ── 홈 ──────────────────────────────────────────────
export function intlHome(c: Context<Env>, lang: IntlLang) {
  const d = DICTS[lang], h = d.home
  const clinic = c.get('clinic') as Clinic
  const siteUrl = c.get('siteUrl')
  const dr = doctors[0]
  const tue = clinic.hours.find((x) => x.day === '화')
  const tueClose = tue?.open && tue.close && tue.close > '18:00' ? tue.close : ''
  const path = intlHref(lang, '/')
  const others = treatments.filter((t) => !(INTL_TREATMENTS as readonly string[]).includes(t.slug))
  const body = html`
${hero({
  top: sameDayBanner({ href: sameDayHref(lang), title: SAME_DAY_INTL[lang].title, text: SAME_DAY_INTL[lang].bannerText, alt: SAME_DAY_INTL[lang].imageAlt }),
  eyebrow: h.eyebrow, title: d.name(clinic),
  lead: html`${h.lead}<span class="intl-hero-sub">${h.sub}</span>`,
  actions: html`<a href="tel:${clinic.phoneTel}" class="btn btn-primary">${d.ui.call} ${clinic.phone}</a><a href="${intlHref(lang, '/directions')}" class="btn btn-outline">${d.ui.directions}</a>`,
  image: '/static/img/dr-han-hwirim-standing-v2.webp', imageAlt: h.photoAlt, imgW: 1200, imgH: 1500,
})}
<section class="intl-facts" aria-label="${d.name(clinic)}"><div class="container"><ul class="intl-trust">${h.trust.map((t) => html`<li>${t}</li>`)}</ul><dl class="intl-facts-grid">
  <div><dt>${h.facts.address}</dt><dd>${localAddress(d, clinic)}<br>${ko(clinic.address)}</dd></div>
  <div><dt>${h.facts.station}</dt><dd>${h.facts.stationValue}</dd></div>
  <div><dt>${h.facts.phone}</dt><dd><a href="tel:${clinic.phoneTel}">${clinic.phone}</a><br><small>${d.ui.callAbroad} ${clinic.phoneTel}</small></dd></div>
  ${tueClose ? html`<div><dt>${h.facts.late}</dt><dd>${h.facts.lateValue(tueClose)}</dd></div>` : ''}
</dl></div></section>

<section class="section" id="approach"><div class="container intl-narrow">
  <div class="section-head"><p class="eyebrow">${h.approach.eyebrow}</p><h2 class="h2">${h.approach.title}</h2></div>
  <p class="intl-lede">${h.approach.mission}</p><p>${h.approach.order}</p>
  <ol class="intl-principles">${h.approach.principles.map((p, i) => html`<li><span>0${i + 1}</span><h3>${p.title}</h3><p>${p.text}</p></li>`)}</ol>
</div></section>

<section class="section section-bg" id="doctor"><div class="container intl-split">
  <figure class="intl-split-img"><img src="${dr.photo}" alt="${d.doctor.photoAlt}" ${imageAttrs(dr.photo, '(max-width: 760px) calc(100vw - 44px), 40vw', 1200, 1500)} loading="lazy" decoding="async"></figure>
  <div>
    <p class="eyebrow">${h.doctor.eyebrow}</p>
    <h2 class="h2">${h.doctor.title}</h2>
    <p class="intl-quote">${h.doctor.quote}</p>
    <p>${h.doctor.text}</p>
    <p class="intl-signoff"><strong>${d.drName}</strong></p>
    <ul class="intl-creds">${h.doctor.creds.map((x) => html`<li>${x}</li>`)}</ul>
    <a class="btn btn-outline" href="${intlHref(lang, `/doctors/${dr.slug}`)}">${h.doctor.link} ${arrow}</a>
  </div>
</div></section>

<section class="section" id="treatments"><div class="container">
  <div class="section-head"><p class="eyebrow">${h.care.eyebrow}</p><h2 class="h2">${h.care.title}</h2><p>${h.care.text}</p></div>
  ${coreCards(d, lang)}
  <div class="intl-others"><h3>${h.care.others}</h3><ul>${others.map((t) => html`<li>${d.treatments.names[t.slug] || t.nameEn}</li>`)}</ul>
  <p class="hint">${h.care.notOffered}</p>
  <a class="intl-link" href="${intlHref(lang, '/treatments')}">${d.ui.seeAll} ${arrow}</a></div>
</div></section>

${intlSameDayNote(lang)}
<section class="section section-bg" id="basics"><div class="container">
  <div class="section-head"><p class="eyebrow">${h.basics.eyebrow}</p><h2 class="h2">${h.basics.title}</h2></div>
  <ol class="intl-principles intl-basics">${h.basics.items.map((p, i) => html`<li><span>0${i + 1}</span><h3>${p.title}</h3><p>${p.text}</p></li>`)}</ol>
</div></section>

<section class="section" id="visit"><div class="container intl-two">
  <div id="hours"><h2 class="h3">${h.hoursTitle}</h2>${hoursBlock(d, clinic)}</div>
  <div id="location"><p class="eyebrow">${h.location.eyebrow}</p><h2 class="h3">${h.location.title}</h2>
    <p class="intl-address">${localAddress(d, clinic)}</p>
    ${lang === 'en' ? '' : html`<p class="intl-address-en">${clinic.addressEn}, ${clinic.postalCode}</p>`}
    <p class="intl-address-ko">${ko(clinic.address)}</p>
    <p>${trSrc(d.dirSources, clinic.directions.subway)}</p>
    <a class="intl-link" href="${intlHref(lang, '/directions')}">${h.location.link} ${arrow}</a>
  </div>
</div></section>

<section class="section section-bg" id="book"><div class="container">
  <div class="section-head"><p class="eyebrow">${h.book.eyebrow}</p><h2 class="h2">${h.book.title}</h2></div>
  ${bookingList(d, clinic)}
</div></section>

<section class="section-sm"><div class="container"><div class="cta-strip intl-abroad">
  <div><h2 class="h3">${h.abroad.title}</h2><p>${h.abroad.text}</p></div>
  <div class="cta-strip-actions"><a href="${intlHref(lang, '/first-visit')}" class="btn btn-primary">${h.abroad.link} ${arrow}</a></div>
</div></div></section>`
  const title = h.metaTitle, description = h.description({ tueClose, clinic })
  return c.html(IntlLayout(c, lang, {
    koPath: '/', title, description, image: OG_IMAGE, imageAlt: d.name(clinic), bodyClass: 'intl-home',
    jsonld: [webPageLd(siteUrl, lang, path, { title, description, about: siteUrl + '/#clinic' }), intlDentistLd(clinic, siteUrl, lang), crumbLd(siteUrl, path, [[d.ui.home, path]])],
  }, body))
}

// ── 원장 ──────────────────────────────────────────────
export function intlDoctor(c: Context<Env>, lang: IntlLang) {
  const d = DICTS[lang], p = d.doctor
  const clinic = c.get('clinic') as Clinic
  const siteUrl = c.get('siteUrl')
  const dr = doctors[0]
  const path = intlHref(lang, `/doctors/${dr.slug}`)
  const crumbs: [string, string][] = [[d.ui.home, intlHref(lang, '/')], [d.drName, path]]
  const body = html`
${hero({
  crumbs: crumbsNav(d, crumbs), eyebrow: p.eyebrow, title: d.drName, lead: html`<span class="intl-quote">${p.quote}</span>`,
  actions: html`<a href="tel:${clinic.phoneTel}" class="btn btn-primary">${d.ui.call} ${clinic.phone}</a><a href="#philosophy" class="btn btn-outline">${p.philosophyEyebrow}</a>`,
  image: '/static/img/dr-han-hwirim-standing-v2.webp', imageAlt: p.photoAlt, imgW: 1200, imgH: 1500,
})}
<section class="section" id="philosophy"><div class="container">
  <div class="section-head"><p class="eyebrow">${p.philosophyEyebrow}</p><h2 class="h2">${p.philosophyTitle}</h2></div>
  <ol class="philosophy-list intl-philosophy">${p.philosophy.map((x, i) => html`<li class="philosophy-item"><span class="num">0${i + 1}</span><p>${x}</p></li>`)}</ol>
</div></section>
<section class="section section-bg" id="story"><div class="container intl-split">
  <figure class="intl-split-img"><img src="${dr.photo}" alt="${p.photoAlt}" ${imageAttrs(dr.photo, '(max-width: 760px) calc(100vw - 44px), 40vw', 1200, 1500)} loading="lazy" decoding="async"></figure>
  <div class="story"><p class="eyebrow">${p.storyEyebrow}</p>${p.story.map((s) => html`<div class="story-item"><h3>${s.h}</h3><p>${s.p}</p></div>`)}</div>
</div></section>
<section class="section" id="credentials"><div class="container">
  <div class="section-head"><p class="eyebrow">${p.credEyebrow}</p><h2 class="h2">${p.credTitle}</h2></div>
  <div class="cred-grid">
    <div class="cred-block"><h3>${p.labels.education}</h3><ul>${p.education.map((x) => html`<li>${x}</li>`)}</ul></div>
    <div class="cred-block"><h3>${p.labels.license}</h3><ul>${p.license.map((x) => html`<li>${x}</li>`)}</ul></div>
    <div class="cred-block"><h3>${p.labels.career}</h3><ul>${p.career.map((x) => html`<li>${x}</li>`)}</ul></div>
    <div class="cred-block"><h3>${p.labels.training}</h3><ul>${p.training.map((x) => html`<li>${x}</li>`)}</ul></div>
    <div class="cred-block"><h3>${p.labels.societies}</h3><ul>${p.societies.map((x) => html`<li>${x}</li>`)}</ul></div>
  </div>
</div></section>
<section class="section section-bg"><div class="container">
  <div class="section-head"><h2 class="h2">${p.treatmentsLink}</h2></div>
  ${coreCards(d, lang)}
</div></section>
${intlSameDayNote(lang)}`
  const title = p.metaTitle
  const person = {
    '@context': 'https://schema.org', '@type': 'Person', '@id': absUrl(siteUrl, `/doctors/${dr.slug}#person`),
    name: d.drPlain, alternateName: [...new Set([dr.name, dr.nameEn])].filter((n) => n !== d.drPlain),
    jobTitle: p.eyebrow, image: absUrl(siteUrl, dr.photo), url: absUrl(siteUrl, `/doctors/${dr.slug}`),
    worksFor: { '@id': absUrl(siteUrl, '/#clinic') }, description: p.quote,
    hasCredential: p.license.map((name) => ({ '@type': 'EducationalOccupationalCredential', name })),
    alumniOf: p.education.map((name) => ({ '@type': 'EducationalOrganization', name })),
    memberOf: p.societies.map((name) => ({ '@type': 'Organization', name })),
    ...((clinic.doctorSameAs?.[dr.slug] ?? dr.sameAs).length ? { sameAs: clinic.doctorSameAs?.[dr.slug] ?? dr.sameAs } : {}),
  }
  return c.html(IntlLayout(c, lang, {
    koPath: `/doctors/${dr.slug}`, title, description: p.description, image: dr.photo, imageAlt: p.photoAlt, type: 'profile',
    jsonld: [webPageLd(siteUrl, lang, path, { title, description: p.description, type: 'ProfilePage', mainEntity: absUrl(siteUrl, `/doctors/${dr.slug}#person`), image: dr.photo }), person, intlDentistLd(clinic, siteUrl, lang), crumbLd(siteUrl, path, crumbs)],
  }, body))
}

// ── 진료 안내(목록) ──────────────────────────────────────
export function intlTreatments(c: Context<Env>, lang: IntlLang) {
  const d = DICTS[lang], t = d.treatments
  const clinic = c.get('clinic') as Clinic
  const siteUrl = c.get('siteUrl')
  const path = intlHref(lang, '/treatments')
  const crumbs: [string, string][] = [[d.ui.home, intlHref(lang, '/')], [d.ui.nav.treatments, path]]
  const others = treatments.filter((x) => !(INTL_TREATMENTS as readonly string[]).includes(x.slug))
  const body = html`
${hero({ crumbs: crumbsNav(d, crumbs), eyebrow: t.eyebrow, title: t.title, lead: t.lead })}
<section class="section"><div class="container">
  <div class="section-head"><h2 class="h2">${t.coreTitle}</h2></div>
  ${coreCards(d, lang)}
</div></section>
${intlSameDayDetail(lang)}
<section class="section section-bg"><div class="container">
  <div class="section-head"><h2 class="h2">${t.otherTitle}</h2><p>${t.otherLead}</p></div>
  <ul class="intl-tx-list">${others.map((x) => html`<li><div><h3>${t.names[x.slug] || x.nameEn}</h3><p>${t.shorts[x.slug] || ''}</p></div><a href="/treatments/${x.slug}" hreflang="ko" class="intl-ko-link">${d.ui.koreanPage} ${ext}</a></li>`)}</ul>
</div></section>
<section class="section"><div class="container intl-two">
  <div class="summary-box"><h2 class="h3">${t.notOfferedTitle}</h2><p>${t.notOffered}</p></div>
  <div class="summary-box"><h2 class="h3">${t.feesTitle}</h2><p>${t.fees}</p><p><a class="intl-link" href="/pricing" hreflang="ko">${t.feesLink} ${ext}</a></p></div>
</div></section>`
  const list = { '@context': 'https://schema.org', '@type': 'ItemList', '@id': absUrl(siteUrl, path + '#itemlist'), itemListElement: treatments.map((x, i) => ({ '@type': 'ListItem', position: i + 1, name: t.names[x.slug] || x.nameEn, url: absUrl(siteUrl, (INTL_TREATMENTS as readonly string[]).includes(x.slug) ? intlHref(lang, `/treatments/${x.slug}`) : `/treatments/${x.slug}`) })) }
  return c.html(IntlLayout(c, lang, {
    koPath: '/treatments', title: t.metaTitle, description: t.description + SAME_DAY_INTL[lang].meta,
    jsonld: [webPageLd(siteUrl, lang, path, { title: t.metaTitle, description: t.description + SAME_DAY_INTL[lang].meta, type: 'CollectionPage' }), list, intlDentistLd(clinic, siteUrl, lang), crumbLd(siteUrl, path, crumbs)],
  }, body))
}

// ── 진료 상세(핵심 3개) ──────────────────────────────────
export function intlTreatment(c: Context<Env>, lang: IntlLang, slug: string) {
  const d = DICTS[lang], L = d.treatments.labels
  const tx: TxDetail | undefined = d.treatments.details[slug]
  const t = getTreatment(slug)
  if (!tx || !t) return null
  const clinic = c.get('clinic') as Clinic
  const siteUrl = c.get('siteUrl')
  const path = intlHref(lang, `/treatments/${slug}`)
  const crumbs: [string, string][] = [[d.ui.home, intlHref(lang, '/')], [d.ui.nav.treatments, intlHref(lang, '/treatments')], [tx.name, path]]
  const related = INTL_TREATMENTS.filter((s) => s !== slug)
  const body = html`
${hero({
  crumbs: crumbsNav(d, crumbs), eyebrow: tx.eyebrow, title: tx.title, lead: tx.lead,
  actions: html`<a href="tel:${clinic.phoneTel}" class="btn btn-primary">${d.ui.call} ${clinic.phone}</a><a href="#faq" class="btn btn-outline">${L.faq}</a>`,
  image: t.heroImage, imageAlt: tx.imageAlt,
})}
<div class="container intl-article">
  <section class="summary-box" id="summary" aria-labelledby="summary-h">
    <h2 id="summary-h">${L.summary}</h2>
    <p class="treatment-answer">${tx.answer}</p>
    <ul>${tx.summary.map((s) => html`<li>${s}</li>`)}</ul>
  </section>
  <div class="prose">
    ${tx.sections.map((s, i) => html`<section id="section-${i + 1}"><h2>${s.h}</h2><p class="lead">${s.lead}</p>${(s.p || []).map((x) => html`<p>${x}</p>`)}${s.list ? html`<ul>${s.list.map((x) => html`<li>${x}</li>`)}</ul>` : ''}</section>`)}
  </div>
  ${slug === 'vpt-crown' ? intlSameDayNote(lang) : ''}
  <section id="steps"><h2 class="h3">${L.steps}</h2><ol class="steps">${tx.steps.map((s, i) => html`<li class="step"><span class="step-num">${i + 1}</span><div><h3>${s.title}</h3><p>${s.desc}</p></div></li>`)}</ol></section>
  ${tx.compare ? html`<section id="compare"><h2 class="h3">${tx.compare.caption}</h2><p class="hint">${L.compareHint}</p>
    <div class="table-wrap" role="region" aria-label="${tx.compare.caption}" tabindex="0"><table class="compare-table"><caption class="sr-only">${tx.compare.caption}</caption><thead><tr>${tx.compare.head.map((h) => html`<th scope="col">${h}</th>`)}</tr></thead><tbody>${tx.compare.rows.map((r) => html`<tr>${r.map((cell, j) => (j === 0 ? html`<th scope="row">${cell}</th>` : html`<td>${cell}</td>`))}</tr>`)}</tbody></table></div>
    <p class="hint">${tx.compare.note}</p></section>` : ''}
  <section id="cautions" class="side-effects"><h2 class="h3">${L.cautions}</h2><ul>${tx.cautions.map((s) => html`<li>${s}</li>`)}</ul><p class="hint">${L.cautionsNote}</p></section>
  <section id="faq"><h2 class="h3">${L.faq}</h2>${faqList(tx.faqs)}</section>
  <p class="intl-korean-more"><a href="/treatments/${slug}" hreflang="ko">${L.detailsKorean} ${ext}</a></p>
  <nav class="intl-related" aria-label="${L.related}"><h2 class="h3">${L.related}</h2><div class="intl-related-links">${related.map((s) => html`<a href="${intlHref(lang, `/treatments/${s}`)}">${d.treatments.names[s]} ${arrow}</a>`)}<a href="${intlHref(lang, '/doctors/han-hwirim')}">${d.drName} ${arrow}</a></div></nav>
</div>
<section class="section-sm"><div class="container"><div class="cta-strip">
  <div><h2 class="h3">${L.book}</h2><p>${d.ui.call} ${clinic.phone} · ${d.ui.callAbroad} ${clinic.phoneTel}</p></div>
  <div class="cta-strip-actions"><a href="tel:${clinic.phoneTel}" class="btn btn-primary">${d.ui.call}</a><a href="${clinic.channels.kakao}" class="btn btn-outline" target="_blank" rel="noopener">${d.ui.kakao}</a><a href="${intlHref(lang, '/first-visit')}" class="btn btn-outline">${d.ui.nav.firstVisit}</a></div>
</div></div></section>`
  const url = absUrl(siteUrl, path)
  const procedure = {
    '@context': 'https://schema.org', '@type': 'MedicalProcedure', '@id': absUrl(siteUrl, `/treatments/${slug}#procedure`),
    name: tx.name, alternateName: [t.name, t.nameEn].filter((n) => n !== tx.name), url: absUrl(siteUrl, `/treatments/${slug}`), description: tx.answer,
    howPerformed: tx.steps.map((s) => s.title).join(' → '), relevantSpecialty: 'https://schema.org/Dentistry', subjectOf: { '@id': url + '#webpage' },
  }
  return c.html(IntlLayout(c, lang, {
    koPath: `/treatments/${slug}`, title: tx.metaTitle, description: tx.description, image: ogImageFor(t.heroImage), imageAlt: tx.imageAlt, type: 'article',
    jsonld: [webPageLd(siteUrl, lang, path, { title: tx.metaTitle, description: tx.description, type: 'MedicalWebPage', about: absUrl(siteUrl, `/treatments/${slug}#procedure`), image: t.heroImage }), procedure, faqLdIntl(tx.faqs, lang, url), intlDentistLd(clinic, siteUrl, lang), crumbLd(siteUrl, path, crumbs)],
  }, body))
}

// ── 오시는 길·진료시간 ──────────────────────────────────
export function intlDirections(c: Context<Env>, lang: IntlLang) {
  const d = DICTS[lang], p = d.directions
  const clinic = c.get('clinic') as Clinic
  const siteUrl = c.get('siteUrl')
  const path = intlHref(lang, '/directions')
  const crumbs: [string, string][] = [[d.ui.home, intlHref(lang, '/')], [d.ui.nav.directions, path]]
  const q = encodeURIComponent(clinic.name + ' ' + clinic.address)
  const body = html`
${hero({ crumbs: crumbsNav(d, crumbs), eyebrow: p.eyebrow, title: p.title, lead: p.lead })}
<section class="section"><div class="container">
  <div class="intl-two">
    <div class="info-card"><h2 class="h3">${p.addressTitle}</h2><p class="intl-address">${localAddress(d, clinic)}</p>${lang === 'en' ? '' : html`<p class="intl-address-en">${clinic.addressEn}, ${clinic.postalCode}</p>`}<p class="intl-address-en">Republic of Korea</p><p class="hint">${trSrc(d.dirSources, clinic.directions.landmark)}</p></div>
    <div class="info-card intl-taxi"><h2 class="h3">${p.taxiTitle}</h2><p class="hint">${p.taxiHint}</p>
      <p class="intl-taxi-address" lang="ko">${clinic.address}<br>${clinic.name}</p>
      <dl class="address-lines">${clinic.addressJibun ? html`<div><dt>${p.jibun}</dt><dd lang="ko">${clinic.addressJibun}</dd></div>` : ''}<div><dt>${p.postal}</dt><dd>${clinic.postalCode}</dd></div></dl>
    </div>
  </div>
  <h2 class="sr-only">${p.mapTitle}</h2>
  <div class="map-wrap intl-map"><iframe title="${p.mapTitle} — ${d.name(clinic)}" src="https://www.google.com/maps?q=${clinic.geo.lat},${clinic.geo.lng}&z=17&output=embed" loading="lazy" referrerpolicy="no-referrer-when-downgrade" allowfullscreen></iframe></div>
  <div class="hero-actions intl-map-links">
    <a href="${clinic.channels.naverPlace}" target="_blank" rel="noopener" class="btn btn-primary">${p.naverMap} ${ext}</a>
    <a href="https://map.kakao.com/link/search/${q}" target="_blank" rel="noopener" class="btn btn-outline">${p.kakaoMap} ${ext}</a>
    <a href="https://www.google.com/maps/dir/?api=1&destination=${clinic.geo.lat},${clinic.geo.lng}" target="_blank" rel="noopener" class="btn btn-outline">${p.googleMap} ${ext}</a>
  </div>
  <div class="info-grid intl-info-grid">
    <div class="info-card"><h2 class="h3">${p.subwayTitle}</h2><p>${trSrc(d.dirSources, clinic.directions.subway)}</p><p class="hint">${p.subwayHint}</p></div>
    <div class="info-card"><h2 class="h3">${p.busTitle}</h2><p>${trSrc(d.dirSources, clinic.directions.bus)}</p></div>
    <div class="info-card"><h2 class="h3">${p.parkingTitle}</h2><p>${trSrc(d.dirSources, clinic.directions.parking)}</p></div>
    <div class="info-card info-card-cta"><h2 class="h3">${p.phoneTitle}</h2><p class="info-phone"><a href="tel:${clinic.phoneTel}">${clinic.phone}</a></p><p class="hint">${d.ui.callAbroad}: ${clinic.phoneTel}</p><p>${p.phoneHint}</p></div>
  </div>
</div></section>
<section class="section section-bg" id="hours"><div class="container intl-narrow"><h2 class="h2">${d.hours.title}</h2><div class="info-card">${hoursBlock(d, clinic)}</div></div></section>`
  const description = p.description(clinic)
  return c.html(IntlLayout(c, lang, {
    koPath: '/directions', title: p.metaTitle, description,
    jsonld: [webPageLd(siteUrl, lang, path, { title: p.metaTitle, description, about: siteUrl + '/#clinic' }), intlDentistLd(clinic, siteUrl, lang), crumbLd(siteUrl, path, crumbs)],
  }, body))
}

// ── 첫 방문 안내(해외에서 오시는 분) ──────────────────────
export function intlFirstVisit(c: Context<Env>, lang: IntlLang) {
  const d = DICTS[lang], p = d.firstVisit
  const visitFaqs = [...p.faqs, SAME_DAY_INTL[lang].faq]
  const clinic = c.get('clinic') as Clinic
  const siteUrl = c.get('siteUrl')
  const path = intlHref(lang, '/first-visit')
  const crumbs: [string, string][] = [[d.ui.home, intlHref(lang, '/')], [d.ui.nav.firstVisit, path]]
  const naver = getNaverBookingUrl(clinic)
  const links = [html`<a href="tel:${clinic.phoneTel}">${clinic.phone}</a> · ${d.ui.callAbroad} ${clinic.phoneTel}`, html`<a href="${clinic.channels.kakao}" target="_blank" rel="noopener">${d.ui.kakao} ${ext}</a>`, naver ? html`<a href="${naver}" target="_blank" rel="noopener noreferrer" data-booking-provider="naver">${d.ui.naverBooking} ${ext}</a>` : '', html`<a href="/reservation" hreflang="ko">${d.ui.onlineForm} ${ext}</a>`]
  const body = html`
${hero({ crumbs: crumbsNav(d, crumbs), eyebrow: p.eyebrow, title: p.title, lead: p.lead, actions: html`<a href="#book" class="btn btn-primary">${p.bookTitle}</a><a href="#bring" class="btn btn-outline">${p.bringTitle}</a>` })}
<section class="section" id="book"><div class="container intl-narrow">
  <h2 class="h2">${p.bookTitle}</h2><p>${p.bookLead}</p>
  <ul class="intl-book-list">${p.bookItems.map((b, i) => links[i] ? html`<li><h3>${b.title}</h3><p class="intl-book-link">${links[i]}</p><p>${b.text}</p></li>` : '')}</ul>
  <p class="intl-note">${p.bookNote}</p>
</div></section>
<section class="section section-bg" id="bring"><div class="container intl-narrow">
  <h2 class="h2">${p.bringTitle}</h2>
  <ul class="intl-bring">${p.bring.map((b) => html`<li><strong>${b.title}</strong><p>${b.text}</p></li>`)}</ul>
</div></section>
<section class="section" id="steps"><div class="container intl-narrow">
  <h2 class="h2">${p.stepsTitle}</h2>
  <ol class="steps">${p.steps.map((s, i) => html`<li class="step"><span class="step-num">${i + 1}</span><div><h3>${s.title}</h3><p>${s.text}</p></div></li>`)}</ol>
  <aside class="consultation-guide intl-anxiety" id="anxiety"><h2 class="h3">${p.anxietyTitle}</h2><p>${p.anxiety}</p><p><strong>${p.noSedation}</strong></p></aside>
</div></section>
${intlSameDayNote(lang)}
<section class="section section-bg"><div class="container intl-grid-2">
  <div class="summary-box"><h2 class="h3">${p.feesTitle}</h2><p>${p.fees}</p><p><a class="intl-link" href="/pricing" hreflang="ko">${d.treatments.feesLink} ${ext}</a></p></div>
  <div class="summary-box"><h2 class="h3">${p.notOfferedTitle}</h2><p>${p.notOffered}</p></div>
  <div class="summary-box"><h2 class="h3">${p.healthTitle}</h2><p>${p.health}</p></div>
  <div class="summary-box"><h2 class="h3">${p.afterTitle}</h2><p>${p.after(clinic.phone)}</p></div>
</div></section>
<section class="section" id="faq"><div class="container intl-narrow"><h2 class="h2">${p.faqTitle}</h2>${faqList(visitFaqs)}</div></section>`
  const url = absUrl(siteUrl, path)
  return c.html(IntlLayout(c, lang, {
    koPath: '/first-visit', title: p.metaTitle, description: p.description,
    jsonld: [webPageLd(siteUrl, lang, path, { title: p.metaTitle, description: p.description }), faqLdIntl(visitFaqs, lang, url), intlDentistLd(clinic, siteUrl, lang), crumbLd(siteUrl, path, crumbs)],
  }, body))
}
