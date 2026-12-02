/* 서울도담치과 외국어판 — 모바일 메뉴 열고 닫기, 머리글 스크롤 상태 (의존성 없음) */
(function () {
  'use strict';
  var d = document, w = window;
  var header = d.getElementById('site-header');
  function onScroll() { if (header) header.classList.toggle('scrolled', (w.scrollY || d.documentElement.scrollTop) > 24); }
  w.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
  var toggle = d.getElementById('menu-toggle'), nav = d.getElementById('mobile-nav');
  if (!toggle || !nav) return;
  var outside = Array.prototype.slice.call(d.querySelectorAll('#main, .site-footer, .mobile-action-bar'));
  function setMenu(open, focusBack) {
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? toggle.getAttribute('data-close-label') : toggle.getAttribute('data-open-label'));
    nav.hidden = !open;
    d.body.classList.toggle('menu-open', open);
    outside.forEach(function (el) { el.inert = open; });
    if (!open && focusBack) toggle.focus();
  }
  toggle.addEventListener('click', function () { setMenu(toggle.getAttribute('aria-expanded') !== 'true', false); });
  nav.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('a')) setMenu(false, false); });
  d.addEventListener('keydown', function (e) { if (e.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') { e.preventDefault(); setMenu(false, true); } });
  w.addEventListener('resize', function () { if (w.innerWidth > 1000 && !nav.hidden) setMenu(false, false); });
})();
