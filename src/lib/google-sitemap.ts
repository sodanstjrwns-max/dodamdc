// ============================================================
// 구글용 사이트맵 정리 (2026-12-09) — 구글 전용 검색 제외(google-hide)와 짝
//
// 배경: 11/10 에 대량 구역을 구글 크롤러에게만 noindex 로 가렸는데, 사이트맵은 그 주소를 구글에도 그대로 보내고 있었다.
//       구글은 가린 페이지를 4주 동안 거의 다시 읽지 않아(올케어 261쪽 중 11쪽) 아직 예전 모습으로 기억한다.
//
// 하는 일 (네이버·Bing·일반 방문자 응답은 그대로):
//   1) 구글 크롤러가 /sitemap*.xml 을 받을 때 가린 주소를 뺀다.
//      사이트맵 인덱스에서는 남는 주소가 하나도 없는 하위 사이트맵을 빼고, 그 하위 사이트맵은 구글에게 404.
//   2) /sitemap-cleanup.xml : 가린 주소만 모아 가린 날짜(lastmod)와 함께 준다. 서치 콘솔에만 제출해
//      구글이 다시 읽고 'noindex 로 제외'로 옮기게 한다. robots.txt·본 사이트맵에는 싣지 않는다.
//      다 옮겨 가면 서치 콘솔 제출을 지우고 이 경로도 지운다.
//
// 쓰는 법: const app = new Hono() 바로 아래(다른 미들웨어·캐시보다 먼저)에서
//   installGoogleSitemap(app, { isCrawler, isHidden, hiddenSince: '2026-11-10' })
// 되돌리기: 그 한 줄을 지운다.
// 원본: pfwebengine/tools/google-sitemap/google-sitemap.ts (사이트마다 같은 파일)
// ============================================================

type Opts = {
  /** 구글 검색 크롤러인가 (google-hide 의 판정 함수) */
  isCrawler: (userAgent: string | null | undefined) => boolean
  /** 구글에만 가린 경로인가 (google-hide 의 isGoogleHiddenPath) */
  isHidden: (pathname: string) => boolean
  /** 가린 날짜 YYYY-MM-DD — 정리용 사이트맵의 lastmod */
  hiddenSince: string
}

const SITEMAP_RE = /^\/sitemap[^/]*\.xml$/
const CLEANUP_PATH = '/sitemap-cleanup.xml'
const INTERNAL_UA = 'pfwe-sitemap-internal'
const XML_HEADERS = { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600', Vary: 'User-Agent' }

function pathOf(loc: string): string {
  try { return new URL(loc.replace(/&amp;/g, '&').trim()).pathname } catch { return '' }
}
function locsOf(xml: string): string[] {
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim())
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function installGoogleSitemap(app: any, o: Opts): void {
  const hidden = (loc: string) => { const p = pathOf(loc); return !!p && o.isHidden(p) }

  // 같은 앱에 일반 요청으로 다시 물어본다(가리지 않은 원본 사이트맵)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const inner = async (c: any, path: string): Promise<string> => {
    let ctx: unknown
    try { ctx = c.executionCtx } catch { ctx = undefined }
    try {
      const r: Response = await app.request(path, { headers: { 'User-Agent': INTERNAL_UA } }, c.env, ctx)
      return r.status === 200 ? await r.text() : ''
    } catch { return '' }
  }

  // 1) 구글 크롤러용 사이트맵에서 가린 주소 빼기 — 맨 바깥에서 응답만 고친다(엣지 캐시에는 원본이 들어간다)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  app.use('*', async (c: any, next: () => Promise<void>) => {
    await next()
    const path: string = c.req.path
    if (!SITEMAP_RE.test(path) || path === CLEANUP_PATH) return
    if (!c.res || c.res.status !== 200) return
    if (!o.isCrawler(c.req.header('User-Agent'))) return
    const xml: string = await c.res.clone().text()
    let out = xml
    if (/<sitemapindex/.test(xml)) {
      for (const b of xml.matchAll(/\s*<sitemap>\s*<loc>([^<]+)<\/loc>[\s\S]*?<\/sitemap>/g)) {
        const child = pathOf(b[1])
        if (!child || !SITEMAP_RE.test(child)) continue
        const cx = await inner(c, child)
        if (cx && /<urlset/.test(cx) && locsOf(cx).length > 0 && locsOf(cx).every(hidden)) out = out.replace(b[0], '')
      }
    } else if (/<urlset/.test(xml)) {
      out = xml.replace(/\s*<url>\s*<loc>([^<]+)<\/loc>[\s\S]*?<\/url>/g, (block: string, loc: string) => (hidden(loc) ? '' : block))
      if (/<url>/.test(xml) && !/<url>/.test(out)) {
        c.res = undefined
        c.res = new Response('Not Found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Robots-Tag': 'noindex', Vary: 'User-Agent' } })
        return
      }
    } else return
    if (out === xml) return
    c.res = undefined
    c.res = new Response(out, { status: 200, headers: XML_HEADERS })
  })

  // 2) 정리용 사이트맵 — 가린 주소만, 가린 날짜와 함께
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  app.get(CLEANUP_PATH, async (c: any) => {
    const seen = new Set<string>()
    const todo = ['/sitemap.xml']
    const out = new Set<string>()
    while (todo.length && seen.size < 60) {
      const p = todo.pop() as string
      if (seen.has(p)) continue
      seen.add(p)
      const x = await inner(c, p)
      if (!x) continue
      const isIndex = /<sitemapindex/.test(x)
      for (const loc of locsOf(x)) {
        if (isIndex) { const cp = pathOf(loc); if (cp && SITEMAP_RE.test(cp) && cp !== CLEANUP_PATH) todo.push(cp) }
        else if (hidden(loc)) out.add(loc)
      }
    }
    const rows = [...out].sort().slice(0, 45000)
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.map((l) => `  <url><loc>${l}</loc><lastmod>${o.hiddenSince}</lastmod></url>`).join('\n')}\n</urlset>`
    return c.body(xml, 200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600', 'X-Robots-Tag': 'noindex' })
  })
}
