// 외국어판 공통 셸 — 한국어 Layout(lib/layout.tsx)과 같은 머리글·바닥글 모양(같은 CSS 클래스)을 쓰되,
// 한국어 전용 요소(진료 중 칩·로그인·AI 상담·전환 측정·체험 스크립트)는 넣지 않는다.
import { html, raw } from 'hono/html'
import type { Context } from 'hono'
import type { Env } from '../lib/types'
import type { Clinic } from '../data/clinic'
import { absUrl, knownImageSize, OG_IMAGE } from '../lib/seo'
import { imageManifest } from '../data/image-manifest'
import { LANGS, INTL_LANGS, ALL_LANGS, intlHref, hreflangLinks, langSwitchHtml, langLinksHtml, type IntlLang } from './locales'
import type { Dict } from './types'
import { en } from './en'
import { ja } from './ja'
import { zh } from './zh'

export const DICTS: Record<IntlLang, Dict> = { en, ja, zh }
export const isIntlLang = (v: string): v is IntlLang => (INTL_LANGS as string[]).includes(v)

const escAttr = (s: string) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
const esc = (s: string) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** 한국어 원문을 그대로 보여 줄 때(관리자 문구가 바뀌어 번역이 없을 때·택시용 주소) — 한국어 서체·줄바꿈 규칙을 따르게 lang 표시 */
export const ko = (s: string) => raw(`<span lang="ko" class="ko-text">${esc(s)}</span>`)
/** 관리자 문구(한국어) → 번역. 원문이 기본값과 다르면 번역 대신 한국어 원문을 보여 준다(옛 번역으로 틀린 안내를 하지 않도록). */
export const trSrc = (map: Record<string, string>, source: string) => (source in map ? map[source] : ko(source))

export type IntlMeta = {
  koPath: string
  title: string
  description: string
  image?: string
  imageAlt?: string
  type?: 'website' | 'profile' | 'article'
  jsonld?: object[]
  bodyClass?: string
}

export function IntlLayout(c: Context<Env>, lang: IntlLang, meta: IntlMeta, body: unknown) {
  const d = DICTS[lang]
  const L = LANGS[lang]
  const clinic = c.get('clinic') as Clinic & { ga4?: string; gsc?: string; naverVerify?: string }
  const siteUrl = c.get('siteUrl')
  const name = d.name(clinic)
  const path = intlHref(lang, meta.koPath)
  const url = absUrl(siteUrl, path)
  const title = meta.title.includes(name) ? meta.title : `${meta.title} | ${name}`
  const imagePath = meta.image || OG_IMAGE
  const image = absUrl(siteUrl, imagePath)
  const imageSize = knownImageSize(imagePath, imageManifest)
  const preview = new URL(c.req.url).origin !== siteUrl
  const noindex = preview || !['GET', 'HEAD'].includes(c.req.method)
  const analytics = !preview && !noindex && !c.get('user')
  // 구글 크롤러에는 index.tsx 맨 바깥 미들웨어가 이 값을 'googlebot: noindex' 로 바꾼다(lib/google-hide.ts).
  c.header('X-Robots-Tag', noindex ? 'noindex, follow' : 'index, follow')
  c.header('Cache-Control', 'private, no-store')
  c.header('Content-Language', L.htmlLang)
  const home = L.prefix
  const nav: [string, string][] = [
    [intlHref(lang, '/doctors/han-hwirim'), d.ui.nav.doctor],
    [intlHref(lang, '/treatments'), d.ui.nav.treatments],
    [intlHref(lang, '/directions'), d.ui.nav.directions],
    [intlHref(lang, '/first-visit'), d.ui.nav.firstVisit],
  ]
  const cur = (href: string) => (href === path || (href !== home && path.startsWith(href + '/')) ? raw(' aria-current="page"') : '')
  const phoneLink = `tel:${clinic.phoneTel}`
  const fontLinks = lang === 'en'
    ? html`<link rel="preload" href="/static/fonts/WantedSansCore-v2.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="/static/fonts/wanted-subsets.css?v=2">`
    : '' // 일·중은 시스템 서체(히라기노·PingFang·Yu Gothic·Microsoft YaHei·Noto CJK)로 — 무거운 웹폰트 없음

  return html`<!DOCTYPE html>
<html lang="${L.htmlLang}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<title>${title}</title>
<meta name="description" content="${meta.description}">
<link rel="canonical" href="${url}">
${raw(hreflangLinks(siteUrl, meta.koPath))}
${noindex ? raw('<meta name="robots" content="noindex, follow">') : raw('<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">')}
<meta property="og:type" content="${meta.type || 'website'}">
<meta property="og:site_name" content="${name}">
<meta property="og:locale" content="${L.ogLocale}">
${ALL_LANGS.filter((l) => l !== lang).map((l) => html`<meta property="og:locale:alternate" content="${LANGS[l].ogLocale}">`)}
<meta property="og:title" content="${title}">
<meta property="og:description" content="${meta.description}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${image}">
<meta property="og:image:alt" content="${meta.imageAlt || name}">
${imageSize ? html`<meta property="og:image:width" content="${imageSize.width}"><meta property="og:image:height" content="${imageSize.height}">` : ''}
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${meta.description}">
<meta name="twitter:image" content="${image}">
${clinic.gsc ? raw(`<meta name="google-site-verification" content="${escAttr(clinic.gsc)}">`) : ''}
${clinic.naverVerify ? raw(`<meta name="naver-site-verification" content="${escAttr(clinic.naverVerify)}">`) : ''}
${clinic.bingVerify ? raw(`<meta name="msvalidate.01" content="${escAttr(clinic.bingVerify)}">`) : ''}
<meta name="theme-color" content="${clinic.brand.primary}">
<link rel="icon" href="/favicon.ico?v=fav20261014" sizes="any">
<link rel="icon" type="image/png" sizes="48x48" href="/favicon-48.png?v=fav20261014">
<link rel="icon" type="image/png" sizes="192x192" href="/favicon-192.png?v=fav20261014">
<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png?v=fav20261014">
<link rel="manifest" href="/site.webmanifest">
${fontLinks}
<link rel="stylesheet" href="/static/style.css?v=11">
<link rel="stylesheet" href="/static/kinetic.css?v=29">
<link rel="stylesheet" href="/static/intl.css?v=${__INTL_V__}">
${(meta.jsonld || []).map((l) => raw(`<script type="application/ld+json">${JSON.stringify(l).replace(/</g, '\\u003c')}</script>`))}
${clinic.ga4 && analytics ? raw(`<script async src="https://www.googletagmanager.com/gtag/js?id=${escAttr(clinic.ga4)}"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${escAttr(clinic.ga4)}',{anonymize_ip:true});</script>`) : ''}
${analytics ? raw('<script>(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window,document,"clarity","script","yenge7hmxi");</script><script defer src="https://pf-dashboard-2nt.pages.dev/beacon.js"></script>') : ''}
</head>
<body class="site-page experience-theme intl-page intl-${lang} ${meta.bodyClass || ''}" id="top">
<a href="#main" class="skip-link">${d.ui.skip}</a>
<header class="site-header intl-header" id="site-header">
  <div class="header-inner">
    <a href="${home}" class="brand" aria-label="${name} — ${d.ui.home}"><img src="/static/img/logo-wide.png" alt="${name}" width="176" height="44" class="brand-logo"></a>
    <nav class="gnb" aria-label="${d.ui.mainNav}"><ul class="gnb-list">${nav.map(([href, label]) => html`<li><a href="${href}"${cur(href)}>${label}</a></li>`)}</ul></nav>
    <div class="header-actions">
      ${raw(langSwitchHtml(lang, meta.koPath, { label: d.ui.langLabel }))}
      <a href="${phoneLink}" class="btn btn-primary btn-sm header-cta intl-call">${d.ui.callShort} <span class="intl-call-num">${clinic.phone}</span></a>
      <button class="menu-toggle" id="menu-toggle" type="button" aria-label="${d.ui.menuOpen}" data-open-label="${d.ui.menuOpen}" data-close-label="${d.ui.menuClose}" aria-expanded="false" aria-controls="mobile-nav"><span></span><span></span><span></span></button>
    </div>
  </div>
  <nav class="mobile-nav" id="mobile-nav" aria-label="${d.ui.mobileNav}" hidden>
    <ul>
      <li><a href="${home}"${path === home ? raw(' aria-current="page"') : ''}>${d.ui.nav.home}</a></li>
      ${nav.map(([href, label]) => html`<li><a href="${href}"${cur(href)}>${label}</a></li>`)}
      <li class="mobile-nav-langs">${raw(langLinksHtml(lang, meta.koPath, { label: d.ui.langListLabel }))}</li>
    </ul>
    <p class="mobile-nav-hours"><a href="${phoneLink}">${d.ui.call} ${clinic.phone}</a><br>${d.ui.callAbroad} ${clinic.phoneTel}</p>
  </nav>
</header>

<main id="main">${body}</main>

<footer class="site-footer intl-footer">
  <div class="footer-cta">
    <div class="container footer-cta-inner">
      <div>
        <p class="eyebrow">${name}</p>
        <h2 class="footer-cta-title">${d.ui.footerTitle}</h2>
        <p class="intl-footer-sub">${d.ui.footerSub(clinic)}</p>
      </div>
      <div class="footer-cta-actions">
        <a href="${phoneLink}" class="btn btn-light">${d.ui.call} ${clinic.phone}</a>
        <a href="${clinic.channels.kakao}" class="btn btn-ghost-light" target="_blank" rel="noopener">${d.ui.kakao}</a>
        <a href="${intlHref(lang, '/directions')}" class="btn btn-ghost-light">${d.ui.directions}</a>
      </div>
    </div>
  </div>
  <div class="container footer-grid intl-footer-grid">
    <div class="footer-brand">
      <img src="/static/img/logo-wide.png" alt="${name}" width="160" height="40" loading="lazy">
      <p class="footer-mission">${d.home.approach.mission}</p>
    </div>
    <div class="footer-col">
      <h3>${name}</h3>
      <ul>${[[home, d.ui.nav.home] as [string, string], ...nav].map(([href, label]) => html`<li><a href="${href}">${label}</a></li>`)}</ul>
    </div>
    <div class="footer-col footer-info">
      <h3>${d.hours.title}</h3>
      <ul class="footer-hours">${clinic.hours.map((h) => html`<li><span>${d.hours.days[h.day] || h.day}</span><span>${h.open ? `${h.open} – ${h.close}` : d.hours.closed}</span></li>`)}</ul>
      <a href="${phoneLink}" class="footer-phone">${clinic.phone}</a>
    </div>
  </div>
  <div class="container footer-legal">
    <p>${d.ui.business(clinic)}</p>
    <p>${clinic.addressEn}, ${clinic.postalCode} · ${ko(clinic.address)}</p>
    <p>${d.ui.contactLine(clinic)}</p>
    <p class="footer-notice">${d.ui.footerNotice}</p>
    <p class="footer-notice">${d.ui.footerTranslated}</p>
    ${raw(langLinksHtml(lang, meta.koPath, { label: d.ui.langListLabel, className: 'footer-langs' }))}
    <p class="footer-copy">© ${new Date().getFullYear()} ${name}. ${d.ui.rights}</p>
  </div>
  <p class="footer-wordmark" aria-hidden="true">DODAM.</p>
</footer>

<nav class="mobile-action-bar intl-action-bar" aria-label="${d.ui.quickActions}">
  <a href="${clinic.channels.kakao}" target="_blank" rel="noopener">${d.home.book.kakao}</a>
  <a href="${intlHref(lang, '/directions')}">${d.ui.mapShort}</a>
  <a href="${phoneLink}">${d.ui.callShort}</a>
</nav>
<script src="/static/intl.js?v=${__INTL_V__}" defer></script>
</body>
</html>`
}
