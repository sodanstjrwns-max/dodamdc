// ===== 외국어판 (영·일·중) 공통 설정 — 2026-12-02 한휘림 원장 요청 =====
// 같은 도메인의 언어별 하위 경로(/en, /ja, /zh). 한국어판이 기준(x-default)이다.
// 번역판은 한국어 사이트에 이미 있는 내용만 옮긴다(새 사실·가격·약속·후기 없음).
// 구글에는 검색 제외(lib/google-hide.ts — 구글 크롤러에만 noindex 헤더), 네이버·빙·일반 방문자는 그대로.

export type IntlLang = 'en' | 'ja' | 'zh'
export type AnyLang = 'ko' | IntlLang

export const INTL_LANGS: IntlLang[] = ['en', 'ja', 'zh']
export const ALL_LANGS: AnyLang[] = ['ko', 'en', 'ja', 'zh']

export const LANGS: Record<AnyLang, { htmlLang: string; hreflang: string; ogLocale: string; label: string; short: string; prefix: string }> = {
  ko: { htmlLang: 'ko', hreflang: 'ko', ogLocale: 'ko_KR', label: '한국어', short: 'KO', prefix: '' },
  en: { htmlLang: 'en', hreflang: 'en', ogLocale: 'en_US', label: 'English', short: 'EN', prefix: '/en' },
  ja: { htmlLang: 'ja', hreflang: 'ja', ogLocale: 'ja_JP', label: '日本語', short: 'JA', prefix: '/ja' },
  zh: { htmlLang: 'zh-Hans', hreflang: 'zh-Hans', ogLocale: 'zh_CN', label: '简体中文', short: '中文', prefix: '/zh' },
}

/** 번역판이 있는 한국어 경로. 외국어판 경로 = 언어 접두어 + 같은 경로('/'는 접두어만). 같은 내용끼리만 hreflang 으로 잇는다. */
export const TRANSLATED_PATHS = ['/', '/doctors/han-hwirim', '/treatments', '/treatments/vpt-crown', '/treatments/periodontal', '/treatments/implant', '/directions', '/first-visit'] as const
/** 외국어 상세 안내가 있는 진료(한국어 홈이 앞세우는 핵심 진료 3개) */
export const INTL_TREATMENTS = ['vpt-crown', 'periodontal', 'implant'] as const

export const isTranslated = (koPath: string) => (TRANSLATED_PATHS as readonly string[]).includes(koPath)
export const intlHref = (lang: AnyLang, koPath: string) => lang === 'ko' ? koPath : LANGS[lang].prefix + (koPath === '/' ? '' : koPath)
/** 언어 전환 링크: 번역판이 있으면 같은 페이지, 없으면 그 언어의 홈 */
export const switchHref = (lang: AnyLang, koPath: string) => isTranslated(koPath) ? intlHref(lang, koPath) : (lang === 'ko' ? '/' : LANGS[lang].prefix)

const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

/** <link rel="alternate" hreflang> 묶음 (ko·en·ja·zh-Hans + x-default=ko). 번역판이 없는 경로면 빈 문자열. */
export function hreflangLinks(siteUrl: string, koPath: string): string {
  if (!isTranslated(koPath)) return ''
  const abs = (p: string) => attr(new URL(p, siteUrl + '/').href)
  return ALL_LANGS.map((l) => `<link rel="alternate" hreflang="${LANGS[l].hreflang}" href="${abs(intlHref(l, koPath))}">`).join('')
    + `<link rel="alternate" hreflang="x-default" href="${abs(koPath)}">`
}

/** 외국어판 경로인가 (/en, /en/…, /ja…, /zh…) — 구글 전용 검색 제외 판정에 쓴다. */
export const INTL_PATH = /^\/(en|ja|zh)(\/|$)/

const GLOBE = '<svg class="lang-globe" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/></svg>'

/** 언어 전환 — 머리글용(작은 지구본 + 펼침 목록). 버튼 자체는 영어판으로 가는 링크라 마우스·터치·키보드 모두 동작한다.
 *  current 언어는 aria-current 로 표시. 외부 스크립트 없이 :hover / :focus-within 으로 펼친다. */
export function langSwitchHtml(current: AnyLang, koPath: string, opts: { label: string; className?: string } ): string {
  const items = ALL_LANGS.map((l) => `<li><a href="${attr(switchHref(l, koPath))}" hreflang="${LANGS[l].hreflang}" lang="${LANGS[l].htmlLang}"${l === current ? ' aria-current="true"' : ''}>${LANGS[l].label}</a></li>`).join('')
  const first = current === 'en' ? 'ko' : 'en'
  return `<div class="lang-switch ${opts.className || ''}"><a class="lang-switch-btn" href="${attr(switchHref(first, koPath))}" hreflang="${LANGS[first].hreflang}" aria-label="${attr(opts.label)}">${GLOBE}<span>${LANGS[current].short}</span></a><ul class="lang-switch-menu">${items}</ul></div>`
}

/** 언어 전환 — 한 줄 링크 목록(바닥글·모바일 메뉴용) */
export function langLinksHtml(current: AnyLang, koPath: string, opts: { label: string; className?: string }): string {
  return `<nav class="lang-links ${opts.className || ''}" aria-label="${attr(opts.label)}">${GLOBE}${ALL_LANGS.map((l) => l === current
    ? `<span aria-current="true" lang="${LANGS[l].htmlLang}">${LANGS[l].label}</span>`
    : `<a href="${attr(switchHref(l, koPath))}" hreflang="${LANGS[l].hreflang}" lang="${LANGS[l].htmlLang}">${LANGS[l].label}</a>`).join('')}</nav>`
}
