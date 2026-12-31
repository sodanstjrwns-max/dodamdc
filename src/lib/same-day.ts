// 당일 크라운·인레이 안내 조각 — 문구는 data/same-day.ts
import { html } from 'hono/html'
import { imageAttrs } from './ui'
import { absUrl } from './seo'
import { SAME_DAY_COLUMN, SAME_DAY_PATH, cerecEquipment, labText, sameDayDevices, sameDayReasons, sameDaySteps, sameDayText } from '../data/same-day'

const pic = (img: string) => `/static/img/${img}.webp`

/** 첫 화면 배너(사진 + 제목) — 한국어·외국어 홈 공용 */
export function sameDayBanner(o: { href: string; title: string; text: string; alt: string; className?: string }) {
  const src = pic(cerecEquipment[0].img)
  return html`<a class="same-day-banner ${o.className || ''}" href="${o.href}"><span class="same-day-banner-img"><img src="${src}" alt="${o.alt}" ${imageAttrs(src, '120px', 1200, 900)} decoding="async"></span><span class="same-day-banner-copy"><strong>${o.title}</strong><span>${o.text}</span></span><span class="same-day-banner-arrow" aria-hidden="true">→</span></a>`
}

/** 공통 문구 상자. compact 면 상세 구역이 있는 페이지 안쪽용(제목 단계만 다름) */
export function sameDayNote(o: { level?: 2 | 3; href?: string } = {}) {
  const title = '당일 크라운·인레이'
  return html`<aside class="same-day-note" aria-label="당일 크라운·인레이 안내">${o.level === 3 ? html`<h3>${title}</h3>` : html`<h2>${title}</h2>`}<p>${sameDayText}</p><p class="same-day-links"><a href="${o.href || SAME_DAY_PATH}" class="link-arrow">진행 방법 자세히 보기</a><a href="/floor-guide#equip-제작" class="link-arrow">제작 장비 보기</a></p></aside>`
}
export const sameDayNoteSection = () => html`<section class="section-sm same-day-section"><div class="container">${sameDayNote()}</div></section>`

/** 크라운 페이지 상단 상세 구역 */
export function sameDayDetail() {
  return html`<section id="same-day" class="same-day-detail" aria-labelledby="same-day-title">
    <h2 id="same-day-title">당일 크라운·인레이는 어떻게 진행하나요?</h2>
    <p class="lead">${sameDayText}</p>
    <div class="same-day-photos">${cerecEquipment.map((e) => html`<figure><img src="${pic(e.img)}" alt="${e.name} 제품 사진" ${imageAttrs(pic(e.img), '(max-width: 760px) calc(100vw - 44px), 400px', 1200, 900)} loading="lazy" decoding="async"><figcaption><strong>${e.name}</strong>${e.d}<small>${e.credit}</small></figcaption></figure>`)}</div>
    <h3>원내 당일 제작</h3>
    <ol class="same-day-steps">${sameDaySteps.map((s, i) => html`<li><span aria-hidden="true">${i + 1}</span><div><strong>${s.title}</strong><p>${s.desc}</p></div></li>`)}</ol>
    <h3>기공소 제작</h3>
    <p>${labText}</p>
    <h3>당일 크라운·인레이 치료가 좋은 이유</h3>
    <ul class="same-day-reasons">${sameDayReasons.map((r) => html`<li><strong>${r.t}</strong><p>${r.d}</p></li>`)}</ul>
    <p class="hint">치아 상태에 따라 당일 진행 여부가 달라질 수 있습니다. 치료 후 시림이나 통증, 교합 불편감, 보철물의 손상이나 탈락이 생길 수 있으니 불편한 증상이 있으면 내원해 주세요.</p>
    <p class="same-day-links"><a href="/floor-guide#equip-제작" class="link-arrow">제작 장비 보기</a><a href="/floor-guide#equip-진단" class="link-arrow">TRIOS 6 구강스캐너 보기</a><a href="${SAME_DAY_COLUMN}" class="link-arrow">당일 크라운·인레이 칼럼 읽기</a></p>
  </section>`
}

/** 스키마: 병원 availableService 와 진료 페이지가 함께 쓰는 시술 노드 */
export function sameDayServiceLd(siteUrl: string, o: { name?: string; description?: string; howPerformed?: string; url?: string } = {}) {
  return {
    '@type': 'MedicalProcedure', name: o.name || '당일 크라운·인레이', ...(o.name ? {} : { alternateName: ['당일 크라운', '당일 인레이', '세렉(CEREC) 크라운·인레이'] }),
    url: absUrl(siteUrl, o.url || SAME_DAY_PATH), description: o.description || sameDayText,
    howPerformed: o.howPerformed || sameDaySteps.map((s) => s.title).join(' → '), bodyLocation: o.name ? undefined : '구강',
  }
}

/** llms·AI 상담용 평문 */
export const sameDayPlain = () => [
  sameDayText,
  `- 원내 당일 제작 순서: ${sameDaySteps.map((s) => s.title).join(' → ')} (열처리는 재료에 따라)`,
  `- 기공소 제작: ${labText}`,
  `- 좋은 이유: ${sameDayReasons.map((r) => r.t).join(' / ')}`,
  `- 사용 장비: ${sameDayDevices.join(', ')}`,
].join('\n')
