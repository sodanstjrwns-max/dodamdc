import { Hono } from 'hono'
import { pingLater } from '../lib/indexnow'
import { eventLabels, locationLabels, cleanupConversions } from '../lib/conversions'
import type { Context } from 'hono'
import { html, raw } from 'hono/html'
import type { Env } from '../lib/types'
import { setAdminSession, clearAdminSession, verifyPassword, verifyAdminPassword, sharedAdminPrincipal, SHARED_ADMIN_LOGIN } from '../lib/auth'
import { shell } from '../lib/admin-ui'
import { canAccessStaff, loginBudget, auditStatement } from '../lib/security'
import { sanitizeArticle, checkedImage } from '../lib/content-safety'
import staffRoutes from './staff'
import reservationDesk from './reservation-desk'
import privacyOps from './privacy-ops'
import { EDITABLE_KEYS, settingDisplayValue, saveSettings, invalidateClinicCache, validSetting } from '../lib/settings'
import { clinicHoursFromForm, parseExtraOpenDays, parseExtraClosedDays, isYmd, MAX_EXTRA_DAYS } from '../lib/clinic-hours'
import { kstNow, toYmd } from '../lib/clinic-status'
import { hoursEditor, specialDaysEditor, todayQuickPanel, defaultExtraHours } from '../lib/hours-editor'
import { treatments, getTreatment } from '../data/treatments'
import { doctors } from '../data/doctors'
import { formData, slugify, fmtDate, stripTags, esc } from '../lib/util'
import { alertBox } from '../lib/ui'
import { isoDate } from '../lib/seo'
import { loadFeeGroupsForAdmin } from '../lib/fees'
import { pushConfigured, loadPushRows, sendPushTo } from '../lib/push'
import { validatePress } from '../lib/press'
import { AdminStats, fetchSiteStats } from '../lib/stats-page'

const admin = new Hono<Env>()

// ── 로그인 ───────────────────────────────────────────────
admin.get('/login', async (c) => {
  if (c.get('admin')) return c.redirect('/admin')
  const clinic = c.get('clinic') as any
  return c.html(html`<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>관리자 로그인 · ${clinic.shortName}</title><link rel="canonical" href="https://dodamdc.kr/admin/login"><link rel="stylesheet" href="/static/style.css?v=4"></head>
<body class="admin-login"><div class="form-card"><img src="/static/img/logo-wide.png" alt="${clinic.name}" width="176" height="44" style="margin-bottom:20px"><h1 style="font-size:18px;margin:0 0 6px">관리자 로그인</h1>
${c.req.query('e') ? alertBox('비밀번호를 확인해 주세요.') : ''}<p>관리자 비밀번호를 입력해 주세요.</p>
<form method="post" action="/admin/login" class="form"><div class="field"><label for="pw">관리자 비밀번호</label><input id="pw" name="password" type="password" required maxlength="128" autofocus autocomplete="current-password"></div><button type="submit" class="btn btn-primary btn-block">로그인</button></form>
<p class="form-foot"><a href="/">← 사이트로</a></p></div></body></html>`)
})
admin.post('/login', async (c) => {
  const f = await formData(c)
  const login = String(f.login || '').trim().toLowerCase(), password = String(f.password || '')
  if (!(await loginBudget(c, 'staff-login', login || 'bootstrap'))) return c.text('로그인 시도가 많습니다. 잠시 후 다시 시도해 주세요.', 429)
  if (!login) {
    if (!(await verifyAdminPassword(c, password))) return c.redirect('/admin/login?e=1')
    const principal = await sharedAdminPrincipal(c)
    await auditStatement(c.env.DB, principal.id, 'admin.password-login', principal.id).run()
    await setAdminSession(c, principal)
    return c.redirect('/admin')
  }
  // Compatibility for existing named staff clients; never accepts the internal audit ID.
  if (login === SHARED_ADMIN_LOGIN) return c.redirect('/admin/login?e=1')
  const row = await c.env.DB.prepare('SELECT * FROM staff WHERE login=? AND active=1').bind(login).first<any>()
  if (!row || !(await verifyPassword(password, row.password_hash))) return c.redirect('/admin/login?e=1')
  await setAdminSession(c, { id:row.id, login:row.login, name:row.name, role:row.role, version:row.session_version })
  await auditStatement(c.env.DB,row.id,'staff.login',row.id).run()
  return c.redirect(row.role === 'reception' ? '/admin/reservations' : row.role === 'editor' ? '/admin/columns' : '/admin')
})
admin.post('/logout', async (c) => {
  const actor=c.get('staff')
  if(actor?.id) await c.env.DB.batch([c.env.DB.prepare('UPDATE staff SET session_version=session_version+1 WHERE id=?').bind(actor.id),auditStatement(c.env.DB,actor.id,'staff.logout',actor.id)])
  clearAdminSession(c); return c.redirect('/admin/login')
})

// ── 통합 통계 (중앙 대시보드 연동) ──────────────────────
// Only an authorized personal staff session can view statistics.
// Legacy public-repository keys are not authentication credentials.
admin.get('/stats', async (c) => {
  if (!c.get('admin')) return c.redirect('/admin/login')
  if (!canAccessStaff(c.get('staff'), '/admin/stats')) return c.text('이 작업에 접근할 권한이 없습니다.', 403)
  c.header('Cache-Control', 'private, no-store')
  const data = await fetchSiteStats(c.env.STATS_API_TOKEN)
  const body = html`${AdminStats(data)}${await localStatsBody(c)}`
  return shell(c, '통합 통계', body, 'stats')
})

// 관리자 PWA 매니페스트 — 브라우저가 쿠키 없이 요청하므로 인증 없이 제공 (비밀 정보 없음)
admin.get('/manifest.webmanifest', (c) => c.json({
  id: '/admin',
  name: '도담 관리자',
  short_name: '도담 관리자',
  start_url: '/admin',
  scope: '/',
  display: 'standalone',
  background_color: '#ffffff',
  theme_color: '#006AB5',
  icons: [
    { src: '/favicon-192.png', sizes: '192x192', type: 'image/png' },
    { src: '/favicon-512.png', sizes: '512x512', type: 'image/png' }
  ]
}, 200, { 'Cache-Control': 'private, max-age=3600', 'Content-Type': 'application/manifest+json; charset=utf-8' }))

// 인증 가드
admin.use('/*', async (c, next) => {
  if (c.req.path === '/admin/login' || c.req.path === '/admin/manifest.webmanifest') return next()
  if (!c.get('admin')) return c.req.method === 'GET' ? c.redirect('/admin/login') : c.text('Unauthorized', 401)
  if (!canAccessStaff(c.get('staff'), c.req.path)) return c.text('이 작업에 접근할 권한이 없습니다.', 403)
  await next()
  if (c.req.method === 'POST' && ([302,303].includes(c.res.status) || (c.res.status === 200 && (c.req.path === '/admin/api/upload' || c.req.path === '/admin/api/fees' || c.req.header('x-cms-request') === '1'))) && !/^\/admin\/(staff|reservations|privacy)/.test(c.req.path)) {
    await auditStatement(c.env.DB,c.get('staff')?.id || null,'admin.change',null,{route:c.req.path}).run()
  }
})
admin.route('/', staffRoutes)
admin.route('/', reservationDesk)
admin.route('/', privacyOps)

// ── 대시보드 ─────────────────────────────────────────────
admin.get('/', async (c) => {
  const principal=c.get('staff')!
  if(principal.bootstrap) return c.redirect('/admin/staff')
  if(principal.role==='reception') return c.redirect('/admin/reservations')
  if(principal.role==='editor') return c.redirect('/admin/columns')
  const db = c.env.DB
  const q = async (sql: string) => (await db.prepare(sql).first<any>())?.n ?? 0
  const [members, cases, columns, notices, pending, views7, press] = await Promise.all([
    q('SELECT COUNT(*) n FROM users'), q('SELECT COUNT(*) n FROM cases'), q('SELECT COUNT(*) n FROM columns'), q('SELECT COUNT(*) n FROM notices'),
    q("SELECT COUNT(*) n FROM reservations WHERE status='pending'"), q("SELECT COUNT(*) n FROM page_views WHERE is_bot=0 AND created_at > datetime('now','-7 days')"),
    q('SELECT COUNT(*) n FROM press').catch(() => 0),
  ])
  const recent = (await db.prepare('SELECT id,name,phone,treatment,preferred_date,status,created_at FROM reservations ORDER BY created_at DESC LIMIT 8').all<any>()).results || []
  const top = (await db.prepare("SELECT path, COUNT(*) n FROM page_views WHERE is_bot=0 AND created_at > datetime('now','-30 days') GROUP BY path ORDER BY n DESC LIMIT 10").all<any>()).results || []
  const body = html`${c.req.query('special') ? alertBox(specialMessage(c.req.query('special')), 'ok') : ''}${todayQuickPanel(c.get('clinic') as any, 'dash')}<div class="admin-cards">
    <a href="/admin/reservations?status=pending" class="admin-card"><span class="n">${pending}</span><span class="l">대기 예약</span></a>
    <a href="/admin/members" class="admin-card"><span class="n">${members}</span><span class="l">회원</span></a>
    <a href="/admin/cases" class="admin-card"><span class="n">${cases}</span><span class="l">치료 전후</span></a>
    <a href="/admin/columns" class="admin-card"><span class="n">${columns}</span><span class="l">칼럼</span></a>
    <a href="/admin/notices" class="admin-card"><span class="n">${notices}</span><span class="l">공지</span></a>
    <a href="/admin/press" class="admin-card"><span class="n">${press}</span><span class="l">언론보도</span></a>
    <a href="/admin/stats" class="admin-card"><span class="n">${views7}</span><span class="l">7일 조회 (봇 제외)</span></a>
  </div>
  <div class="grid-2" style="margin-top:28px">
    <section><h2 class="h3">최근 예약</h2><table class="admin-table"><thead><tr><th>이름</th><th>연락처</th><th>진료</th><th>희망일</th><th>상태</th></tr></thead><tbody>${recent.map((r: any) => html`<tr><td><a href="/admin/reservations/${r.id}">${r.name}</a></td><td>${r.phone}</td><td>${r.treatment || '-'}</td><td>${r.preferred_date || '-'}</td><td><span class="badge-${r.status === 'pending' ? 'new' : r.status === 'cancelled' ? 'off' : 'on'}">${r.status}</span></td></tr>`)}</tbody></table></section>
    <section><h2 class="h3">30일 인기 페이지</h2><table class="admin-table"><thead><tr><th>경로</th><th>조회</th></tr></thead><tbody>${top.map((r: any) => html`<tr><td><a href="${r.path}" target="_blank">${r.path}</a></td><td>${r.n}</td></tr>`)}</tbody></table></section>
  </div>`
  return shell(c, '대시보드', body, 'dash')
})

// ── 업로드 (R2) ──────────────────────────────────────────
async function putFile(c: Context<Env>, file: File, prefix: string) {
  if (!['cases/before','cases/after','columns','notices','uploads'].includes(prefix)) throw new Error('허용하지 않는 업로드 위치입니다.')
  const { bytes, type, ext } = await checkedImage(file)
  const key = `${prefix}/${Date.now()}-${crypto.randomUUID()}.${ext}`
  await c.env.R2.put(key, bytes, { httpMetadata: { contentType:type } })
  try { await c.env.DB.prepare('INSERT INTO uploads (key,filename,content_type,size) VALUES (?,?,?,?)').bind(key, key.split('/').pop(), type, file.size).run() }
  catch (error) { await c.env.R2.delete(key); throw error }
  return key
}
admin.post('/api/upload', async (c) => {
  try {
    const fd = await c.req.formData()
    const file = fd.get('file')
    if (!(file instanceof File)) return c.json({ error: '파일이 없습니다' }, 400)
    const key = await putFile(c, file, String(fd.get('prefix') || 'uploads'))
    return c.json({ key, url: `/files/${key}` })
  } catch (e: any) { return c.json({ error: e.message }, 400) }
})

// Fetch saves keep browser fields/files intact on errors; native forms remain supported.
function cmsSaved(c: Context<Env>, target: string) {
  return c.req.header('x-cms-request') === '1' ? c.json({ ok: true, redirect: target + '?saved=1' }) : c.redirect(target + '?saved=1')
}
function cmsError(c: Context<Env>, error: unknown) {
  const message = error instanceof Error ? error.message : ''
  const safe = /제목|본문|내용|이미지|파일|8MB|형식|게시일/.test(message) ? message : /UNIQUE/i.test(message) ? '이미 사용 중인 URL입니다. 슬러그를 변경한 뒤 다시 저장해 주세요.' : '저장하지 못했습니다. 입력 내용은 유지됩니다. 다시 시도해 주세요.'
  return c.json({ error: safe }, 400)
}
function editorToolbar() {
  return html`<div class="editor-toolbar" role="toolbar" aria-label="본문 서식 도구">
    ${[['undo','실행 취소'],['redo','다시 실행'],['h2','큰 소제목'],['h3','작은 소제목'],['p','본문'],['bold','굵게'],['italic','기울임'],['ul','글머리 목록'],['ol','번호 목록'],['quote','인용'],['link','링크'],['unlink','링크 해제'],['image','이미지'],['hr','구분선'],['clear','서식 지우기']].map(([k,l])=>html`<button type="button" data-cmd="${k}" aria-label="${l}" title="${l}">${l}</button>`)}</div>`
}
// ── 치료 전후 ────────────────────────────────────────────
const AGES = ['10대', '20대', '30대', '40대', '50대', '60대', '70대 이상']
function caseForm(c: any, k: any = {}, err?: string) {
  const slot = (name: string, label: string) => html`<div class="upload-slot ${k[name] ? 'has' : ''}" data-slot="${name}">
    <label>${label}</label>
    ${k[name] ? html`<img src="/files/${k[name]}" alt="" width="240" height="160">` : html`<span class="upload-empty">클릭 또는 드래그하여 업로드</span>`}
    <input type="file" aria-label="${label} 파일 선택" name="${name}_file" accept="image/jpeg,image/png,image/webp,image/gif">
    <input type="hidden" name="${name}" value="${k[name] || ''}">
    <label class="check small"><input type="checkbox" name="${name}_clear" value="1"> 삭제</label>
  </div>`
  const body = html`${alertBox(err)}<form method="post" enctype="multipart/form-data" class="admin-form cms-form" data-cms-form="case" data-once>
  <div class="form-row"><div class="field"><label>제목 *</label><input name="title" required value="${k.title || ''}" placeholder="예: 깊은 충치, 신경 살려 크라운으로 마무리"></div><div class="field"><label>슬러그 (URL)</label><input name="slug" value="${k.slug || ''}" placeholder="비우면 자동 생성"></div></div>
  <div class="form-row">
    <div class="field"><label>진료 *</label><select name="treatment_slug" required>${treatments.map((t) => html`<option value="${t.slug}" ${k.treatment_slug === t.slug ? 'selected' : ''}>${t.name}</option>`)}</select></div>
    <div class="field"><label>담당 의료진</label><select name="doctor_slug">${doctors.map((d) => html`<option value="${d.slug}" ${(k.doctor_slug || 'han-hwirim') === d.slug ? 'selected' : ''}>${d.name} ${d.title}</option>`)}</select></div>
  </div>
  <div class="form-row">
    <div class="field"><label>연령대</label><select name="age_group"><option value="">선택</option>${AGES.map((a) => html`<option ${k.age_group === a ? 'selected' : ''}>${a}</option>`)}</select></div>
    <div class="field"><label>성별</label><select name="gender"><option value="">선택</option><option ${k.gender === '여성' ? 'selected' : ''}>여성</option><option ${k.gender === '남성' ? 'selected' : ''}>남성</option></select></div>
    <div class="field autocomplete"><label>거주 지역</label><input name="region" value="${k.region || ''}" placeholder="예: 초지 → 안산시 상록구 초지동"><div class="autocomplete-list"></div></div>
    <div class="field"><label>치료 기간</label><input name="duration" value="${k.duration || ''}" placeholder="예: 3주 (2회 내원)"></div>
  </div>
  <div class="field"><label>치료 설명</label><textarea name="description" rows="6" placeholder="어떤 상태였고, 왜 이 치료를 선택했고, 어떻게 진행했는지. 효과 보장·비교·과장 표현 금지.">${k.description || ''}</textarea></div>
  <h2 class="h3">전·후 사진 등록</h2><p class="cms-guidance">치료 전 사진은 게시 후 공개되며, 치료 후 사진은 회원 전용입니다. 환자 동의·비식별화·촬영정보를 확인하세요. JPG·PNG·WebP·GIF, 파일당 8MB까지 지원합니다. HEIC는 JPG로 변환해 주세요.</p>
  <div class="grid-2">${slot('intra_before', '구내 사진 · 치료 전 (공개)')}${slot('intra_after', '구내 사진 · 치료 후 (회원 전용)')}${slot('pano_before', '파노라마 · 치료 전 (공개)')}${slot('pano_after', '파노라마 · 치료 후 (회원 전용)')}</div>
  <label class="check"><input type="checkbox" name="published" value="1" ${k.published ? 'checked' : ''}> 공개</label>
  <div class="admin-toolbar"><button type="submit" class="btn btn-primary" data-loading="저장 중…">저장</button><button type="button" class="btn btn-outline" data-cms-preview>작성 내용 미리보기</button><a href="/admin/cases" class="btn btn-outline">목록</a>${k.id ? html`<button type="submit" form="del" class="btn btn-danger" onclick="return confirm('삭제할까요?')">삭제</button>` : ''}</div>
</form>${k.id ? html`<form id="del" method="post" action="/admin/cases/${k.id}/delete"></form>` : ''}`
  return shell(c, k.id ? '치료 전후 수정' : '치료 전후 등록', body, 'cases')
}
admin.get('/cases', async (c) => {
  const rows = (await c.env.DB.prepare('SELECT id,slug,title,treatment_slug,published,views,created_at,intra_before,pano_before FROM cases ORDER BY created_at DESC').all<any>()).results || []
  return shell(c, '치료 전후', html`<div class="admin-toolbar"><a href="/admin/cases/new" class="btn btn-primary">+ 새 사례</a></div>
  <table class="admin-table"><thead><tr><th></th><th>제목</th><th>진료</th><th>공개</th><th>조회</th><th>등록</th></tr></thead><tbody>${rows.map((r: any) => html`<tr><td>${r.intra_before || r.pano_before ? html`<img src="/files/${r.intra_before || r.pano_before}" width="56" height="40" alt="" style="object-fit:cover;border-radius:6px">` : ''}</td><td><a href="/admin/cases/${r.id}">${r.title}</a> <a href="/cases/gallery/${r.slug}" target="_blank" class="hint">↗</a></td><td>${getTreatment(r.treatment_slug)?.name || r.treatment_slug}</td><td>${r.published ? html`<span class="badge-on">공개</span>` : r.scheduled_at ? html`<span class="badge-on" title="자동 등록 API 예약 발행">예약 ${fmtDate(r.scheduled_at)}</span>` : html`<span class="badge-off">비공개</span>`}</td><td>${r.views}</td><td>${fmtDate(r.created_at)}</td></tr>`)}</tbody></table>${!rows.length ? html`<p class="hint">등록된 사례가 없습니다.</p>` : ''}`, 'cases')
})
admin.get('/cases/new', (c) => caseForm(c))
admin.get('/cases/:id', async (c) => { const k = await c.env.DB.prepare('SELECT * FROM cases WHERE id=?').bind(c.req.param('id')).first(); return k ? caseForm(c, k) : c.notFound() })
async function saveCase(c: Context<Env>, id?: number) {
  const fd = await c.req.formData()
  const g = (k: string) => String(fd.get(k) || '').trim()
  const cur = id ? await c.env.DB.prepare('SELECT * FROM cases WHERE id=?').bind(id).first<any>() : {}
  if (id && !cur) throw new Error('수정할 게시물을 찾을 수 없습니다.')
  const title = g('title'); if (!title || title.length > 160) throw new Error('제목은 1~160자로 입력해 주세요.')
  for (const key of ['intra_before','intra_after','pano_before','pano_after']) { const file = fd.get(key + '_file'); if (file instanceof File && file.size) await checkedImage(file) }
  const photos: Record<string, string | null> = {}
  for (const s of ['intra_before', 'intra_after', 'pano_before', 'pano_after']) {
    const f = fd.get(`${s}_file`)
    if (f instanceof File && f.size) photos[s] = await putFile(c, f, s.endsWith('after') ? 'cases/after' : 'cases/before')
    else if (fd.get(`${s}_clear`)) photos[s] = null
    else photos[s] = cur?.[s] || null
  }
  const slug = g('slug') ? slugify(g('slug')) : (id && cur?.slug) ? cur.slug : `${g('treatment_slug') || 'case'}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomUUID().slice(0, 4)}`
  const vals = [slug, title, g('description') || null, g('treatment_slug'), g('doctor_slug') || 'han-hwirim', g('age_group') || null, g('gender') || null, g('region') || null, g('duration') || null, photos.pano_before, photos.pano_after, photos.intra_before, photos.intra_after, fd.get('published') ? 1 : 0]
  if (id) await c.env.DB.prepare('UPDATE cases SET slug=?,title=?,description=?,treatment_slug=?,doctor_slug=?,age_group=?,gender=?,region=?,duration=?,pano_before=?,pano_after=?,intra_before=?,intra_after=?,published=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(...vals, id).run()
  else await c.env.DB.prepare('INSERT INTO cases (slug,title,description,treatment_slug,doctor_slug,age_group,gender,region,duration,pano_before,pano_after,intra_before,intra_after,published) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(...vals).run()
  // 공개 사례만 검색엔진 통보(IndexNow, 응답 뒤)
  if (fd.get('published')) pingLater(c, [`/cases/gallery/${slug}`, '/cases/gallery', g('treatment_slug') ? `/treatments/${g('treatment_slug')}` : '', '/sitemap.xml'])
}
admin.post('/cases/new', async (c) => { try { await saveCase(c); return cmsSaved(c, '/admin/cases') } catch (e: any) { if (c.req.header('x-cms-request') === '1') return cmsError(c,e); return caseForm(c, {}, e.message) } })
admin.post('/cases/:id', async (c) => { const id = Number(c.req.param('id')); try { await saveCase(c, id); return cmsSaved(c, '/admin/cases') } catch (e: any) { if (c.req.header('x-cms-request') === '1') return cmsError(c,e); return caseForm(c, { ...(await c.env.DB.prepare('SELECT * FROM cases WHERE id=?').bind(id).first<any>()) }, e.message) } })
admin.post('/cases/:id/delete', async (c) => { await c.env.DB.prepare('DELETE FROM cases WHERE id=?').bind(c.req.param('id')).run(); return c.redirect('/admin/cases') })

// ── 원장 칼럼 (SEO 에디터) ───────────────────────────────
const editorialImageNotice = html`<aside class="ops-panel" aria-label="이미지 공개 안내"><h2 class="h3">게시 전에 이미지 공개 범위를 확인하세요</h2><p>공개 칼럼·공지에 연결한 일반 이미지는 누구나 볼 수 있고, 운영 사이트에서는 검색 대상이 될 수 있습니다. 업로드만 했거나 비공개 글에만 연결된 이미지는 담당 직원만 확인할 수 있습니다.</p><p>치료 후 사진을 칼럼·공지용으로 다시 업로드하지 마세요. 동일 사진을 새 파일로 올린 경우 자동으로 식별하지 못합니다. 환자 동의·비식별화·촬영 메타데이터는 게시자가 확인해야 합니다.</p><p class="hint">다른 공개 글에서도 쓰는 이미지는 한 글만 비공개로 바꿔도 계속 공개됩니다. 검색 결과·외부 복제본의 즉시 삭제를 보장하지 않습니다.</p></aside>`
function columnForm(c: any, p: any = {}, err?: string) {
  const body = html`${alertBox(err)}${editorialImageNotice}<form method="post" enctype="multipart/form-data" class="admin-form cms-form" data-cms-form="column" data-once id="column-form">
  <div class="field"><label>제목 (H1) *</label><input name="title" required value="${p.title || ''}" maxlength="80" data-count></div>
  <div class="form-row"><div class="field"><label>슬러그 (URL)</label><input name="slug" value="${p.slug || ''}" placeholder="비우면 제목에서 자동 생성"></div><div class="field"><label>작성자</label><select name="author_slug"><option value="clinic" ${!doctors.some((d) => d.slug === p.author_slug) ? 'selected' : ''}>병원 발행 (원장 작성·검토 아님)</option>${doctors.map((d) => html`<option value="${d.slug}" ${p.author_slug === d.slug ? 'selected' : ''}>${d.name} ${d.title} (직접 작성·검토)</option>`)}</select></div><div class="field"><label>관련 진료 (인링크)</label><select name="treatment_slug"><option value="">없음</option>${treatments.map((t) => html`<option value="${t.slug}" ${p.treatment_slug === t.slug ? 'selected' : ''}>${t.name}</option>`)}</select></div></div>
  <div class="field"><label>요약 (excerpt · 목록·OG에 사용)</label><textarea name="excerpt" rows="2" maxlength="200" data-count>${p.excerpt || ''}</textarea></div>
  <div class="field"><label>본문 *</label>
    ${editorToolbar()}
    <p class="hint">H1은 제목에 자동 적용됩니다. 본문은 큰 소제목(H2)부터 작성하세요. 이미지 업로드 후 설명을 입력할 수 있습니다.</p>
    <div class="editor" id="editor" role="textbox" aria-label="게시물 본문" aria-multiline="true" contenteditable="true" spellcheck="true" data-upload="/admin/api/upload" data-prefix="columns">${raw(sanitizeArticle(p.content_html || '<p></p>'))}</div>
    <textarea name="content_html" id="content_html" hidden>${p.content_html || ''}</textarea>
  </div>
  <div class="form-row">
    <div class="field"><label>대표 이미지 (썸네일·OG)</label><div class="upload-slot ${p.thumbnail ? 'has' : ''}">${p.thumbnail ? html`<img src="/files/${p.thumbnail}" alt="" width="240" height="160">` : html`<span class="upload-empty">클릭 또는 드래그</span>`}<input type="file" name="thumbnail_file" accept="image/jpeg,image/png,image/webp,image/gif"><input type="hidden" name="thumbnail" value="${p.thumbnail || ''}"><label class="check small"><input type="checkbox" name="thumbnail_clear" value="1"> 삭제</label></div></div>
    <div>
      <div class="field"><label>SEO 제목 <small>(비우면 제목 사용, 60자 이내 권장)</small></label><input name="meta_title" value="${p.meta_title || ''}" maxlength="70" data-count></div>
      <div class="field"><label>SEO 설명 <small>(155자 이내 권장)</small></label><textarea name="meta_description" rows="2" maxlength="160" data-count>${p.meta_description || ''}</textarea></div>
      <div class="field"><label>태그 (쉼표 구분)</label><input name="tags" value="${p.tags || ''}" placeholder="신경치료, MTA, 자연치아"></div>
      <div class="field"><label>게시일 (한국시간 · 표시용, 예약발행 아님)</label><input type="datetime-local" name="published_at" value="${isoDate(p.published_at) ? new Date(new Date(isoDate(p.published_at)!).getTime() + 9 * 3600e3).toISOString().slice(0,16) : ''}"></div>
    </div>
  </div>
  <label class="check"><input type="checkbox" name="published" value="1" ${p.published ? 'checked' : ''}> 공개</label>
  <div class="admin-toolbar"><button type="submit" class="btn btn-primary" data-loading="저장 중…">저장</button><button type="button" class="btn btn-outline" data-cms-preview>작성 내용 미리보기</button><a href="/admin/columns" class="btn btn-outline">목록</a>${p.id ? html`<a href="/column/${p.slug}" target="_blank" class="btn btn-outline">저장된 공개 화면 ↗</a><button type="submit" form="del" class="btn btn-danger" onclick="return confirm('삭제할까요?')">삭제</button>` : ''}</div>
</form>${p.id ? html`<form id="del" method="post" action="/admin/columns/${p.id}/delete"></form>` : ''}`
  return shell(c, p.id ? '칼럼 수정' : '칼럼 작성', body, 'columns')
}
admin.get('/columns', async (c) => {
  const rows = (await c.env.DB.prepare('SELECT id,slug,title,author_slug,treatment_slug,published,views,published_at,scheduled_at FROM columns ORDER BY COALESCE(scheduled_at,published_at) DESC').all<any>()).results || []
  return shell(c, '원장 칼럼', html`<div class="admin-toolbar"><a href="/admin/columns/new" class="btn btn-primary">+ 새 칼럼</a></div>
  <table class="admin-table"><thead><tr><th>제목</th><th>진료</th><th>공개</th><th>조회</th><th>게시일</th></tr></thead><tbody>${rows.map((r: any) => html`<tr><td><a href="/admin/columns/${r.id}">${r.title}</a> <a href="/column/${r.slug}" target="_blank" class="hint">↗</a></td><td>${r.treatment_slug ? getTreatment(r.treatment_slug)?.name : '-'}</td><td>${r.published ? html`<span class="badge-on">공개</span>` : html`<span class="badge-off">비공개</span>`}</td><td>${r.views}</td><td>${fmtDate(r.published_at)}</td></tr>`)}</tbody></table>`, 'columns')
})
// 칼럼 자동 등록 API 안내 (대표원장 계정만 — 편집자·접수 권한에는 메뉴·경로 모두 없음)
admin.get('/column-api', (c) => {
  const key = c.env.COLUMN_API_KEY || ''
  const site = c.get('siteUrl')
  const ex1 = `curl -X POST ${site}/api/v1/images \\
  -H "Authorization: Bearer 인증키" \\
  -F "file=@사진.jpg"`
  const ex2 = `curl -X POST ${site}/api/v1/columns \\
  -H "Authorization: Bearer 인증키" \\
  -H "Content-Type: application/json" \\
  -d '{
    "title": "칼럼 제목 (80자 이하)",
    "content_html": "<h2>소제목</h2><p>본문…</p><img src=\\"/files/columns/….jpg\\" alt=\\"설명\\">",
    "thumbnail": "/files/columns/….jpg",
    "author_slug": "han-hwirim",
    "treatment_slug": "restorative",
    "tags": ["충치", "레진"],
    "publish_at": "2026-11-10 09:00"
  }'`
  const ex3 = `import requests
API = "${site}/api/v1"
H = {"Authorization": "Bearer 인증키"}

img = requests.post(f"{API}/images", headers=H, files={"file": open("사진.jpg", "rb")}).json()
res = requests.post(f"{API}/columns", headers=H, json={
    "title": "칼럼 제목",
    "content_html": f"<p>본문…</p><img src=\\"{img['url']}\\" alt=\\"설명\\">",
    "thumbnail": img["url"],
    "author_slug": "han-hwirim",
    "publish_at": "2026-11-10 09:00",   # 생략하면 바로 공개
})
print(res.status_code, res.json())`
  return shell(c, '칼럼 자동 등록 API', html`
  <style>.api-doc .admin-panel{background:#fff;border:1px solid #dfe3e0;border-radius:12px;padding:22px 24px;margin:0 0 18px}.api-doc h2{font-size:18px;margin:0 0 12px}.api-doc ol{padding-left:20px;line-height:1.8}.api-doc li{margin-bottom:6px}.api-doc code{background:#f1f3f2;padding:1px 5px;border-radius:4px;font-size:13px}.api-doc pre{background:#16231c;color:#e8efe9;padding:16px;border-radius:10px;font-size:13px;line-height:1.6}.api-doc #column-api-key{display:block;background:#f1f6f2;border:1px dashed #8aa597;padding:12px 14px;font-size:15px}</style>
  <div class="api-doc">
  <div class="admin-panel"><h2>인증키</h2>
    ${key ? html`<p>이 키가 있으면 로그인 없이 칼럼을 올릴 수 있습니다. 프로그램 설정에만 넣고 다른 곳에 공유하지 마세요. 키가 새어 나갔다면 제작사에 교체를 요청해 주세요.</p>
    <p><code id="column-api-key" style="user-select:all;word-break:break-all;font-size:15px">${key}</code></p>` : html`<p class="hint">아직 인증키가 설정되지 않았습니다. 제작사에 요청해 주세요.</p>`}
  </div>
  <div class="admin-panel"><h2>쓰는 방법</h2>
    <ol>
      <li>사진이 있으면 먼저 <code>POST /api/v1/images</code> 로 한 장씩 올립니다. 돌려받은 <code>url</code>(<code>/files/columns/…</code>)을 본문 <code>&lt;img src&gt;</code>나 대표 이미지(<code>thumbnail</code>)에 넣습니다. 다른 사이트의 이미지 주소는 본문에서 지워집니다.</li>
      <li><code>POST /api/v1/columns</code> 로 칼럼을 보냅니다. 모든 요청 머리글에 <code>Authorization: Bearer 인증키</code>가 필요합니다.</li>
      <li>응답의 <code>status</code>가 <code>published</code>(공개), <code>scheduled</code>(예약), <code>draft</code>(임시 저장) 중 하나로 옵니다. 올라간 글은 이 관리자 화면의 '원장 칼럼'에서 그대로 고칠 수 있습니다.</li>
    </ol>
    <table class="admin-table"><thead><tr><th>항목</th><th>필수</th><th>설명</th></tr></thead><tbody>
      <tr><td><code>title</code></td><td>예</td><td>제목, 80자 이하</td></tr>
      <tr><td><code>content_html</code></td><td>예</td><td>본문 HTML(글자 20자 이상). 관리자 편집기와 같은 규칙으로 정리됩니다(스크립트·외부 이미지 제거).</td></tr>
      <tr><td><code>publish_at</code></td><td></td><td>게시 시각. 시간대를 안 쓰면 한국시간(예: <code>2026-11-10 09:00</code>). 미래면 그 시각에 자동 공개, 생략하거나 지난 시각이면 바로 공개</td></tr>
      <tr><td><code>status</code></td><td></td><td><code>"draft"</code>면 공개하지 않고 임시 저장</td></tr>
      <tr><td><code>thumbnail</code></td><td></td><td>대표 이미지(위 1번에서 받은 url)</td></tr>
      <tr><td><code>author_slug</code></td><td></td><td><code>han-hwirim</code>이면 원장 이름으로 표시, 생략하면 병원 발행</td></tr>
      <tr><td><code>treatment_slug</code></td><td></td><td>관련 진료. 그 진료 페이지에 칼럼이 함께 걸립니다. 쓸 수 있는 값: ${treatments.map((t: any) => html`<code>${t.slug}</code>(${t.name}) `)}</td></tr>
      <tr><td><code>excerpt</code> · <code>tags</code> · <code>slug</code> · <code>meta_title</code> · <code>meta_description</code></td><td></td><td>요약·태그(배열 또는 쉼표)·주소·검색 제목·검색 설명. 생략하면 자동</td></tr>
    </tbody></table>
    <p class="hint">같은 제목을 7일 안에 다시 보내면 중복으로 막습니다(409). 하루 20편까지 올릴 수 있습니다. 최근 상태 확인: <code>GET /api/v1/columns</code></p>
  </div>
  <div class="admin-panel"><h2>예시 — 터미널(curl)</h2><pre style="white-space:pre-wrap;overflow-x:auto">${ex1}

${ex2}</pre></div>
  <div class="admin-panel"><h2>예시 — 파이썬</h2><pre style="white-space:pre-wrap;overflow-x:auto">${ex3}</pre></div>
  </div>`, 'column-api')
})
admin.get('/columns/new', (c) => columnForm(c))
admin.get('/columns/:id', async (c) => { const p = await c.env.DB.prepare('SELECT * FROM columns WHERE id=?').bind(c.req.param('id')).first(); return p ? columnForm(c, p) : c.notFound() })
async function saveColumn(c: Context<Env>, id?: number) {
  const fd = await c.req.formData(); const g = (k: string) => String(fd.get(k) || '').trim()
  const cur = id ? await c.env.DB.prepare('SELECT * FROM columns WHERE id=?').bind(id).first<any>() : {}
  if (g('content_html').length > 200000) throw new Error('본문이 너무 깁니다.')
  const title = g('title'); const content = sanitizeArticle(g('content_html'))
  if (id && !cur) throw new Error('수정할 게시물을 찾을 수 없습니다.')
  if (!title || title.length > 80 || stripTags(content).length < 20) throw new Error('제목과 본문(20자 이상)을 입력해 주세요.')
  let thumb = cur?.thumbnail || null
  const tf = fd.get('thumbnail_file'); if (tf instanceof File && tf.size) thumb = await putFile(c, tf, 'columns'); else if (fd.get('thumbnail_clear')) thumb = null
  const slug = g('slug') ? slugify(g('slug')) : (id && cur?.slug) ? cur.slug : (/^[\x00-\x7F]+$/.test(title) ? slugify(title) : `column-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomUUID().slice(0, 4)}`)
  const enteredDate = g('published_at')
  const parsedDate = enteredDate ? isoDate(enteredDate + '+09:00') : undefined
  if (enteredDate && !parsedDate) throw new Error('게시일 형식을 확인해 주세요.')
  const pub = parsedDate ? parsedDate.slice(0,19).replace('T',' ') : cur?.published_at || new Date().toISOString().slice(0,19).replace('T',' ')
  const excerpt = g('excerpt') || stripTags(content).slice(0, 150)
  const vals = [slug, title, excerpt, content, thumb, g('author_slug') || 'clinic' /* 원장 자동 부여 금지 — 미지정은 병원 발행 (lib/authorship.ts) */, g('treatment_slug') || null, g('meta_title') || null, g('meta_description') || null, g('tags') || null, fd.get('published') ? 1 : 0, pub]
  if (id) await c.env.DB.prepare('UPDATE columns SET slug=?,title=?,excerpt=?,content_html=?,thumbnail=?,author_slug=?,treatment_slug=?,meta_title=?,meta_description=?,tags=?,published=?,published_at=?,scheduled_at=CASE WHEN ?=1 THEN NULL ELSE scheduled_at END,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(...vals, fd.get('published') ? 1 : 0, id).run() // 비공개로 고쳐 저장해도 API 예약 발행 시각은 유지
  else await c.env.DB.prepare('INSERT INTO columns (slug,title,excerpt,content_html,thumbnail,author_slug,treatment_slug,meta_title,meta_description,tags,published,published_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').bind(...vals).run()
  if (fd.get('published')) pingLater(c, [`/column/${slug}`, '/column', g('treatment_slug') ? `/treatments/${g('treatment_slug')}` : '', '/sitemap.xml'])
}
admin.post('/columns/new', async (c) => { try { await saveColumn(c); return cmsSaved(c, '/admin/columns') } catch (e: any) { if (c.req.header('x-cms-request') === '1') return cmsError(c,e); return columnForm(c, {}, e.message) } })
admin.post('/columns/:id', async (c) => { const id = Number(c.req.param('id')); try { await saveColumn(c, id); return cmsSaved(c, '/admin/columns') } catch (e: any) { if (c.req.header('x-cms-request') === '1') return cmsError(c,e); return columnForm(c, await c.env.DB.prepare('SELECT * FROM columns WHERE id=?').bind(id).first(), e.message) } })
admin.post('/columns/:id/delete', async (c) => { await c.env.DB.prepare('DELETE FROM columns WHERE id=?').bind(c.req.param('id')).run(); return c.redirect('/admin/columns') })

// ── 공지사항 ─────────────────────────────────────────────
function noticeForm(c: any, n: any = {}, err?: string) {
  const body = html`${alertBox(err)}${editorialImageNotice}<form method="post" enctype="multipart/form-data" class="admin-form cms-form" data-cms-form="notice" data-once>
  <div class="field"><label>제목 *</label><input name="title" required value="${n.title || ''}"></div>
  <div class="field"><label>내용 *</label>${editorToolbar()}<div class="editor" id="editor" role="textbox" aria-label="게시물 본문" aria-multiline="true" contenteditable="true" spellcheck="true" data-upload="/admin/api/upload" data-prefix="notices">${raw(sanitizeArticle(n.content_html || '<p></p>'))}</div><textarea name="content_html" id="content_html" hidden>${n.content_html || ''}</textarea></div>
  <div class="field"><label>이미지 (선택)</label><div class="upload-slot ${n.image ? 'has' : ''}">${n.image ? html`<img src="/files/${n.image}" alt="" width="240" height="160">` : html`<span class="upload-empty">클릭 또는 드래그</span>`}<input type="file" name="image_file" accept="image/jpeg,image/png,image/webp,image/gif"><input type="hidden" name="image" value="${n.image || ''}"><label class="check small"><input type="checkbox" name="image_clear" value="1"> 삭제</label></div></div>
  <label class="check"><input type="checkbox" name="pinned" value="1" ${n.pinned ? 'checked' : ''}> 대표 공지 (홈 상단 노출)</label>
  <label class="check"><input type="checkbox" name="published" value="1" ${n.published ? 'checked' : ''}> 공개</label>
  <div class="admin-toolbar"><button type="submit" class="btn btn-primary">저장</button><button type="button" class="btn btn-outline" data-cms-preview>작성 내용 미리보기</button><a href="/admin/notices" class="btn btn-outline">목록</a>${n.id ? html`<button type="submit" form="del" class="btn btn-danger" onclick="return confirm('삭제할까요?')">삭제</button>` : ''}</div>
</form>${n.id ? html`<form id="del" method="post" action="/admin/notices/${n.id}/delete"></form>` : ''}`
  return shell(c, n.id ? '공지 수정' : '공지 작성', body, 'notices')
}
admin.get('/notices', async (c) => {
  const rows = (await c.env.DB.prepare('SELECT id,title,pinned,published,views,created_at FROM notices ORDER BY pinned DESC, created_at DESC').all<any>()).results || []
  return shell(c, '공지사항', html`<div class="admin-toolbar"><a href="/admin/notices/new" class="btn btn-primary">+ 새 공지</a></div><table class="admin-table"><thead><tr><th>제목</th><th>대표</th><th>공개</th><th>조회</th><th>등록</th></tr></thead><tbody>${rows.map((r: any) => html`<tr><td><a href="/admin/notices/${r.id}">${r.title}</a></td><td>${r.pinned ? '📌' : ''}</td><td>${r.published ? html`<span class="badge-on">공개</span>` : html`<span class="badge-off">비공개</span>`}</td><td>${r.views}</td><td>${fmtDate(r.created_at)}</td></tr>`)}</tbody></table>`, 'notices')
})
admin.get('/notices/new', (c) => noticeForm(c))
admin.get('/notices/:id', async (c) => { const n = await c.env.DB.prepare('SELECT * FROM notices WHERE id=?').bind(c.req.param('id')).first(); return n ? noticeForm(c, n) : c.notFound() })
async function saveNotice(c: Context<Env>, id?: number) {
  const fd = await c.req.formData(); const g = (k: string) => String(fd.get(k) || '').trim()
  const cur = id ? await c.env.DB.prepare('SELECT * FROM notices WHERE id=?').bind(id).first<any>() : {}
  if (id && !cur) throw new Error('수정할 게시물을 찾을 수 없습니다.')
  if (g('content_html').length > 200000) throw new Error('본문이 너무 깁니다.')
  const content = sanitizeArticle(g('content_html'))
  if (!g('title') || g('title').length > 160 || !stripTags(content).trim()) throw new Error('제목과 내용을 입력해 주세요. 제목은 160자까지입니다.')
  let img = cur?.image || null
  const f = fd.get('image_file'); if (f instanceof File && f.size) img = await putFile(c, f, 'notices'); else if (fd.get('image_clear')) img = null
  const pinned = fd.get('pinned') ? 1 : 0
  const vals = [g('title'), content, img, pinned, fd.get('published') ? 1 : 0]
  const write = id ? c.env.DB.prepare('UPDATE notices SET title=?,content_html=?,image=?,pinned=?,published=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(...vals, id) : c.env.DB.prepare('INSERT INTO notices (title,content_html,image,pinned,published) VALUES (?,?,?,?,?)').bind(...vals)
  await c.env.DB.batch([...(pinned ? [c.env.DB.prepare('UPDATE notices SET pinned=0')] : []), write])
}
admin.post('/notices/new', async (c) => { try { await saveNotice(c); return cmsSaved(c, '/admin/notices') } catch (e: any) { if (c.req.header('x-cms-request') === '1') return cmsError(c,e); return noticeForm(c, {}, e.message) } })
admin.post('/notices/:id', async (c) => { const id = Number(c.req.param('id')); try { await saveNotice(c, id); return cmsSaved(c, '/admin/notices') } catch (e: any) { if (c.req.header('x-cms-request') === '1') return cmsError(c,e); return noticeForm(c, await c.env.DB.prepare('SELECT * FROM notices WHERE id=?').bind(id).first(), e.message) } })
admin.post('/notices/:id/delete', async (c) => { await c.env.DB.prepare('DELETE FROM notices WHERE id=?').bind(c.req.param('id')).run(); return c.redirect('/admin/notices') })

// ── 언론보도 ─────────────────────────────────────────────
function pressForm(c: any, p: any = {}, err?: string) {
  const body = html`${alertBox(err)}<form method="post" class="admin-form" data-once>
  <div class="grid-2">
    <div class="field"><label>보도일 *</label><input name="date" type="date" required value="${p.date || ''}"></div>
    <div class="field"><label>매체명 *</label><input name="outlet" required maxlength="60" placeholder="예: 스포츠경향" value="${p.outlet || ''}"></div>
  </div>
  <div class="field"><label>기사 제목 *</label><input name="title" required maxlength="200" value="${p.title || ''}"></div>
  <div class="field"><label>요약 (2~3줄) <small class="hint">기사 본문은 저작권상 게시하지 않습니다. 요약과 링크만 올려 주세요.</small></label><textarea name="summary" rows="4" maxlength="600">${p.summary || ''}</textarea></div>
  <div class="field"><label>원문 링크 (https) *</label><input name="url" type="url" required maxlength="500" placeholder="https://" value="${p.url || ''}"></div>
  <div class="field"><label>정렬 <small class="hint">같은 날짜 안에서 숫자가 클수록 위에 표시됩니다. 보통 0</small></label><input name="sort" type="number" value="${p.sort ?? 0}" min="-9999" max="9999"></div>
  <label class="check"><input type="checkbox" name="published" value="1" ${p.published || !p.id ? 'checked' : ''}> 공개 (언론보도 페이지·원장 소개에 표시)</label>
  <div class="admin-toolbar"><button type="submit" class="btn btn-primary">저장</button><a href="/admin/press" class="btn btn-outline">목록</a>${p.id ? html`<button type="submit" form="del-press" class="btn btn-danger" onclick="return confirm('삭제할까요?')">삭제</button>` : ''}</div>
</form>${p.id ? html`<form id="del-press" method="post" action="/admin/press/${p.id}/delete"></form>` : ''}`
  return shell(c, p.id ? '보도 수정' : '보도 등록', body, 'press')
}
admin.get('/press', async (c) => {
  const rows = (await c.env.DB.prepare('SELECT id,date,outlet,title,url,published,sort FROM press ORDER BY date DESC, sort DESC, id DESC').all<any>()).results || []
  return shell(c, '언론보도', html`<p class="hint">인터뷰·기고 기사의 날짜·매체·제목·요약·원문 링크를 등록합니다. 공개 항목은 <a href="/press" target="_blank" rel="noopener">언론보도 페이지</a>와 원장 소개의 ‘언론 활동’에 최신순으로 표시됩니다.</p><div class="admin-toolbar"><a href="/admin/press/new" class="btn btn-primary">+ 새 보도</a></div><table class="admin-table"><thead><tr><th>보도일</th><th>매체</th><th>제목</th><th>공개</th><th>원문</th></tr></thead><tbody>${rows.map((r: any) => html`<tr><td>${fmtDate(r.date)}</td><td>${r.outlet}</td><td><a href="/admin/press/${r.id}">${r.title}</a></td><td>${r.published ? html`<span class="badge-on">공개</span>` : html`<span class="badge-off">비공개</span>`}</td><td><a href="${r.url}" target="_blank" rel="noopener noreferrer">열기 ↗</a></td></tr>`)}${rows.length ? '' : html`<tr><td colspan="5">등록된 보도가 없습니다.</td></tr>`}</tbody></table>`, 'press')
})
admin.get('/press/new', (c) => pressForm(c))
admin.get('/press/:id', async (c) => { const p = await c.env.DB.prepare('SELECT * FROM press WHERE id=?').bind(Number(c.req.param('id')) || 0).first(); return p ? pressForm(c, p) : c.notFound() })
async function savePress(c: Context<Env>, id?: number) {
  const fd = await c.req.formData(); const g = (k: string) => String(fd.get(k) || '').trim()
  if (id && !(await c.env.DB.prepare('SELECT id FROM press WHERE id=?').bind(id).first())) throw new Error('수정할 보도를 찾을 수 없습니다.')
  const v = validatePress(g)
  const vals = [v.date, v.outlet, v.title, v.summary, v.url, fd.get('published') ? 1 : 0, v.sort]
  await (id ? c.env.DB.prepare('UPDATE press SET date=?,outlet=?,title=?,summary=?,url=?,published=?,sort=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(...vals, id) : c.env.DB.prepare('INSERT INTO press (date,outlet,title,summary,url,published,sort) VALUES (?,?,?,?,?,?,?)').bind(...vals)).run()
}
admin.post('/press/new', async (c) => { try { await savePress(c); return c.redirect('/admin/press?saved=1') } catch (e: any) { return pressForm(c, await formData(c), e.message) } })
admin.post('/press/:id', async (c) => { const id = Number(c.req.param('id')) || 0; try { await savePress(c, id); return c.redirect('/admin/press?saved=1') } catch (e: any) { return pressForm(c, { ...(await formData(c)), id }, e.message) } })
admin.post('/press/:id/delete', async (c) => { await c.env.DB.prepare('DELETE FROM press WHERE id=?').bind(Number(c.req.param('id')) || 0).run(); return c.redirect('/admin/press') })

// ── 회원 ─────────────────────────────────────────────────
// ── 예약 알림 (Web Push) ──────────────────────────────────
const pushDeviceRows = async (db: D1Database) => (await db.prepare('SELECT id,endpoint,label,created_at,last_ok_at,fail_count FROM push_subscriptions ORDER BY created_at DESC').all<any>()).results || []
const pushDevice = (r: any) => ({ id: r.id, endpoint: r.endpoint, label: r.label || '이름 없는 기기', created_at: r.created_at, last_ok_at: r.last_ok_at, fail_count: r.fail_count })
const validKey = (v: unknown, max: number) => typeof v === 'string' && v.length > 0 && v.length <= max && /^[A-Za-z0-9_\-=+/]+$/.test(v)
const validEndpoint = (v: unknown) => { if (typeof v !== 'string' || v.length > 2048) return false; try { return new URL(v).protocol === 'https:' } catch { return false } }
admin.get('/notifications', async (c) => {
  const configured = pushConfigured(c.env)
  const devices = (await pushDeviceRows(c.env.DB)).map(pushDevice)
  const body = html`
    <p class="workspace-note">홈페이지에서 새 예약 신청이 들어오면 등록한 휴대폰·PC로 알림을 보냅니다. 문자 요금이 들지 않으며, 알림을 받을 기기마다 한 번씩 아래 버튼으로 켜 주세요.</p>
    ${configured ? '' : alertBox('서버에 알림 키(VAPID)가 아직 설정되지 않아 발송이 되지 않습니다. 제작사에 문의해 주세요.')}
    <div class="ops-panel" id="push-panel" data-public-key="${c.env.VAPID_PUBLIC_KEY || ''}" data-configured="${configured ? '1' : '0'}">
      <h2 class="h3">이 기기에서 알림 받기</h2>
      <p id="push-status" class="hint" role="status">확인 중…</p>
      <p id="push-hint" class="hint" hidden></p>
      <div class="admin-toolbar" style="justify-content:flex-start;margin-top:14px">
        <button type="button" id="push-enable" class="btn btn-primary" style="min-height:52px;font-size:16px;padding:0 26px" disabled>이 기기에서 알림 켜기</button>
        <button type="button" id="push-test" class="btn btn-outline" disabled>테스트 알림 보내기</button>
      </div>
    </div>
    <div class="ops-panel">
      <h2 class="h3">설정 방법</h2>
      <p><strong>아이폰·아이패드 (iOS 16.4 이상)</strong></p>
      <ol style="padding-left:20px;line-height:1.9;font-size:14px">
        <li>사파리로 관리자 페이지(<code>dodamdc.kr/admin</code>)를 연 뒤 하단 <strong>공유</strong> 버튼 → <strong>홈 화면에 추가</strong>를 누릅니다.</li>
        <li>홈 화면에 생긴 <strong>‘도담 관리자’</strong> 앱을 열고 로그인합니다.</li>
        <li>이 화면(예약 알림)에서 <strong>이 기기에서 알림 켜기</strong>를 누르고 ‘허용’을 선택합니다.</li>
      </ol>
      <p><strong>안드로이드 (크롬)</strong></p>
      <ol style="padding-left:20px;line-height:1.9;font-size:14px">
        <li>크롬으로 관리자 페이지에 로그인합니다.</li>
        <li>이 화면에서 <strong>이 기기에서 알림 켜기</strong>를 누르고 ‘허용’을 선택합니다.</li>
        <li>(선택) 크롬 메뉴 → <strong>홈 화면에 추가</strong>를 하면 앱처럼 바로 열 수 있습니다.</li>
      </ol>
      <p class="hint">PC 크롬·엣지에서도 같은 방법으로 켤 수 있습니다. 알림이 오지 않으면 휴대폰 설정 → 알림에서 ‘도담 관리자’(또는 사파리/크롬) 알림이 허용되어 있는지 확인해 주세요.</p>
    </div>
    <div class="ops-panel">
      <h2 class="h3">알림 받는 기기 <span class="hint" id="push-count">${devices.length}대</span></h2>
      <p class="hint">기기를 바꾸거나 알림을 끄려면 ‘해제’를 누르세요. 발송이 5회 연속 실패한 기기는 자동으로 제거됩니다.</p>
      <ul id="push-devices" class="push-devices" style="list-style:none;padding:0;margin:14px 0 0;display:grid;gap:10px">
        ${devices.length ? devices.map(d => html`<li data-endpoint="${d.endpoint}" style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 14px;border:1px solid #d8e3df;border-radius:12px;background:#f8fbf9"><span><strong>${d.label}</strong><br><span class="hint" style="margin:0">등록 ${fmtDate(d.created_at)}${d.last_ok_at ? ` · 마지막 발송 ${fmtDate(d.last_ok_at)}` : ''}${d.fail_count ? ` · 실패 ${d.fail_count}회` : ''}</span></span><button type="button" class="btn btn-outline btn-sm push-remove" data-endpoint="${d.endpoint}">해제</button></li>`) : html`<li class="hint" id="push-empty">아직 등록된 기기가 없습니다.</li>`}
      </ul>
    </div>
    <script src="/static/admin-push.js?v=1" defer></script>`
  return shell(c, '예약 알림', body, 'notifications')
})
admin.get('/api/push/public-key', (c) => c.json({ key: c.env.VAPID_PUBLIC_KEY || null, configured: pushConfigured(c.env) }))
admin.get('/api/push/devices', async (c) => c.json({ devices: (await pushDeviceRows(c.env.DB)).map(pushDevice) }))
admin.post('/api/push/subscribe', async (c) => {
  let body: any
  try { body = await c.req.json() } catch { return c.json({ error: '잘못된 요청입니다.' }, 400) }
  const sub = body?.subscription || body
  const endpoint = sub?.endpoint, p256dh = sub?.keys?.p256dh, auth = sub?.keys?.auth
  if (!validEndpoint(endpoint) || !validKey(p256dh, 200) || !validKey(auth, 64)) return c.json({ error: '구독 정보가 올바르지 않습니다.' }, 400)
  const label = stripTags(String(body?.label || '')).trim().slice(0, 80) || null
  const staffId = c.get('staff')?.id || null
  await c.env.DB.prepare('INSERT INTO push_subscriptions (endpoint,p256dh,auth,label,staff_id) VALUES (?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET p256dh=excluded.p256dh, auth=excluded.auth, label=COALESCE(excluded.label,label), staff_id=excluded.staff_id, fail_count=0').bind(endpoint, p256dh, auth, label, staffId).run()
  return c.json({ ok: true, devices: (await pushDeviceRows(c.env.DB)).map(pushDevice) })
})
admin.post('/api/push/unsubscribe', async (c) => {
  let body: any
  try { body = await c.req.json() } catch { return c.json({ error: '잘못된 요청입니다.' }, 400) }
  if (!validEndpoint(body?.endpoint)) return c.json({ error: '구독 정보가 올바르지 않습니다.' }, 400)
  await c.env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint=?').bind(body.endpoint).run()
  return c.json({ ok: true, devices: (await pushDeviceRows(c.env.DB)).map(pushDevice) })
})
admin.post('/api/push/test', async (c) => {
  if (!pushConfigured(c.env)) return c.json({ error: '서버에 알림 키가 설정되지 않았습니다.' }, 503)
  let body: any = {}
  try { body = await c.req.json() } catch {}
  const endpoint = validEndpoint(body?.endpoint) ? String(body.endpoint) : null
  const rows = await loadPushRows(c.env.DB, endpoint)
  if (!rows.length) return c.json({ error: endpoint ? '이 기기는 아직 등록되지 않았습니다.' : '등록된 기기가 없습니다.' }, 404)
  const result = await sendPushTo(c.env, c.env.DB, rows, { title: '테스트 알림', body: `${c.get('staff')?.name || '관리자'}님이 보낸 테스트입니다. 예약이 들어오면 이렇게 알려드립니다.`, url: '/admin/notifications', tag: 'push-test-' + Date.now() })
  return c.json({ ok: result.sent > 0, ...result, devices: (await pushDeviceRows(c.env.DB)).map(pushDevice) })
})

admin.get('/members', async (c) => {
  const q = (c.req.query('q') || '').trim()
  const rows = (await c.env.DB.prepare(`SELECT id,email,name,phone,provider,agree_marketing,role,last_login_at,created_at FROM users ${q ? 'WHERE email LIKE ? OR name LIKE ? OR phone LIKE ?' : ''} ORDER BY created_at DESC LIMIT 300`).bind(...(q ? [`%${q}%`, `%${q}%`, `%${q}%`] : [])).all<any>()).results || []
  return shell(c, '회원 관리', html`<form class="admin-toolbar" method="get"><input name="q" value="${q}" placeholder="이름·이메일·전화 검색"><button class="btn btn-outline btn-sm">검색</button><span class="hint">${rows.length}명</span></form>
  <table class="admin-table"><thead><tr><th>가입</th><th>이름</th><th>이메일</th><th>전화</th><th>가입 경로</th><th>마케팅</th><th>최근 로그인</th><th></th></tr></thead><tbody>${rows.map((u: any) => html`<tr><td>${fmtDate(u.created_at)}</td><td>${u.name}${u.role === 'admin' ? ' 👑' : ''}</td><td>${u.email}</td><td>${u.phone || '-'}</td><td>${u.provider}</td><td>${u.agree_marketing ? html`<span class="badge-on">동의</span>` : html`<span class="badge-off">-</span>`}</td><td>${fmtDate(u.last_login_at)}</td><td><form method="post" action="/admin/members/${u.id}/delete" class="inline" onsubmit="return confirm('이 회원 계정을 삭제할까요?')"><button class="btn btn-danger btn-sm">삭제</button></form></td></tr>`)}</tbody></table>`, 'members')
})
admin.post('/members/:id/delete', async (c) => { await c.env.DB.batch([c.env.DB.prepare('UPDATE reservations SET user_id=NULL WHERE user_id=?').bind(c.req.param('id')),c.env.DB.prepare('DELETE FROM users WHERE id=?').bind(c.req.param('id'))]); return c.redirect('/admin/members') })

// ── 기본정보 (한 곳 수정 → 전체 반영) ────────────────────
admin.get('/settings', async (c) => {
  const clinic = c.get('clinic') as any
  const saved = c.req.query('saved')
  const special = c.req.query('special')
  return shell(c, '진료시간·기본정보', html`${saved ? alertBox('저장되었습니다. 전체 페이지에 반영됩니다. 이미 열린 페이지는 새로고침해 주세요.', 'ok') : ''}${special ? alertBox(specialMessage(special), 'ok') : ''}${specialDaysEditor(clinic)}${hoursEditor(clinic)}<h2 class="h3" id="basic-info">병원 기본정보</h2><p class="hint">병원 이름·주소·우편번호·전화·공식 채널 주소(sameAs)를 여기서 고치면 화면(머리글·바닥글·오시는 길)과 검색엔진용 정보(스키마·llms.txt)에 함께 반영됩니다. 저장 후 1분 안에 바뀌며, 비워두고 저장하면 기본값을 사용합니다.</p>
  <form method="post" class="admin-form" data-once>${EDITABLE_KEYS.filter(k => !['hoursNote', 'hoursException'].includes(k.key)).map((k) => { const v = settingDisplayValue(clinic, k.key); const id = 'set-' + k.key.replace(/[^A-Za-z0-9_-]/g, '-'); return html`<div class="field"><label for="${id}">${k.label} <small class="hint">${k.key}</small></label>${k.type === 'list' ? html`<textarea id="${id}" name="${k.key}" rows="${Math.max(4, v.split('\n').length + 1)}" spellcheck="false" autocapitalize="off">${v}</textarea>` : k.type === 'textarea' ? html`<textarea id="${id}" name="${k.key}" rows="3">${v}</textarea>` : html`<input id="${id}" name="${k.key}" value="${v}"${k.key === 'postalCode' ? html` inputmode="numeric" maxlength="5"` : ''}>`}${k.help ? html`<p class="hint">${k.help}</p>` : ''}</div>` })}
  <div class="admin-toolbar"><button type="submit" class="btn btn-primary">저장</button></div></form>`, 'settings')
})
admin.post('/settings', async (c) => {
  const f = await formData(c)
  const entries: Record<string, string> = {}
  if (f.hoursIncluded === '1') {
    const hours = clinicHoursFromForm(f)
    if (!hours) return c.text('요일별 진료시간을 확인해 주세요. 진료일은 시작·종료 시간이 필요하며, 점심시간은 진료시간 안에서 시작·종료를 모두 입력해야 합니다. 뒤로 돌아가 수정해 주세요.', 400)
    entries.hours = JSON.stringify(hours)
  }
  for (const k of EDITABLE_KEYS) if (k.key in f) entries[k.key] = String(f[k.key] ?? '')
  if (Object.entries(entries).some(([key,value]) => !validSetting(key,value))) return c.text('설정값 형식을 확인해 주세요. 우편번호는 숫자 5자리, 채널·프로필 주소는 http/https 로 시작하는 주소(한 줄에 하나), 분석 ID는 정식 ID만 허용합니다. 뒤로 돌아가 수정해 주세요.',400)
  await saveSettings(c.env.DB, entries)
  invalidateClinicCache()
  return c.redirect('/admin/settings?saved=1' + (f.hoursIncluded === '1' ? '#hours' : ''))
})

// ── 임시 진료일·임시 휴진일 (날짜별 예외, site_settings extraOpenDays / extraClosedDays) ──
function specialMessage(code: string | undefined) {
  return ({ open: '임시 진료일로 저장했습니다. 홈페이지에 1분 안에 반영됩니다.', closed: '임시 휴진일로 저장했습니다. 홈페이지에 1분 안에 반영됩니다.', removed: '삭제했습니다. 기본 시간표대로 표시됩니다.' } as Record<string, string>)[code || ''] || '저장했습니다.'
}
admin.post('/settings/special-days', async (c) => {
  const f = await formData(c)
  const action = String(f.action || '')
  const ret = f.return === 'dash' ? '/admin' : '/admin/settings'
  const today = toYmd(kstNow())
  const maxDate = toYmd(new Date(Date.parse(today + 'T00:00:00Z') + 366 * 86400000))
  const date = action === 'today-open' || action === 'today-closed' ? today : String(f.date || '').trim()
  const bad = (msg: string) => c.text(msg + ' 뒤로 돌아가 다시 시도해 주세요.', 400)
  if (!isYmd(date) || date < today || date > maxDate) return bad('날짜를 확인해 주세요. 오늘부터 1년 안의 날짜만 지정할 수 있습니다.')
  const db = c.env.DB
  // 30초 설정 캐시가 아닌 DB 원본을 읽어 다른 기기에서 방금 바꾼 값을 덮어쓰지 않는다.
  const stored = (await db.prepare("SELECT key, value FROM site_settings WHERE key IN ('extraOpenDays','extraClosedDays')").all<{ key: string; value: string }>()).results || []
  const read = <T,>(key: string, parse: (v: string) => T[] | null) => { const v = stored.find(r => r.key === key)?.value; return (v && parse(v)) || [] }
  let open = read('extraOpenDays', parseExtraOpenDays).filter(d => d.date >= today && d.date !== date)
  let closed = read('extraClosedDays', parseExtraClosedDays).filter(d => d.date >= today && d.date !== date)
  const prevOpen = read('extraOpenDays', parseExtraOpenDays).find(d => d.date === date)
  const prevClosed = read('extraClosedDays', parseExtraClosedDays).find(d => d.date === date)
  const note = String(f.note || '').trim().slice(0, 40)
  const kind = action === 'add' ? (f.kind === 'closed' ? 'add-closed' : 'add-open') : action
  let code: 'open' | 'closed' | 'removed'
  if (kind === 'add-open' || kind === 'today-open') {
    const def = defaultExtraHours(c.get('clinic') as any)
    const fromForm = kind === 'add-open' && action === 'add'
    const ls = fromForm ? String(f.lunchStart || '').trim() : '', le = fromForm ? String(f.lunchEnd || '').trim() : ''
    const row = fromForm
      ? { date, open: String(f.open || '').trim(), close: String(f.close || '').trim(), lunch: ls || le ? `${ls}–${le}` : null, note }
      : { date, open: def.open, close: def.close, lunch: def.lunch, note: '' }
    open.push(row); code = 'open'
  } else if (kind === 'add-closed' || kind === 'today-closed') {
    closed.push({ date, note: action === 'add' ? note : '' }); code = 'closed'
  } else if (kind === 'remove-open') {
    if (prevClosed) closed.push(prevClosed)
    code = 'removed'
  } else if (kind === 'remove-closed') {
    if (prevOpen) open.push(prevOpen)
    code = 'removed'
  } else return bad('알 수 없는 요청입니다.')
  if (open.length > MAX_EXTRA_DAYS || closed.length > MAX_EXTRA_DAYS) return bad(`임시 일정은 각각 ${MAX_EXTRA_DAYS}개까지 저장할 수 있습니다.`)
  const openJson = parseExtraOpenDays(JSON.stringify(open)), closedJson = parseExtraClosedDays(JSON.stringify(closed))
  if (!openJson || !closedJson) return bad('시간을 확인해 주세요. 진료 종료는 시작보다 늦어야 하고, 점심시간은 진료시간 안에서 시작·종료를 모두 입력해야 합니다.')
  await saveSettings(db, { extraOpenDays: JSON.stringify(openJson), extraClosedDays: JSON.stringify(closedJson) })
  invalidateClinicCache()
  return c.redirect(`${ret}?special=${code}${ret === '/admin' ? '' : '#special-days'}`)
})

// ── 로컬 조회·동선 통계 (D1) — /admin/stats 하단에 포함 ──────
async function localStatsBody(c: Context<Env>) {
  const db = c.env.DB
  const daily = (await db.prepare("SELECT date(created_at) d, SUM(CASE WHEN is_bot=0 THEN 1 ELSE 0 END) human, SUM(is_bot) bot FROM page_views WHERE created_at > datetime('now','-30 days') GROUP BY d ORDER BY d DESC").all<any>()).results || []
  const top = (await db.prepare("SELECT path, COUNT(*) n FROM page_views WHERE is_bot=0 AND created_at > datetime('now','-30 days') GROUP BY path ORDER BY n DESC LIMIT 30").all<any>()).results || []
  const ents = (await db.prepare("SELECT entity_type, COUNT(*) n FROM page_views WHERE is_bot=0 AND created_at > datetime('now','-30 days') GROUP BY entity_type").all<any>()).results || []
  const scope = c.req.query('scope') === 'preview' ? 'preview' : 'production'
  await cleanupConversions(db)
  const conversions = (await db.prepare("SELECT event, page, location, SUM(count) n FROM conversion_daily WHERE scope=? AND day >= date('now','+9 hours','-29 days') GROUP BY event,page,location ORDER BY n DESC").bind(scope).all<any>()).results || []
  const totals = (await db.prepare("SELECT event, SUM(count) n FROM conversion_daily WHERE scope=? AND day >= date('now','+9 hours','-29 days') GROUP BY event").bind(scope).all<any>()).results || []
  const conversionDays = (await db.prepare("SELECT day, SUM(CASE WHEN event='form_completed' THEN count ELSE 0 END) completed, SUM(CASE WHEN event!='form_completed' THEN count ELSE 0 END) clicks FROM conversion_daily WHERE scope=? AND day >= date('now','+9 hours','-29 days') GROUP BY day ORDER BY day DESC").bind(scope).all<any>()).results || []
  return html`<hr style="margin:36px 0 24px"><h2 class="h3">조회·예약 동선 통계 (최근 30일 · 사이트 자체 집계)</h2><section id="conversion-stats"><h2 class="h3">예약·문의 동선</h2><form method="get" class="admin-toolbar"><label for="conversion-scope">집계 환경</label><select id="conversion-scope" name="scope"><option value="production" ${scope === 'production' ? 'selected' : ''}>운영</option><option value="preview" ${scope === 'preview' ? 'selected' : ''}>미리보기·로컬</option></select><button class="btn btn-primary btn-sm" type="submit">보기</button></form>
  <p class="hint">한국시간 기준 최근 30일 · 현재 ${scope === 'production' ? '운영' : '미리보기·로컬'} 집계. 네이버·전화·카카오는 클릭이며 실제 예약 완료·통화·상담 완료가 아닙니다. 홈페이지 접수 완료도 병원의 예약 확정과 다릅니다. 집계 시작 이전 데이터는 소급하지 않습니다.</p>
  <div class="admin-cards">${Object.entries(eventLabels).map(([key, label]) => html`<div class="admin-card"><span class="n">${totals.find(x => x.event === key)?.n || 0}</span><span class="l">${label}</span></div>`)}</div>
  <p class="hint">동일 화면의 같은 종류·위치 클릭은 1회만 반영(서명 유효기간 30분). 재방문·새로고침은 별도이며 고유 환자 수나 전환율이 아닙니다. 봇 추정·관리자·DNT/GPC 요청은 제외합니다. 스크립트 차단·전송 실패·30분 경과 시 누락될 수 있으며, 자동화 조작을 완전히 차단하는 통계는 아닙니다.</p>
  ${conversions.length ? html`<div class="table-wrap"><table class="admin-table"><caption>페이지·버튼 위치별 행동 집계</caption><thead><tr><th>페이지</th><th>행동</th><th>위치</th><th>건수</th></tr></thead><tbody>${conversions.map(r => html`<tr><td>${r.page}</td><td>${eventLabels[r.event]}</td><td>${locationLabels[r.location]}</td><td>${r.n}</td></tr>`)}</tbody></table></div><details><summary>일별 클릭·접수 보기</summary><table class="admin-table"><thead><tr><th>날짜 (KST)</th><th>클릭</th><th>신청 접수</th></tr></thead><tbody>${conversionDays.map(r => html`<tr><td>${r.day}</td><td>${r.clicks}</td><td>${r.completed}</td></tr>`)}</tbody></table></details>` : html`<p class="alert-ok">이 환경에 집계된 이벤트가 아직 없습니다. 운영과 미리보기 수치는 섞이지 않습니다.</p>`}
  <p class="hint">개별 이벤트 원문 대신 날짜·페이지 분류·위치·종류별 합계만 저장합니다. 이름·전화·증상·폼 선택값·IP·UA·유입 주소·쿼리·사용자 ID는 이 집계에 저장하지 않습니다. 합계는 최근 90일, 중복 방지용 무작위 해시는 최대 30분 유효하며 다음 집계 요청 또는 통계 조회 시 만료분을 정리합니다.</p></section>
  <hr><h2 class="h3">기존 페이지 조회 통계</h2><p class="hint">아래는 기존 조회 통계이며 위의 환경별 전환 집계와 별개입니다. User-Agent로 추정한 봇을 제외한 조회수로, 실제 사람 수를 보장하지 않습니다.</p>
  <div class="admin-cards">${ents.map((e: any) => html`<div class="admin-card"><span class="n">${e.n}</span><span class="l">${e.entity_type || 'page'}</span></div>`)}</div>
  <div class="grid-2" style="margin-top:24px"><section><h2 class="h3">일별</h2><table class="admin-table"><thead><tr><th>날짜</th><th>방문</th><th>봇</th></tr></thead><tbody>${daily.map((d: any) => html`<tr><td>${d.d}</td><td>${d.human}</td><td class="hint">${d.bot}</td></tr>`)}</tbody></table></section>
  <section><h2 class="h3">인기 페이지</h2><table class="admin-table"><thead><tr><th>경로</th><th>조회</th></tr></thead><tbody>${top.map((r: any) => html`<tr><td><a href="${r.path}" target="_blank">${r.path}</a></td><td>${r.n}</td></tr>`)}</tbody></table></section></div>`
}

// ── 비급여 수가 (원장 편집 + 항목별 공개/비공개) ─────────
admin.get('/fees', async (c) => {
  const groups = await loadFeeGroupsForAdmin(c.env.DB)
  const body = html`<p class="hint">진료비를 직접 수정하고 항목별로 <strong>공개/비공개</strong>를 정할 수 있습니다. 비공개 항목은 공개 페이지(<a href="/pricing" target="_blank">/pricing</a>)에서 숨겨지고, 이 화면에서는 계속 편집됩니다. 금액을 비우면 공개 페이지에 '상담 후 안내'로 표시됩니다. 저장 전에는 반영되지 않습니다.</p>
  <div id="f-groups"></div>
  <div class="admin-toolbar" style="margin-top:12px"><button type="button" id="f-addgroup" class="btn btn-outline btn-sm">+ 분류(그룹) 추가</button></div>
  <div class="admin-toolbar" style="margin-top:20px;align-items:center;gap:14px"><button type="button" id="f-save" class="btn btn-primary" data-loading="저장 중…">저장</button><a href="/pricing" target="_blank" class="btn btn-outline">공개 페이지 미리보기 ↗</a><span id="f-status" class="hint"></span></div>
  <script>
  (function(){
    var GROUPS = ${raw(JSON.stringify(groups).replace(/</g, '\\u003c'))};
    var wrap = document.getElementById('f-groups');
    function q(s){ return (s==null?'':String(s)).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;'); }
    function rnd(){ return 'grp-'+Math.random().toString(36).slice(2,8); }
    function itemRow(it){
      var tr = document.createElement('tr');
      if(it.is_published===0) tr.style.opacity='0.5';
      tr.innerHTML =
        '<td><input type="text" data-k="name" value="'+q(it.name)+'" placeholder="항목명" style="width:100%"></td>'+
        '<td><input type="text" inputmode="numeric" data-k="price" value="'+(it.price==null?'':q(it.price))+'" placeholder="숫자(비우면 상담 후 안내)" style="width:130px"></td>'+
        '<td><input type="text" data-k="unit" value="'+q(it.unit)+'" placeholder="단위" style="width:80px"></td>'+
        '<td><input type="text" data-k="note" value="'+q(it.note)+'" placeholder="비고" style="width:100%"></td>'+
        '<td style="text-align:center"><label class="check small" style="justify-content:center"><input type="checkbox" data-k="pub" '+(it.is_published===0?'':'checked')+'> 공개</label></td>'+
        '<td><button type="button" class="btn btn-danger btn-sm rowdel">삭제</button></td>';
      tr.querySelector('[data-k=pub]').addEventListener('change', function(e){ tr.style.opacity = e.target.checked ? '' : '0.5'; });
      tr.querySelector('.rowdel').addEventListener('click', function(){ tr.remove(); });
      return tr;
    }
    function groupBlock(g){
      var box = document.createElement('section'); box.className='admin-form'; box.style.marginBottom='22px';
      box.setAttribute('data-gid', g.id || rnd());
      box.innerHTML =
        '<div class="form-row"><div class="field"><label>분류명</label><input data-k="group" type="text" value="'+q(g.group)+'" placeholder="예: 임플란트"></div>'+
        '<div class="field"><label>분류 설명 (선택)</label><input data-k="desc" type="text" value="'+q(g.desc)+'" placeholder="이 그룹 상단에 표시되는 안내문"></div>'+
        '<div class="field" style="flex:0 0 auto;align-self:flex-end"><button type="button" class="btn btn-outline btn-sm grpdel">그룹 삭제</button></div></div>'+
        '<div class="table-wrap"><table class="admin-table"><thead><tr><th>항목</th><th>금액(원)</th><th>단위</th><th>비고</th><th style="text-align:center">공개</th><th></th></tr></thead><tbody></tbody></table></div>'+
        '<div class="admin-toolbar" style="margin-top:8px"><button type="button" class="btn btn-outline btn-sm addrow">+ 항목 추가</button></div>';
      var tb = box.querySelector('tbody');
      (g.items||[]).forEach(function(it){ tb.appendChild(itemRow(it)); });
      box.querySelector('.addrow').addEventListener('click', function(){ tb.appendChild(itemRow({name:'',price:null,unit:'',note:'',is_published:1})); });
      box.querySelector('.grpdel').addEventListener('click', function(){ if(confirm('이 분류 전체를 삭제할까요?')) box.remove(); });
      return box;
    }
    (GROUPS||[]).forEach(function(g){ wrap.appendChild(groupBlock(g)); });
    document.getElementById('f-addgroup').addEventListener('click', function(){ wrap.appendChild(groupBlock({id:rnd(),group:'새 분류',desc:'',items:[]})); });
    function collect(){
      var groups=[];
      wrap.querySelectorAll('section[data-gid]').forEach(function(box){
        var group = box.querySelector('[data-k=group]').value.trim();
        var desc = box.querySelector('[data-k=desc]').value.trim();
        var items=[];
        box.querySelectorAll('tbody tr').forEach(function(tr){
          var name = tr.querySelector('[data-k=name]').value.trim();
          if(!name) return;
          items.push({
            name: name,
            price: tr.querySelector('[data-k=price]').value.trim(),
            unit: tr.querySelector('[data-k=unit]').value.trim(),
            note: tr.querySelector('[data-k=note]').value.trim(),
            is_published: tr.querySelector('[data-k=pub]').checked ? 1 : 0
          });
        });
        if(group && items.length) groups.push({ id: box.getAttribute('data-gid'), group:group, desc:desc, items:items });
      });
      return { groups: groups };
    }
    document.getElementById('f-save').addEventListener('click', async function(){
      var btn=this, st=document.getElementById('f-status');
      var token=(document.querySelector('meta[name=csrf-token]')||{}).content||'';
      btn.disabled=true; st.textContent='저장 중…';
      try{
        var r = await fetch('/admin/api/fees',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':token},body:JSON.stringify(collect())});
        var j = await r.json().catch(function(){return {}});
        st.textContent = (r.ok && j.ok) ? ('✓ 저장되었습니다 ('+j.count+'개 항목) · 공개 페이지에 즉시 반영') : ('✗ '+(j.error||('저장 실패 ('+r.status+')')));
      }catch(e){ st.textContent='✗ 네트워크 오류'; }
      btn.disabled=false;
    });
  })();
  </script>`
  return shell(c, '비급여 수가', body, 'fees')
})

// 저장 — 전체 교체(delete-all + insert) 단일 트랜잭션(batch)
admin.post('/api/fees', async (c) => {
  if (!c.env.DB) return c.json({ error: 'DB 를 사용할 수 없습니다.' }, 503)
  let body: any
  try { body = await c.req.json() } catch { return c.json({ error: '잘못된 요청입니다.' }, 400) }
  if (!body || !Array.isArray(body.groups) || body.groups.length > 40) return c.json({ error: '수가 분류 형식을 확인해 주세요.' }, 400)
  const groups = body.groups
  const ids = new Set<string>()
  let count = 0
  for (const g of groups) {
    if (!g || typeof g.id !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,79}$/.test(g.id) || ids.has(g.id) ||
      typeof g.group !== 'string' || !g.group.trim() || g.group.length > 100 || typeof g.desc !== 'string' || g.desc.length > 1000 || !Array.isArray(g.items)) return c.json({ error: '분류 이름·고유 ID·설명을 확인해 주세요.' }, 400)
    ids.add(g.id)
    for (const it of g.items) {
      const priceText = String(it?.price ?? '').trim()
      if (!it || typeof it.name !== 'string' || !it.name.trim() || it.name.length > 200 ||
        typeof it.unit !== 'string' || it.unit.length > 40 || typeof it.note !== 'string' || it.note.length > 500 ||
        ![0, 1, true, false].includes(it.is_published) ||
        (priceText !== '' && (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(priceText) || !Number.isSafeInteger(Number(priceText.replace(/,/g, ''))) || Number(priceText.replace(/,/g, '')) > 1e9)) || ++count > 500) return c.json({ error: '항목·금액·공개 여부를 확인해 주세요. 금액은 0 이상의 정수입니다.' }, 400)
    }
  }
  const ins = c.env.DB.prepare(
    'INSERT INTO fees (group_id, group_name, group_desc, name, price, unit, note, is_published, sort_group, sort_order) VALUES (?,?,?,?,?,?,?,?,?,?)',
  )
  const stmts: any[] = [c.env.DB.prepare('DELETE FROM fees')]
  groups.forEach((g: any, gi: number) => {
    const gname = String(g?.group ?? '').trim()
    if (!gname) return
    const gid = (String(g?.id ?? '').trim() || `grp-${gi}`).slice(0, 80)
    const gdesc = g?.desc ? String(g.desc).trim() : null
    const items = Array.isArray(g?.items) ? g.items : []
    items.forEach((it: any, ii: number) => {
      const name = String(it?.name ?? '').trim()
      if (!name) return
      const digits = String(it?.price ?? '').replace(/[^0-9]/g, '')
      const price = digits ? parseInt(digits, 10) : null
      const unit = it?.unit ? String(it.unit).trim() : null
      const note = it?.note ? String(it.note).trim() : null
      const pub = it?.is_published === 0 || it?.is_published === false ? 0 : 1
      stmts.push(ins.bind(gid, gname, gdesc, name, price, unit, note, pub, gi, ii))
    })
  })
  try {
    await c.env.DB.batch(stmts)
    return c.json({ ok: true, count: stmts.length - 1 })
  } catch (e: any) {
    console.error('save fees error', e)
    return c.json({ error: '저장에 실패했습니다.' }, 500)
  }
})

export default admin
