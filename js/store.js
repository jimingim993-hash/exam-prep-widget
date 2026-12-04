/* =========================================================
   store.js — 상태 · 저장(localStorage) · 백업 · 병합
   모든 키는 exam_prep_widget_v1_ 접두사만 사용한다.
   ========================================================= */
window.EPW = window.EPW || {};
(function (EPW) {
  'use strict';

  const NS = 'exam_prep_widget_v1_';
  const KEYS = {
    state: NS + 'state',
    prev: NS + 'state_prev',
    settings: NS + 'settings',
    backup: NS + 'last_backup_at',
    sync: NS + 'sync',
    syncBox: NS + 'syncbox_',
    update: NS + 'seen_version'
  };

  const COLORS = ['#2f6b57', '#5b7fa6', '#a2704a', '#7a6a9c', '#4a8a7c', '#9a6b52', '#6f7f4e'];

  const uid = (() => {
    let n = 0;
    return (prefix) => {
      n += 1;
      const rnd = Math.random().toString(36).slice(2, 8);
      return (prefix || 'id') + '_' + Date.now().toString(36) + n.toString(36) + rnd;
    };
  })();

  const now = () => new Date().toISOString();

  /* ---------------- 상태 기본값 ---------------- */
  function emptyState() {
    return {
      v: 1,
      createdAt: now(),
      updatedAt: now(),
      examDate: null,
      subjects: [],
      trash: {},
      ui: {
        activeSubjectId: null,
        mode: 'card',
        starOnly: false,
        roundFilter: 'all',
        query: '',
        collapsed: {},
        showAnswers: false
      }
    };
  }

  function exampleSubject() {
    const t = now();
    return {
      id: 'subj_example',
      name: '[예시] 심리학 개론 1장',
      color: COLORS[1],
      example: true,
      createdAt: t,
      updatedAt: t,
      units: [
        {
          id: 'unit_example_1',
          title: '1. 심리학이란',
          createdAt: t,
          updatedAt: t,
          items: [
            {
              id: 'item_example_1',
              term: '심리학',
              body: '인간의 행동과 정신 과정을 과학적으로 연구하는 학문',
              keywords: ['행동', '정신 과정'],
              rounds: [true, false, false],
              star: false,
              memo: '',
              createdAt: t,
              updatedAt: t
            },
            {
              id: 'item_example_2',
              term: '구조주의',
              body: '빌헬름 분트가 창시한 관점으로, 의식의 구조를 분석하려 했다',
              keywords: ['구조'],
              rounds: [false, false, false],
              star: false,
              memo: '',
              createdAt: t,
              updatedAt: t
            },
            {
              id: 'item_example_3',
              term: '행동주의',
              body: '관찰할 수 있는 행동만을 연구 대상으로 삼는 접근',
              keywords: ['행동'],
              rounds: [false, false, false],
              star: true,
              memo: '',
              createdAt: t,
              updatedAt: t
            },
            {
              id: 'item_example_4',
              term: '인지주의',
              body: '주의·기억·사고 같은 정보 처리 과정에 주목한다',
              keywords: ['정보 처리'],
              rounds: [false, false, false],
              star: false,
              memo: '',
              createdAt: t,
              updatedAt: t
            }
          ]
        }
      ]
    };
  }

  /* ---------------- 정규화 ---------------- */
  function normalizeItem(it, t) {
    const rounds = Array.isArray(it.rounds) ? it.rounds.slice(0, 3).map(Boolean) : [false, false, false];
    while (rounds.length < 3) rounds.push(false);
    return {
      id: it.id || uid('item'),
      term: typeof it.term === 'string' ? it.term : '',
      body: typeof it.body === 'string' ? it.body : '',
      keywords: Array.isArray(it.keywords) ? it.keywords.filter((k) => typeof k === 'string' && k) : [],
      rounds,
      star: !!it.star,
      memo: typeof it.memo === 'string' ? it.memo : '',
      createdAt: it.createdAt || t,
      updatedAt: it.updatedAt || it.createdAt || t
    };
  }

  function normalizeUnit(u, t) {
    return {
      id: u.id || uid('unit'),
      title: typeof u.title === 'string' && u.title.trim() ? u.title : '정리',
      createdAt: u.createdAt || t,
      updatedAt: u.updatedAt || u.createdAt || t,
      items: Array.isArray(u.items) ? u.items.map((it) => normalizeItem(it, t)) : []
    };
  }

  function normalizeSubject(s, t, idx) {
    return {
      id: s.id || uid('subj'),
      name: typeof s.name === 'string' && s.name.trim() ? s.name : '새 과목',
      color: s.color || COLORS[idx % COLORS.length],
      example: !!s.example,
      createdAt: s.createdAt || t,
      updatedAt: s.updatedAt || s.createdAt || t,
      units: Array.isArray(s.units) ? s.units.map((u) => normalizeUnit(u, t)) : []
    };
  }

  function normalizeState(raw) {
    const base = emptyState();
    if (!raw || typeof raw !== 'object') return base;
    const t = now();
    const s = Object.assign(base, raw);
    s.v = 1;
    s.subjects = Array.isArray(raw.subjects) ? raw.subjects.map((x, i) => normalizeSubject(x, t, i)) : [];
    s.trash = raw.trash && typeof raw.trash === 'object' ? raw.trash : {};
    s.ui = Object.assign(base.ui, raw.ui || {});
    if (!s.ui.activeSubjectId || !s.subjects.some((x) => x.id === s.ui.activeSubjectId)) {
      s.ui.activeSubjectId = s.subjects[0] ? s.subjects[0].id : null;
    }
    return s;
  }

  /* ---------------- 저장 / 불러오기 ---------------- */
  let state = null;
  let lastSaveError = null;

  function load() {
    let raw = null;
    try {
      raw = JSON.parse(localStorage.getItem(KEYS.state) || 'null');
    } catch (e) {
      raw = null;
    }
    if (!raw) {
      state = emptyState();
      state.subjects.push(exampleSubject());
      state.ui.activeSubjectId = 'subj_example';
      save({ quiet: true });
      return { fresh: true };
    }
    state = normalizeState(raw);
    return { fresh: false };
  }

  function save(opts) {
    const o = opts || {};
    state.updatedAt = now();
    try {
      localStorage.setItem(KEYS.state, JSON.stringify(state));
      lastSaveError = null;
      document.dispatchEvent(new CustomEvent('epw:state-saved'));
      if (!o.quiet) document.dispatchEvent(new CustomEvent('epw:state-changed'));
      return true;
    } catch (e) {
      lastSaveError = e;
      document.dispatchEvent(new CustomEvent('epw:save-error', { detail: e }));
      return false;
    }
  }

  function touch(entity) {
    if (entity) entity.updatedAt = now();
    state.updatedAt = now();
  }

  /* ---------------- 조회 ---------------- */
  function getSubject(id) {
    return state.subjects.find((s) => s.id === (id || state.ui.activeSubjectId)) || null;
  }
  function getUnit(subjectId, unitId) {
    const s = getSubject(subjectId);
    return s ? s.units.find((u) => u.id === unitId) || null : null;
  }
  function getItem(subjectId, itemId) {
    const s = getSubject(subjectId);
    if (!s) return null;
    for (const u of s.units) {
      const it = u.items.find((x) => x.id === itemId);
      if (it) return { subject: s, unit: u, item: it };
    }
    return null;
  }

  /* ---------------- 과목 / 단원 / 항목 ---------------- */
  function newSubject(name) {
    const idx = state.subjects.length;
    const s = {
      id: uid('subj'),
      name: name || '새 과목 ' + (idx + 1),
      color: COLORS[idx % COLORS.length],
      example: false,
      createdAt: now(),
      updatedAt: now(),
      units: []
    };
    state.subjects.push(s);
    state.ui.activeSubjectId = s.id;
    return s;
  }

  function removeSubject(id) {
    const idx = state.subjects.findIndex((s) => s.id === id);
    if (idx < 0) return false;
    const [removed] = state.subjects.splice(idx, 1);
    removed.trashAt = now();
    grabIds(removed).forEach((x) => (state.trash[x] = removed.trashAt));
    if (state.ui.activeSubjectId === id) {
      state.ui.activeSubjectId = state.subjects[0] ? state.subjects[0].id : null;
    }
    return true;
  }

  function removeUnit(subjectId, unitId) {
    const s = getSubject(subjectId);
    if (!s) return false;
    const i = s.units.findIndex((u) => u.id === unitId);
    if (i < 0) return false;
    const [removed] = s.units.splice(i, 1);
    const ts = now();
    grabIds(removed).forEach((x) => (state.trash[x] = ts));
    touch(s);
    return true;
  }

  function removeItem(subjectId, unitId, itemId) {
    const u = getUnit(subjectId, unitId);
    if (!u) return false;
    const i = u.items.findIndex((x) => x.id === itemId);
    if (i < 0) return false;
    u.items.splice(i, 1);
    state.trash[itemId] = now();
    touch(u);
    touch(getSubject(subjectId));
    return true;
  }

  function grabIds(entity) {
    const ids = [entity.id];
    (entity.units || []).forEach((u) => {
      ids.push(u.id);
      (u.items || []).forEach((it) => ids.push(it.id));
    });
    (entity.items || []).forEach((it) => ids.push(it.id));
    return ids;
  }

  function clearTrash() {
    const cutoff = Date.now() - 1000 * 60 * 60 * 24 * 60;
    Object.keys(state.trash).forEach((k) => {
      const ts = Date.parse(state.trash[k]);
      if (!ts || ts < cutoff) delete state.trash[k];
    });
  }

  /* ---------------- 진행률 ---------------- */
  function subjectProgress(subject) {
    const res = { total: 0, r1: 0, r2: 0, r3: 0, stars: 0, units: subject ? subject.units.length : 0, percent: 0 };
    if (!subject) return res;
    subject.units.forEach((u) =>
      u.items.forEach((it) => {
        res.total += 1;
        if (it.rounds[0]) res.r1 += 1;
        if (it.rounds[1]) res.r2 += 1;
        if (it.rounds[2]) res.r3 += 1;
        if (it.star) res.stars += 1;
      })
    );
    const done = res.r1 + res.r2 + res.r3;
    res.percent = res.total ? Math.round((done / (res.total * 3)) * 100) : 0;
    return res;
  }

  function dday() {
    if (!state.examDate) return { set: false, label: 'D-day 설정', tone: '' };
    const d = new Date(state.examDate + 'T00:00:00');
    if (isNaN(d.getTime())) return { set: false, label: 'D-day 설정', tone: '' };
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const diff = Math.round((d - today) / 86400000);
    let label;
    if (diff === 0) label = 'D-day';
    else if (diff > 0) label = 'D-' + diff;
    else label = 'D+' + Math.abs(diff);
    return { set: true, diff, label, tone: diff <= 3 && diff >= 0 ? 'urgent' : diff <= 10 ? 'due' : '' };
  }

  /* ---------------- 백업 ---------------- */
  function exportPayload() {
    return {
      app: 'exam-prep-widget',
      version: 1,
      appVersion: (document.body && document.body.dataset.appVersion) || '1.0.0',
      exportedAt: now(),
      state: JSON.parse(JSON.stringify(state))
    };
  }

  function exportFileName() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return (
      '시험정리노트-백업-' +
      d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) +
      '.json'
    );
  }

  function importPayload(text) {
    let data;
    try {
      // .txt 로 바뀐 백업은 전송·저장 과정에서 BOM 이 붙을 수 있어 먼저 떼어낸다
      data = JSON.parse(String(text || '').replace(/^\uFEFF/, ''));
    } catch (e) {
      return { ok: false, error: '백업 파일(.json·.txt)을 읽을 수 없어요. 파일이 깨졌거나 다른 형식입니다.' };
    }
    const raw = data && data.state ? data.state : data;
    if (!raw || !Array.isArray(raw.subjects)) {
      return { ok: false, error: '이 앱의 백업 파일이 아니에요. (subjects 목록이 없습니다)' };
    }
    try {
      localStorage.setItem(KEYS.prev, localStorage.getItem(KEYS.state) || '');
      localStorage.setItem(NS + 'prev_at', now());
    } catch (e) {}
    state = normalizeState(raw);
    save({ quiet: true });
    return { ok: true, subjects: state.subjects.length };
  }

  function hasUndo() {
    try {
      return !!localStorage.getItem(KEYS.prev);
    } catch (e) {
      return false;
    }
  }

  function undoImport() {
    try {
      const prev = localStorage.getItem(KEYS.prev);
      if (!prev) return false;
      state = normalizeState(JSON.parse(prev));
      save({ quiet: true });
      localStorage.removeItem(KEYS.prev);
      return true;
    } catch (e) {
      return false;
    }
  }

  function undoTime() {
    try {
      return localStorage.getItem(NS + 'prev_at') || '';
    } catch (e) {
      return '';
    }
  }

  /* ---------------- 동기화 병합 ---------------- */
  function mergeStates(local, remote) {
    const out = normalizeState(JSON.parse(JSON.stringify(local)));
    const r = normalizeState(JSON.parse(JSON.stringify(remote)));

    // 삭제 표시는 늦은 쪽을 따른다
    out.trash = Object.assign({}, out.trash);
    Object.entries(r.trash || {}).forEach(([id, ts]) => {
      if (!out.trash[id] || Date.parse(ts) > Date.parse(out.trash[id])) out.trash[id] = ts;
    });

    if (r.examDate !== undefined) {
      const rt = r.updatedAt ? Date.parse(r.updatedAt) : 0;
      const lt = out.updatedAt ? Date.parse(out.updatedAt) : 0;
      if (r.examDate && (rt > lt || !out.examDate)) out.examDate = r.examDate;
    }

    const index = new Map(out.subjects.map((s) => [s.id, s]));

    r.subjects.forEach((rs) => {
      const ls = index.get(rs.id);
      if (!ls) {
        out.subjects.push(rs);
        index.set(rs.id, rs);
        return;
      }
      if (Date.parse(rs.updatedAt) > Date.parse(ls.updatedAt)) {
        ls.name = rs.name;
        ls.color = rs.color;
        ls.example = rs.example;
        ls.updatedAt = rs.updatedAt;
      }
      // 단원
      const uIndex = new Map(ls.units.map((u) => [u.id, u]));
      rs.units.forEach((ru) => {
        const lu = uIndex.get(ru.id);
        if (!lu) {
          ls.units.push(ru);
          uIndex.set(ru.id, ru);
          return;
        }
        if (Date.parse(ru.updatedAt) > Date.parse(lu.updatedAt)) {
          lu.title = ru.title;
          lu.updatedAt = ru.updatedAt;
        }
        const iIndex = new Map(lu.items.map((it) => [it.id, it]));
        ru.items.forEach((ri) => {
          const li = iIndex.get(ri.id);
          if (!li) {
            lu.items.push(ri);
            iIndex.set(ri.id, ri);
          } else if (Date.parse(ri.updatedAt) > Date.parse(li.updatedAt)) {
            Object.assign(li, ri);
          }
        });
        // 삭제된 항목 제거
        lu.items = lu.items.filter((it) => {
          const ts = out.trash[it.id];
          return !(ts && Date.parse(ts) >= Date.parse(it.updatedAt));
        });
      });
      ls.units = ls.units.filter((u) => {
        const ts = out.trash[u.id];
        return !(ts && Date.parse(ts) >= Date.parse(u.updatedAt));
      });
    });

    out.subjects = out.subjects.filter((s) => {
      const ts = out.trash[s.id];
      if (ts && Date.parse(ts) >= Date.parse(s.updatedAt)) return false;
      s.units.forEach((u) => (u.items = u.items.filter((it) => {
        const t2 = out.trash[it.id];
        return !(t2 && Date.parse(t2) >= Date.parse(it.updatedAt));
      })));
      return true;
    });

    out.updatedAt = new Date(Math.max(Date.parse(out.updatedAt) || 0, Date.parse(r.updatedAt) || 0)).toISOString();
    clearTrashIn(out);
    return out;
  }

  function clearTrashIn(s) {
    const cutoff = Date.now() - 1000 * 60 * 60 * 24 * 60;
    Object.keys(s.trash || {}).forEach((k) => {
      const ts = Date.parse(s.trash[k]);
      if (!ts || ts < cutoff) delete s.trash[k];
    });
  }

  function replaceState(next) {
    state = normalizeState(next);
    if (!state.ui.activeSubjectId && state.subjects[0]) state.ui.activeSubjectId = state.subjects[0].id;
    save({ quiet: true });
  }

  function storageSize() {
    try {
      const raw = localStorage.getItem(KEYS.state) || '';
      return new Blob([raw]).size;
    } catch (e) {
      return 0;
    }
  }

  function clearAll() {
    try {
      Object.keys(localStorage)
        .filter((k) => k.indexOf(NS) === 0)
        .forEach((k) => localStorage.removeItem(k));
    } catch (e) {}
    state = emptyState();
    state.subjects.push(exampleSubject());
    state.ui.activeSubjectId = 'subj_example';
    save({ quiet: true });
  }

  function clearExample() {
    const before = state.subjects.length;
    state.subjects = state.subjects.filter((s) => !s.example);
    if (!state.subjects.some((s) => s.id === state.ui.activeSubjectId)) {
      state.ui.activeSubjectId = state.subjects[0] ? state.subjects[0].id : null;
    }
    return before !== state.subjects.length;
  }

  EPW.Store = {
    NS,
    KEYS,
    COLORS,
    uid,
    now,
    get state() {
      return state;
    },
    load,
    save,
    touch,
    getSubject,
    getUnit,
    getItem,
    newSubject,
    removeSubject,
    removeUnit,
    removeItem,
    subjectProgress,
    dday,
    exportPayload,
    exportFileName,
    importPayload,
    hasUndo,
    undoImport,
    undoTime,
    mergeStates,
    replaceState,
    storageSize,
    clearAll,
    clearExample,
    exampleSubject,
    emptyState,
    normalizeState,
    lastSaveError: () => lastSaveError
  };
})(window.EPW);
