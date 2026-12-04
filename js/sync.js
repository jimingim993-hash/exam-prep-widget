/* =========================================================
   sync.js — 내 기기끼리만 동기화 (코드 단위 격리)
   · 코드: 24자 랜덤(하이픈 포함 6-4-4-4-4-4), 남의 데이터와 섞이지 않음
   · 저장소 어댑터: local(시뮬레이션) / remote(승인된 원격 저장소용 자리)
   · 올리고 받을 때 AES-GCM 암호화(가능한 브라우저에서)
   ========================================================= */
window.EPW = window.EPW || {};
(function (EPW) {
  'use strict';

  const NS = 'exam_prep_widget_v1_';
  const SKEY = NS + 'sync';
  const BOX = NS + 'syncbox_';
  const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const SALT = 'exam_prep_widget_v1_sync_salt';

  let conf = {
    code: null,
    auto: true,
    adapter: 'local',
    lastSyncAt: null,
    lastError: null,
    deviceId: null,
    deviceName: ''
  };

  function deviceName() {
    const ua = navigator.userAgent || '';
    if (/Android/i.test(ua)) return '안드로이드 폰';
    if (/iPhone|iPad|iPod/i.test(ua)) return '아이폰';
    if (/Windows/i.test(ua)) return '윈도우 PC';
    if (/Macintosh/i.test(ua)) return '맥';
    return '이 기기';
  }

  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(SKEY) || 'null');
      if (raw && typeof raw === 'object') conf = Object.assign(conf, raw);
    } catch (e) {}
    if (!conf.deviceId) conf.deviceId = EPW.Store.uid('dev');
    if (!conf.deviceName) conf.deviceName = deviceName();
    persist();
    return conf;
  }

  function persist() {
    try {
      localStorage.setItem(SKEY, JSON.stringify(conf));
    } catch (e) {}
  }

  function randomCode() {
    const bytes = new Uint8Array(24);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    let s = '';
    for (let i = 0; i < 24; i += 1) s += ALPHABET[bytes[i] % ALPHABET.length];
    return s.match(/.{1,4}/g).join('-');
  }

  function normalizeCode(input) {
    const raw = String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (raw.length !== 24) return null;
    for (const ch of raw) if (ALPHABET.indexOf(ch) < 0) return null;
    return raw.match(/.{1,4}/g).join('-');
  }

  /* ---------------- 암호화 ---------------- */
  function hasCrypto() {
    return !!(window.crypto && crypto.subtle && crypto.subtle.importKey);
  }

  async function deriveKey(code) {
    const enc = new TextEncoder();
    const base = await crypto.subtle.importKey('raw', enc.encode(code), { name: 'PBKDF2' }, false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: enc.encode(SALT), iterations: 120000, hash: 'SHA-256' },
      base,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  function b64(buf) {
    const bytes = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i += 1) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  }

  function unb64(str) {
    const bin = atob(str);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  async function seal(obj, code) {
    const json = JSON.stringify(obj);
    if (!hasCrypto()) return { enc: false, body: json };
    const key = await deriveKey(code);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, new TextEncoder().encode(json));
    return { enc: true, iv: b64(iv), body: b64(cipher) };
  }

  async function open(box, code) {
    if (!box) return null;
    if (!box.enc) return JSON.parse(box.body);
    if (!hasCrypto()) throw new Error('이 브라우저에서는 암호를 풀 수 없어요.');
    const key = await deriveKey(code);
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: unb64(box.iv) },
      key,
      unb64(box.body)
    );
    return JSON.parse(new TextDecoder().decode(plain));
  }

  /* ---------------- 어댑터 ---------------- */
  const adapters = {
    local: {
      label: '이 브라우저 안 저장소(시뮬레이션)',
      available: true,
      async put(code, box) {
        localStorage.setItem(BOX + code, JSON.stringify({ box: box, at: new Date().toISOString() }));
      },
      async get(code) {
        const raw = localStorage.getItem(BOX + code);
        if (!raw) return null;
        try {
          return JSON.parse(raw).box;
        } catch (e) {
          return null;
        }
      },
      async info(code) {
        const raw = localStorage.getItem(BOX + code);
        return raw ? JSON.parse(raw).at : null;
      }
    },
    remote: {
      label: '승인된 원격 저장소',
      available: false,
      endpoint: '',
      async put() {
        throw new Error('원격 저장소가 아직 연결되지 않았어요. (배포 승인 후 연결됩니다)');
      },
      async get() {
        return null;
      },
      async info() {
        return null;
      }
    }
  };

  function adapter() {
    return adapters[conf.adapter] || adapters.local;
  }

  /* ---------------- 동작 ---------------- */
  async function createCode() {
    const code = randomCode();
    conf.code = code;
    conf.lastSyncAt = null;
    conf.lastError = null;
    persist();
    await push();
    return code;
  }

  function connect(code) {
    const norm = normalizeCode(code);
    if (!norm) throw new Error('코드 형식이 맞지 않아요. 24자리 코드(XXXX-XXXX-XXXX-XXXX-XXXX-XXXX)를 넣어 주세요.');
    conf.code = norm;
    conf.lastError = null;
    persist();
    return norm;
  }

  function disconnect() {
    conf.code = null;
    conf.lastSyncAt = null;
    conf.lastError = null;
    persist();
  }

  function payload() {
    return {
      app: 'exam-prep-widget',
      schema: 1,
      codeHint: conf.code ? conf.code.slice(-4) : '',
      deviceId: conf.deviceId,
      deviceName: conf.deviceName,
      savedAt: new Date().toISOString(),
      state: EPW.Store.state
    };
  }

  async function push() {
    if (!conf.code) throw new Error('동기화 코드가 없어요.');
    const a = adapter();
    const box = await seal(payload(), conf.code);
    await a.put(conf.code, box);
    conf.lastSyncAt = new Date().toISOString();
    conf.lastError = null;
    persist();
    return true;
  }

  async function pull() {
    if (!conf.code) throw new Error('동기화 코드가 없어요.');
    const a = adapter();
    const box = await a.get(conf.code);
    if (!box) return { applied: false, reason: 'empty' };
    const remote = await open(box, conf.code);
    if (!remote || !remote.state) return { applied: false, reason: 'empty' };
    const merged = EPW.Store.mergeStates(EPW.Store.state, remote.state);
    EPW.Store.replaceState(merged);
    conf.lastSyncAt = new Date().toISOString();
    conf.lastError = null;
    persist();
    return { applied: true, device: remote.deviceName || '다른 기기', savedAt: remote.savedAt };
  }

  async function syncNow() {
    if (!conf.code) throw new Error('동기화 코드가 없어요.');
    const res = await pull();
    await push();
    return res;
  }

  function status() {
    return {
      connected: !!conf.code,
      code: conf.code,
      auto: !!conf.auto,
      lastSyncAt: conf.lastSyncAt,
      lastError: conf.lastError,
      adapter: adapter().label,
      adapterKey: conf.adapter,
      deviceName: conf.deviceName
    };
  }

  function setAuto(v) {
    conf.auto = !!v;
    persist();
  }

  function setAdapter(name) {
    if (adapters[name]) {
      conf.adapter = name;
      persist();
    }
  }

  EPW.Sync = {
    load,
    normalizeCode,
    createCode,
    connect,
    disconnect,
    push,
    pull,
    syncNow,
    status,
    setAuto,
    setAdapter,
    hasCrypto,
    adapters,
    get conf() {
      return conf;
    }
  };
})(window.EPW);
