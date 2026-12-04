/* =========================================================
   update.js — 버전 확인 · 자동 업데이트 안내 · PWA 등록
   · version.json 을 주기/포커스 복귀 때 확인
   · 새 버전이면 배너 → 새로고침 (서비스워커 캐시도 갱신)
   · Electron 런처에서도 같은 version.json/data-app-version 을 쓴다
   ========================================================= */
window.EPW = window.EPW || {};
(function (EPW) {
  'use strict';

  const APP_VERSION = (document.body && document.body.dataset.appVersion) || '1.0.0';
  const POLL_MS = 30 * 60 * 1000;
  const state = {
    current: APP_VERSION,
    latest: null,
    available: false,
    checkedAt: null,
    error: null,
    sw: null,
    reloading: false
  };
  let pollTimer = null;
  let banner = null;

  function isHttp() {
    return /^https?:$/.test(location.protocol);
  }

  function setChecked(text) {
    const el = document.getElementById('updateState');
    if (el) el.textContent = text;
  }

  function showBanner(version, notes) {
    banner = banner || document.getElementById('updateBanner');
    if (!banner) return;
    state.available = true;
    state.latest = version;
    const v = document.getElementById('updateVersion');
    if (v) v.textContent = version;
    if (notes) banner.title = notes;
    banner.classList.add('show');
  }

  function hideBanner() {
    if (banner) banner.classList.remove('show');
  }

  async function check(manual) {
    if (manual) setChecked('확인 중…');
    if (!isHttp()) {
      state.checkedAt = new Date();
      setChecked('파일로 열어서 자동 확인은 꺼져 있어요');
      return { skipped: true, reason: 'file' };
    }
    if (navigator.onLine === false) {
      setChecked('오프라인 — 나중에 다시 확인할게요');
      return { skipped: true, reason: 'offline' };
    }
    try {
      const res = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      state.latest = data.version || null;
      state.checkedAt = new Date();
      state.error = null;
      if (data.version && data.version !== APP_VERSION) {
        showBanner(data.version, data.notes || '');
        setChecked('새 버전 ' + data.version + ' 발견');
      } else {
        state.available = false;
        hideBanner();
        setChecked('최신 버전 (' + APP_VERSION + ')');
      }
      return data;
    } catch (e) {
      state.error = e;
      setChecked('확인 실패 — 오프라인이거나 version.json 이 없어요');
      return { error: String(e.message || e) };
    }
  }

  async function hardReload() {
    if (state.reloading) return;
    state.reloading = true;
    try {
      if (navigator.serviceWorker) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.update().catch(() => {})));
        if (window.caches && caches.keys) {
          const keys = await caches.keys();
          await Promise.all(keys.filter((k) => k.indexOf('exam-prep-widget') === 0).map((k) => caches.delete(k)));
        }
      }
    } catch (e) {}
    location.reload();
  }

  async function registerSW() {
    if (!('serviceWorker' in navigator) || !isHttp()) return null;
    // 첫 설치 때는 controllerchange 로 새로고침하지 않는다(입력 중 새로고침 방지)
    const hadController = !!navigator.serviceWorker.controller;
    try {
      const reg = await navigator.serviceWorker.register('sw.js', { scope: './' });
      state.sw = reg;
      reg.addEventListener('updatefound', () => {
        const sw = reg.installing;
        if (!sw) return;
        sw.addEventListener('statechange', () => {
          if (sw.state === 'installed' && navigator.serviceWorker.controller) {
            showBanner((state.latest || '새 버전'), '새 파일을 받았어요. 새로고침하면 적용됩니다.');
          }
        });
      });
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController || state.reloading) return;
        state.reloading = true;
        location.reload();
      });
      return reg;
    } catch (e) {
      state.error = e;
      return null;
    }
  }

  function bind() {
    banner = document.getElementById('updateBanner');
    const reloadBtn = document.getElementById('btnReloadApp');
    const dismiss = document.getElementById('btnDismissUpdate');
    if (reloadBtn) reloadBtn.addEventListener('click', hardReload);
    if (dismiss) dismiss.addEventListener('click', hideBanner);

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') check(false);
    });
    window.addEventListener('online', () => check(false));
    window.addEventListener('focus', () => {
      if (!state.checkedAt || Date.now() - state.checkedAt.getTime() > 5 * 60 * 1000) check(false);
    });

    pollTimer = setInterval(() => check(false), POLL_MS);

    const manualBtn = document.getElementById('btnCheckUpdate');
    if (manualBtn) manualBtn.addEventListener('click', () => check(true));
  }

  async function init() {
    bind();
    await check(false);
    await registerSW();
  }

  /* Electron / 런처에서 쓸 수 있는 최소 API */
  window.ExamPrep = {
    version: APP_VERSION,
    platform: /Electron/i.test(navigator.userAgent) ? 'electron' : 'web',
    getState: () => EPW.Store.state,
    setState: (s) => EPW.Store.replaceState(s),
    checkUpdate: () => check(true),
    reload: hardReload
  };

  EPW.Update = {
    state,
    check,
    init,
    hardReload,
    version: APP_VERSION,
    stopPolling: () => clearInterval(pollTimer)
  };
})(window.EPW);
