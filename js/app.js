/* =========================================================
   app.js — 화면 · 동작
   ========================================================= */
window.EPW = window.EPW || {};
(function (EPW) {
  'use strict';

  const S = EPW.Store;
  const P = EPW.Parser;
  const esc = EPW.Parser.escapeHtml;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.prototype.slice.call((root || document).querySelectorAll(sel));

  const ui = {
    query: '',
    blanks: Object.create(null),
    status: Object.create(null),
    renamingSubject: false,
    renamingUnit: null,
    editing: null, // {mode:'edit'|'new', subjectId, unitId, itemId}
    mat: { tab: 'file', files: [], parsed: null, parseTimer: null, busy: 0 },
    print: { mode: 'card', scope: 'current', starOnly: false, memo: false, rounds: false },
    pdfBusy: false
  };

  /* ---------------- 공통 ---------------- */
  function toast(msg, kind, action) {
    const wrap = $('#toastWrap');
    if (!wrap) return;
    const el = document.createElement('div');
    el.className = 'toast ' + (kind || '');
    el.innerHTML = '<span>' + esc(msg) + '</span>';
    if (action) {
      const b = document.createElement('button');
      b.textContent = action.label;
      b.addEventListener('click', () => {
        action.fn();
        el.remove();
      });
      el.appendChild(b);
    }
    wrap.appendChild(el);
    setTimeout(() => {
      el.style.transition = 'opacity .25s ease';
      el.style.opacity = '0';
      setTimeout(() => el.remove(), 260);
    }, action ? 6000 : 3200);
  }

  function openModal(id) {
    const m = document.getElementById(id);
    if (!m) return;
    m.classList.add('open');
    m.setAttribute('aria-hidden', 'false');
    const focusable = m.querySelector('input,textarea,select,button:not([data-close])');
    if (focusable && window.matchMedia('(min-width: 721px)').matches) {
      setTimeout(() => focusable.focus({ preventScroll: true }), 30);
    }
  }

  function closeModal(id) {
    const m = typeof id === 'string' ? document.getElementById(id) : id;
    if (!m) return;
    m.classList.remove('open');
    m.setAttribute('aria-hidden', 'true');
  }

  function closeAllModals() {
    $$('.modal.open').forEach((m) => closeModal(m));
  }

  let confirmResolve = null;
  function confirmDialog(title, message, okLabel, danger) {
    $('#confirmTitle').textContent = title || '확인';
    $('#confirmMsg').textContent = message || '';
    const yes = $('#btnConfirmYes');
    yes.textContent = okLabel || '확인';
    yes.className = 'btn ' + (danger ? 'danger' : 'primary');
    openModal('modalConfirm');
    return new Promise((resolve) => {
      confirmResolve = resolve;
    });
  }

  function settleConfirm(v) {
    closeModal('modalConfirm');
    if (confirmResolve) {
      confirmResolve(v);
      confirmResolve = null;
    }
  }

  function download(filename, text, mime) {
    const blob = new Blob([text], { type: mime || 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
      a.remove();
    }, 1500);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0';
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try {
        ok = document.execCommand('copy');
      } catch (err) {}
      ta.remove();
      return ok;
    }
  }

  function fmtSize(bytes) {
    if (!bytes) return '0 KB';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / 1024 / 1024).toFixed(2) + ' MB';
  }

  function fmtWhen(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    const p = (n) => String(n).padStart(2, '0');
    return d.getMonth() + 1 + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  /* ---------------- 렌더 ---------------- */
  function renderAll() {
    renderSidebar();
    renderHero();
    renderToolbar();
    renderUnits();
    renderDday();
    renderMobileNav();
    renderSideFoot();
  }

  function renderSidebar() {
    const list = $('#subjectList');
    const st = S.state;
    if (!st.subjects.length) {
      list.innerHTML = '<li style="padding:8px 4px;font-size:12.5px;color:var(--muted)">아직 과목이 없어요.<br />‘＋ 자료 추가’로 시작하세요.</li>';
      return;
    }
    list.innerHTML = st.subjects
      .map((s) => {
        const p = S.subjectProgress(s);
        return (
          '<li>' +
          '<button class="subject-card ' + (s.id === st.ui.activeSubjectId ? 'active' : '') + '" data-act="select-subject" data-id="' + s.id + '">' +
          '<span class="sc-top"><span class="swatch" style="background:' + s.color + '"></span>' +
          '<span class="sc-name">' + esc(s.name) + '</span>' +
          (p.stars ? '<span class="sc-badge">★' + p.stars + '</span>' : '') +
          '</span>' +
          '<span class="sc-meta"><span class="mini-bar"><i style="width:' + p.percent + '%"></i></span><span>' + p.percent + '%</span></span>' +
          '</button></li>'
        );
      })
      .join('');
  }

  function renderSideFoot() {
    const foot = $('#sideFoot');
    if (!foot) return;
    const total = S.state.subjects.reduce((n, s) => n + s.units.reduce((m, u) => m + u.items.length, 0), 0);
    foot.innerHTML =
      '<b>서버 전송 0%</b> · 카드 ' + total + '장<br />' +
      '이 브라우저 localStorage에만 저장됩니다.';
  }

  function renderDday() {
    const chip = $('#ddayChip');
    const d = S.dday();
    chip.textContent = d.label;
    chip.className = 'chip chip-dday ' + (d.tone || '');
    chip.title = d.set ? '시험일 ' + S.state.examDate : '시험일을 정해 주세요';
  }

  function renderHero() {
    const host = $('#heroHost');
    const st = S.state;
    const subject = S.getSubject(st.ui.activeSubjectId);

    if (!subject) {
      host.innerHTML =
        '<section class="panel subject-hero"><div class="empty">' +
        '<div class="e-icon">🌱</div>' +
        '<h3>아직 과목이 없어요</h3>' +
        '<p>PDF나 정리본을 올리면, 원문 그대로 카드와 빈칸 문제를 만들어 드려요. 서버로 보내지 않고 이 브라우저 안에서만 처리합니다.</p>' +
        '<div class="e-steps"><span>① 자료 올리기</span><span>② 카드 확인</span><span>③ 빈칸으로 인출</span></div>' +
        '<div class="row" style="margin-top:8px"><button class="btn primary" data-act="add-material">＋ 자료 추가</button>' +
        '<button class="btn ghost" data-act="new-empty-subject">과목만 만들기</button></div>' +
        '</div></section>';
      return;
    }

    const p = S.subjectProgress(subject);
    const total3 = Math.max(1, p.total * 3);
    const w1 = Math.round((p.r1 / total3) * 100);
    const w2 = Math.round((p.r2 / total3) * 100);
    const w3 = Math.round((p.r3 / total3) * 100);
    const d = S.dday();

    const titleBlock = ui.renamingSubject
      ? '<input id="renameInput" type="text" value="' + esc(subject.name) + '" style="font-size:21px;font-weight:760;border:0;border-bottom:2px solid var(--accent);background:transparent;width:100%;padding:2px 0;letter-spacing:-.03em" aria-label="과목 이름" />'
      : '<h2>' + esc(subject.name) + '</h2>';

    host.innerHTML =
      '<section class="panel subject-hero">' +
      (subject.example
        ? '<div class="example-note" style="margin-bottom:2px">🧪 <b>이건 예시예요.</b> <span class="ex-long">구조를 보여 주는 카드 4장입니다. </span>자료를 올린 뒤 지우면 됩니다.<span class="spacer"></span><button class="btn sm ghost" data-act="clear-example">예시 지우기</button></div>'
        : '') +
      '<div class="sh-top">' +
      '<div class="sh-title">' + titleBlock +
      '<p class="sh-sub">단원 ' + subject.units.length + ' · 카드 ' + p.total + ' · 회독 ' + p.percent + '%' +
      (subject.example ? ' · 예시 과목' : '') + '</p></div>' +
      '<div class="sh-actions">' +
      '<button class="btn soft sm" data-act="add-material">＋ <span class="lbl">자료</span></button>' +
      '<button class="btn ghost sm" data-act="rename-subject">✎ <span class="lbl">이름</span></button>' +
      '<button class="btn ghost sm" data-act="delete-subject">🗑 <span class="lbl">삭제</span></button>' +
      '</div></div>' +
      '<div class="progress-row">' +
      '<div class="progress-block">' +
      '<div class="progress-labels"><span>회독 진도</span><b>' + p.percent + '%</b></div>' +
      '<div class="progress-bar" role="img" aria-label="회독 진도 ' + p.percent + '%">' +
      '<i class="r1" style="width:' + w1 + '%"></i><i class="r2" style="width:' + w2 + '%"></i><i class="r3" style="width:' + w3 + '%"></i></div>' +
      '<div class="progress-labels tiny"><span>1회독 ' + p.r1 + ' · 2회독 ' + p.r2 + ' · 3회독 ' + p.r3 + '</span><span>전체 ' + p.total + '장</span></div>' +
      '</div>' +
      '<div class="stat-pills">' +
      '<div class="stat-pill"><span>카드</span><b>' + p.total + '</b></div>' +
      '<div class="stat-pill"><span>헷갈림</span><b>' + p.stars + '</b></div>' +
      '<div class="stat-pill"><span>시험까지</span><b>' + (d.set ? d.label : '—') + '</b></div>' +
      '</div></div>' +
      '</section>';

    if (ui.renamingSubject) {
      const inp = $('#renameInput');
      if (inp) {
        inp.focus();
        inp.select();
        const commit = () => {
          const v = inp.value.trim();
          if (v && v !== subject.name) {
            subject.name = v;
            S.touch(subject);
            S.save();
          }
          ui.renamingSubject = false;
          renderAll();
        };
        inp.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') {
            ui.renamingSubject = false;
            renderAll();
          }
        });
        inp.addEventListener('blur', commit);
      }
    }
  }

  function renderToolbar() {
    const host = $('#toolbarHost');
    const st = S.state;
    const subject = S.getSubject(st.ui.activeSubjectId);
    if (!subject) {
      host.innerHTML = '';
      return;
    }
    const p = S.subjectProgress(subject);
    const mode = st.ui.mode;
    const roundOpts = [
      ['all', '회독 전체'],
      ['none', '1회독 전'],
      ['r1', '1회독 완료'],
      ['r2', '2회독 완료'],
      ['r3', '3회독 완료']
    ];

    host.innerHTML =
      '<div class="panel toolbar">' +
      '<div class="segmented" role="group" aria-label="학습 모드">' +
      '<button data-act="set-mode" data-mode="card" aria-pressed="' + (mode === 'card') + '">📄 요약 카드</button>' +
      '<button data-act="set-mode" data-mode="blank" aria-pressed="' + (mode === 'blank') + '">✏️ 빈칸 인출</button>' +
      '</div>' +
      '<div class="search-box"><span class="s-ico" aria-hidden="true">🔍</span>' +
      '<input id="searchInput" type="search" placeholder="카드 검색" value="' + esc(ui.query) + '" aria-label="카드 검색" /></div>' +
      '<button class="toggle-btn" data-act="toggle-star" aria-pressed="' + st.ui.starOnly + '">⭐ 헷갈림' + (p.stars ? ' ' + p.stars : '') + '</button>' +
      '<select class="select-mini" id="roundFilter" aria-label="회독 필터">' +
      roundOpts.map(([v, l]) => '<option value="' + v + '"' + (st.ui.roundFilter === v ? ' selected' : '') + '>' + l + '</option>').join('') +
      '</select>' +
      (mode === 'blank'
        ? '<button class="toggle-btn green" data-act="toggle-answers" aria-pressed="' + st.ui.showAnswers + '">👁 정답 ' + (st.ui.showAnswers ? '가리기' : '보기') + '</button>'
        : '') +
      '<span class="spacer"></span>' +
      '<button class="btn ghost sm" data-act="print-open">🖨️ PDF</button>' +
      '</div>';

    const search = $('#searchInput');
    if (search) {
      search.addEventListener('input', () => {
        ui.query = search.value;
        renderUnits();
      });
    }
    const rf = $('#roundFilter');
    if (rf) {
      rf.addEventListener('change', () => {
        st.ui.roundFilter = rf.value;
        S.save({ quiet: true });
        renderUnits();
      });
    }
  }

  function matchQuery(it) {
    const q = ui.query.trim().toLowerCase();
    if (!q) return true;
    return (it.term + ' ' + it.body + ' ' + (it.memo || '') + ' ' + it.keywords.join(' ')).toLowerCase().indexOf(q) >= 0;
  }

  function matchFilter(it) {
    const st = S.state;
    if (st.ui.starOnly && !it.star) return false;
    const rf = st.ui.roundFilter;
    if (rf === 'none') return !it.rounds[0];
    if (rf === 'r1') return !!it.rounds[0];
    if (rf === 'r2') return !!it.rounds[1];
    if (rf === 'r3') return !!it.rounds[2];
    return true;
  }

  function blankHTML(item, kw) {
    const key = item.id + '|' + kw;
    const val = ui.blanks[key] || '';
    const status = ui.status[key] || '';
    const width = Math.min(260, Math.max(76, kw.length * 15 + 22));
    const show = S.state.ui.showAnswers ? ' show-ans revealed' : '';
    return (
      '<span class="blk-wrap' + show + '">' +
      '<input class="blk-input ' + status + '" data-key="' + esc(key) + '" data-ans="' + esc(kw) + '" value="' + esc(val) + '"' +
      ' style="width:' + width + 'px" aria-label="빈칸 ' + esc(kw) + '" placeholder="＿＿＿" autocomplete="off" spellcheck="false" inputmode="text" />' +
      '<span class="blk-ans">' + esc(kw) + '</span></span>'
    );
  }

  function bodyHTML(item) {
    const mode = S.state.ui.mode;
    return P.segment(item.body, item.keywords)
      .map((s) => {
        if (s.type === 'text') return esc(s.v);
        if (mode === 'blank') return blankHTML(item, s.v);
        return '<mark class="kw">' + esc(s.v) + '</mark>';
      })
      .join('');
  }

  function itemHTML(item, unit) {
    const mode = S.state.ui.mode;
    const termBlank = mode === 'blank' && item.term && item.keywords.indexOf(item.term) >= 0;
    const term = item.term
      ? '<div class="item-term">' + (termBlank ? blankHTML(item, item.term) : esc(item.term)) + '</div>'
      : '';
    const metaBits = [];
    if (item.keywords.length) metaBits.push('<span class="tag">핵심어 ' + item.keywords.length + '</span>');
    if (item.memo) metaBits.push('<span class="tag">메모</span>');

    return (
      '<article class="item ' + (item.star ? 'is-star' : '') + '" data-item="' + item.id + '">' +
      '<div class="rounds" role="group" aria-label="회독 체크">' +
      [0, 1, 2]
        .map(
          (i) =>
            '<button class="round-btn r' + (i + 1) + '" data-act="round" data-item="' + item.id + '" data-unit="' + unit.id + '" data-round="' + i + '" aria-pressed="' + item.rounds[i] + '" title="' + (i + 1) + '회독">' + (i + 1) + '</button>'
        )
        .join('') +
      '</div>' +
      '<div class="item-main">' + term + '<div class="item-body">' + bodyHTML(item) + '</div>' +
      (item.memo ? '<div class="tiny muted">메모 · ' + esc(item.memo) + '</div>' : '') +
      (metaBits.length ? '<div class="item-meta">' + metaBits.join('') + '</div>' : '') +
      '</div>' +
      '<div class="item-actions">' +
      '<button class="star-btn" data-act="star" data-item="' + item.id + '" data-unit="' + unit.id + '" aria-pressed="' + item.star + '" aria-label="헷갈림 표시" title="헷갈림">' + (item.star ? '★' : '☆') + '</button>' +
      '<button class="more-btn" data-act="edit-item" data-item="' + item.id + '" data-unit="' + unit.id + '" aria-label="카드 편집" title="편집">⋯</button>' +
      '</div></article>'
    );
  }

  function renderUnits() {
    const host = $('#unitsHost');
    const st = S.state;
    const subject = S.getSubject(st.ui.activeSubjectId);
    if (!subject) {
      host.innerHTML = '';
      return;
    }
    if (!subject.units.length) {
      host.innerHTML =
        '<div class="panel empty"><div class="e-icon">📥</div><h3>자료를 넣어 주세요</h3>' +
        '<p>PDF · TXT · MD 파일을 올리거나, 피클에게 정리시킨 글을 붙여넣으면 단원과 카드가 자동으로 만들어져요.</p>' +
        '<div class="row" style="margin-top:6px"><button class="btn primary" data-act="add-material">＋ 자료 추가</button>' +
        '<button class="btn ghost" data-act="paste-prompt">피클 프롬프트 복사</button></div></div>';
      return;
    }

    let any = false;
    const mode = st.ui.mode;
    const blocks = subject.units.map((u) => {
      const items = u.items.filter((it) => matchFilter(it) && matchQuery(it));
      if (!items.length) return '';
      any = true;
      const p = S.subjectProgress({ units: [u] });
      const collapsed = !!st.ui.collapsed[u.id];
      const unitTitle = ui.renamingUnit === u.id
        ? '<input id="renameUnitInput" type="text" value="' + esc(u.title) + '" style="flex:1;font-size:14.5px;font-weight:720;border:0;border-bottom:1.6px solid var(--accent);background:transparent;min-width:120px" aria-label="단원 이름" />'
        : '<h3>' + esc(u.title) + '</h3>';

      return (
        '<section class="unit ' + (collapsed ? 'collapsed' : '') + '" data-unit="' + u.id + '">' +
        '<header class="unit-head">' +
        '<button class="u-toggle" data-act="toggle-unit" data-unit="' + u.id + '" aria-label="단원 접기" aria-expanded="' + !collapsed + '">▾</button>' +
        unitTitle +
        '<span class="u-count">' + items.length + ' / ' + u.items.length + '장</span>' +
        '<div class="u-prog" title="이 단원 회독"><i style="width:' + p.percent + '%"></i></div>' +
        '<button class="icon-btn" data-act="rename-unit" data-unit="' + u.id + '" title="단원 이름 바꾸기" aria-label="단원 이름 바꾸기">✎</button>' +
        '<button class="icon-btn" data-act="add-item" data-unit="' + u.id + '" title="카드 추가" aria-label="카드 추가">＋</button>' +
        '<button class="icon-btn" data-act="delete-unit" data-unit="' + u.id + '" title="단원 삭제" aria-label="단원 삭제">🗑</button>' +
        '</header>' +
        '<div class="unit-body">' + items.map((it) => itemHTML(it, u)).join('') + '</div>' +
        '</section>'
      );
    });

    const hint = mode === 'blank' ? blankHintHTML() : '';

    host.innerHTML = hint + (any ? '<div class="units">' + blocks.join('') + '</div>' : emptyFilter());

    if (ui.renamingUnit) {
      const inp = $('#renameUnitInput');
      if (inp) {
        inp.focus();
        inp.select();
        const unitId = ui.renamingUnit;
        const commit = () => {
          const unit = S.getUnit(subject.id, unitId);
          const v = inp.value.trim();
          if (unit && v && v !== unit.title) {
            unit.title = v;
            S.touch(unit);
            S.touch(subject);
            S.save();
          }
          ui.renamingUnit = null;
          renderUnits();
        };
        inp.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') {
            ui.renamingUnit = null;
            renderUnits();
          }
        });
        inp.addEventListener('blur', commit);
      }
    }
  }

  function blankHintHTML() {
    return (
      '<div class="panel blank-hint"><b>빈칸 인출</b> · 빈칸을 눌러 답을 쓰고 <b>Enter</b><span class="hint-long"> — 맞으면 초록, 틀리면 정답이 보여요.</span> ' +
      '<span class="muted" data-blank-score>' + blankScore() + '</span>' +
      '<span style="margin-left:auto"><button class="btn linklike sm" data-act="reset-blanks">입력 지우기</button></span></div>'
    );
  }

  function blankScore() {
    const keys = Object.keys(ui.status);
    const ok = keys.filter((k) => ui.status[k] === 'ok').length;
    return keys.length ? '맞힌 빈칸 ' + ok + ' / ' + keys.length : '아직 입력한 빈칸이 없어요';
  }

  function emptyFilter() {
    const bits = [];
    if (S.state.ui.starOnly) bits.push('⭐ 헷갈림');
    if (S.state.ui.roundFilter !== 'all') bits.push('회독 필터');
    if (ui.query.trim()) bits.push('검색어 “' + esc(ui.query.trim()) + '”');
    return (
      '<div class="panel empty"><div class="e-icon">🔍</div><h3>조건에 맞는 카드가 없어요</h3>' +
      '<p>' + (bits.join(' · ') || '필터') + ' 때문에 모두 가려졌습니다.</p>' +
      '<button class="btn ghost" data-act="reset-filter" style="margin-top:4px">필터 초기화</button></div>'
    );
  }

  function renderMobileNav() {
    const nav = $('#mobileNav');
    if (!nav) return;
    const mode = S.state.ui.mode;
    $$('button', nav).forEach((b) => {
      const k = b.dataset.nav;
      const active = (k === 'card' && mode === 'card') || (k === 'blank' && mode === 'blank');
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  /* ---------------- 동작 ---------------- */
  function setMode(mode) {
    S.state.ui.mode = mode;
    S.state.ui.showAnswers = false;
    S.save({ quiet: true });
    renderToolbar();
    renderUnits();
    renderMobileNav();
    if (mode === 'blank') {
      const first = $('.blk-input');
      if (first && window.matchMedia('(min-width: 981px)').matches) first.focus({ preventScroll: true });
    }
  }

  function checkBlank(input) {
    const key = input.dataset.key;
    const ans = input.dataset.ans || '';
    const norm = (v) => v.replace(/[\s.,·'"“”‘’()]/g, '').toLowerCase();
    const val = input.value;
    ui.blanks[key] = val;
    if (!val.trim()) {
      ui.status[key] = '';
      input.classList.remove('ok', 'no');
      return;
    }
    const ok = norm(val) === norm(ans);
    ui.status[key] = ok ? 'ok' : 'no';
    input.classList.toggle('ok', ok);
    input.classList.toggle('no', !ok);
    const wrap = input.closest('.blk-wrap');
    if (wrap) wrap.classList.toggle('show-ans', !ok || S.state.ui.showAnswers);
    const scoreEl = document.querySelector('[data-blank-score]');
    if (scoreEl) scoreEl.textContent = blankScore();
  }

  async function handleAction(act, el, ev) {
    const st = S.state;
    const subject = S.getSubject(st.ui.activeSubjectId);

    switch (act) {
      case 'select-subject': {
        st.ui.activeSubjectId = el.dataset.id;
        ui.query = '';
        S.save({ quiet: true });
        closeAllModals();
        renderAll();
        break;
      }
      case 'set-mode':
        setMode(el.dataset.mode);
        break;
      case 'round': {
        if (!subject) return;
        const found = S.getItem(subject.id, el.dataset.item);
        if (!found) return;
        const i = Number(el.dataset.round);
        found.item.rounds[i] = !found.item.rounds[i];
        S.touch(found.item);
        S.touch(found.unit);
        S.touch(subject);
        S.save();
        el.setAttribute('aria-pressed', String(found.item.rounds[i]));
        el.blur();
        renderHero();
        renderSidebar();
        break;
      }
      case 'star': {
        if (!subject) return;
        const found = S.getItem(subject.id, el.dataset.item);
        if (!found) return;
        found.item.star = !found.item.star;
        S.touch(found.item);
        S.touch(found.unit);
        S.touch(subject);
        S.save();
        renderAll();
        break;
      }
      case 'toggle-unit': {
        const id = el.dataset.unit;
        st.ui.collapsed[id] = !st.ui.collapsed[id];
        S.save({ quiet: true });
        renderUnits();
        break;
      }
      case 'toggle-star':
        st.ui.starOnly = !st.ui.starOnly;
        S.save({ quiet: true });
        renderToolbar();
        renderUnits();
        break;
      case 'toggle-answers':
        st.ui.showAnswers = !st.ui.showAnswers;
        S.save({ quiet: true });
        renderToolbar();
        renderUnits();
        break;
      case 'reset-filter':
        st.ui.starOnly = false;
        st.ui.roundFilter = 'all';
        ui.query = '';
        S.save({ quiet: true });
        renderToolbar();
        renderUnits();
        break;
      case 'reset-blanks':
        ui.blanks = Object.create(null);
        ui.status = Object.create(null);
        renderUnits();
        break;
      case 'add-material':
        openMaterial('file');
        break;
      case 'paste-prompt':
        openMaterial('paste');
        break;
      case 'rename-subject':
        ui.renamingSubject = true;
        renderHero();
        break;
      case 'rename-unit':
        ui.renamingUnit = el.dataset.unit;
        renderUnits();
        break;
      case 'new-empty-subject':
        openMaterial('paste');
        break;
      case 'add-item': {
        if (!subject) return;
        openItemEditor('new', subject.id, el.dataset.unit, null);
        break;
      }
      case 'edit-item':
        openItemEditor('edit', subject.id, el.dataset.unit, el.dataset.item);
        break;
      case 'delete-unit': {
        if (!subject) return;
        const unit = S.getUnit(subject.id, el.dataset.unit);
        if (!unit) return;
        const ok = await confirmDialog('단원 삭제', '“' + unit.title + '” 단원과 카드 ' + unit.items.length + '장을 지울까요? 되돌릴 수 없어요.', '삭제', true);
        if (!ok) return;
        S.removeUnit(subject.id, unit.id);
        S.save();
        renderAll();
        toast('단원을 지웠어요');
        break;
      }
      case 'delete-subject': {
        if (!subject) return;
        const ok = await confirmDialog('과목 삭제', '“' + subject.name + '” 과목과 카드 전체를 지울까요? 되돌릴 수 없어요.', '삭제', true);
        if (!ok) return;
        S.removeSubject(subject.id);
        S.save();
        renderAll();
        toast('과목을 지웠어요');
        break;
      }
      case 'clear-example': {
        const ok = await confirmDialog('예시 지우기', '예시 과목과 카드 4장을 지웁니다. 내가 올린 자료는 그대로 남아요.', '지우기');
        if (!ok) return;
        S.clearExample();
        S.save();
        renderAll();
        toast('예시를 지웠어요');
        break;
      }
      case 'print-open':
        openPrint();
        break;
      case 'backup-open':
        openBackup();
        break;
      case 'sync-open':
        openSync();
        break;
      case 'info-open':
        openInfo();
        break;
      case 'dday-open':
        openDday();
        break;
      case 'more-open':
        openMoreSheet();
        break;
      case 'subjects-open':
        openSubjectsSheet();
        break;
      default:
        break;
    }
  }

  /* ---------------- 자료 추가 ---------------- */
  const PROMPT = [
    '아래 강의자료를 시험 대비용으로 정리해 줘.',
    '원문에 없는 내용은 절대 추가하지 말고, 가능하면 원문 표현을 그대로 살려 줘.',
    '',
    '형식:',
    '# 단원명',
    '- 용어: 설명 [핵심어]',
    '- 문장으로 된 개념: 설명',
    '',
    '규칙:',
    '1. 한 줄에 개념 하나. 설명은 2문장을 넘기지 말 것.',
    '2. 빈칸으로 가릴 핵심 단어는 [대괄호]로 표시 (한 줄에 1~2개).',
    '3. 표는 "항목: 내용" 줄로 풀어서 정리.',
    '4. 원문 순서를 유지하고, 단원은 # 으로 나눠 줘.',
    '5. 숫자·연도·학자 이름·전문용어는 원문 그대로 둘 것.'
  ].join('\n');

  function openMaterial(tab) {
    ui.mat.tab = tab || 'file';
    ui.mat.files = [];
    ui.mat.parsed = null;
    $('#newSubjectName').value = '';
    $('#pdfText').value = '';
    $('#pasteText').value = '';
    $('#fileList').innerHTML = '';
    $('#extractWrap').hidden = true;
    $('#extractStat').textContent = '';
    refreshTargetSelect();
    switchMatTab(ui.mat.tab);
    updatePreview();
    openModal('modalMaterial');
  }

  function refreshTargetSelect() {
    const sel = $('#targetSubject');
    const cur = S.state.ui.activeSubjectId;
    sel.innerHTML =
      '<option value="__new">＋ 새 과목으로</option>' +
      S.state.subjects
        .filter((s) => !s.example)
        .map((s) => '<option value="' + s.id + '">' + esc(s.name) + '에 이어 붙이기</option>')
        .join('');
    sel.value = '__new';
    void cur;
  }

  function switchMatTab(tab) {
    ui.mat.tab = tab;
    $$('#modalMaterial .tab').forEach((b) => {
      const on = b.dataset.tab === tab;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    });
    $$('#modalMaterial .tab-pane').forEach((p) => {
      p.hidden = p.dataset.pane !== tab;
    });
    updatePreview();
  }

  function activeText() {
    return ui.mat.tab === 'file' ? $('#pdfText').value : $('#pasteText').value;
  }

  function updatePreview() {
    clearTimeout(ui.mat.parseTimer);
    ui.mat.parseTimer = setTimeout(() => {
      const text = activeText();
      const host = $('#parsePreview');
      const stateEl = $('#ppState');
      if (!text.trim()) {
        ui.mat.parsed = null;
        stateEl.textContent = '대기';
        host.innerHTML = '<p class="pp-empty">자료를 올리거나 붙여넣으면<br />단원 · 항목 · 빈칸 개수를 미리 보여 드려요.</p>';
        $('#btnMakeCards').disabled = true;
        return;
      }
      const res = P.parse(text);
      ui.mat.parsed = res;
      stateEl.textContent = res.stats.items ? '준비됨' : '인식 실패';
      if (!res.stats.items) {
        host.innerHTML = '<p class="pp-empty">카드로 나눌 문장을 찾지 못했어요.<br />줄마다 <code>- 내용</code> 처럼 적거나, 조금 더 긴 자료를 넣어 주세요.</p>';
        $('#btnMakeCards').disabled = true;
        return;
      }
      const preview = res.units
        .slice(0, 3)
        .map((u) => {
          const items = u.items.slice(0, 3).map((it) => '<li>' + esc((it.term ? it.term + ' — ' : '') + it.body.slice(0, 70) + (it.body.length > 70 ? '…' : '')) + (it.keywords.length ? ' <b style="color:var(--accent)">[' + esc(it.keywords[0]) + ']</b>' : '') + '</li>');
          return '<div class="pp-unit"><b>' + esc(u.title) + '</b><ul>' + items.join('') + (u.items.length > 3 ? '<li class="muted">… ' + (u.items.length - 3) + '장 더</li>' : '') + '</ul></div>';
        })
        .join('');
      host.innerHTML =
        '<div class="pp-stat"><span>단원 ' + res.stats.units + '</span><span>카드 ' + res.stats.items + '</span><span>빈칸 ' + res.stats.keywords + '</span></div>' +
        preview +
        (res.units.length > 3 ? '<p class="pp-empty">… 단원 ' + (res.units.length - 3) + '개 더</p>' : '');
      $('#btnMakeCards').disabled = false;

      if (!$('#newSubjectName').value.trim()) {
        const firstUnit = res.units[0] ? res.units[0].title : '';
        const guess = firstUnit.replace(/^\[예시\]\s*/, '').replace(/^#+\s*/, '').replace(/^\d+[.)]\s*/, '').slice(0, 40);
        if (guess) $('#newSubjectName').value = guess;
      }
    }, 260);
  }

  async function handleFile(file) {
    const li = document.createElement('li');
    li.innerHTML =
      '<span class="f-ico">' + (/\.pdf$/i.test(file.name) ? '📕' : '📄') + '</span>' +
      '<span class="f-name">' + esc(file.name) + '</span>' +
      '<span class="f-stat">읽는 중…</span>' +
      '<button class="f-del" aria-label="목록에서 빼기">✕</button>';
    $('#fileList').appendChild(li);
    const stat = li.querySelector('.f-stat');
    const entry = { name: file.name, size: file.size, status: 'reading' };
    ui.mat.files.push(entry);
    ui.mat.busy += 1;

    try {
      let res;
      let text;
      if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
        res = await EPW.Pdf.extract(file, {
          onProgress: (p, total) => {
            stat.textContent = 'PDF ' + p + '/' + total + '쪽 읽는 중…';
          }
        });
        text = res.text;
      } else {
        res = await EPW.Pdf.readTextFile(file);
        text = res.text;
      }
      entry.status = 'done';
      entry.chars = res.charCount;

      if (!text.trim()) {
        entry.status = 'error';
        stat.textContent = '텍스트 없음';
        stat.className = 'f-stat err';
        li.dataset.state = 'error';
        return;
      }

      const area = $('#pdfText');
      area.value = (area.value ? area.value.trim() + '\n\n' : '') + text;
      $('#extractWrap').hidden = false;
      const totalChars = area.value.length;
      $('#extractStat').textContent = '총 ' + totalChars.toLocaleString() + '자 · ' + (ui.mat.files.filter((f) => f.status === 'done').length) + '개 파일';
      stat.textContent = (res.pageCount ? res.pageCount + '쪽 · ' : '') + res.charCount.toLocaleString() + '자';
      stat.className = 'f-stat ok';
      li.dataset.state = 'done';

      if (res.scanned) {
        toast('이 PDF는 글자 정보가 거의 없어요(스캔본). 정리본을 붙여넣는 방식이 나아요.', 'err');
      }
      if (!$('#newSubjectName').value.trim()) {
        $('#newSubjectName').value = file.name.replace(/\.(pdf|txt|md|markdown)$/i, '').slice(0, 40);
      }
    } catch (e) {
      entry.status = 'error';
      stat.textContent = '실패';
      stat.className = 'f-stat err';
      li.dataset.state = 'error';
      toast(String(e.message || e), 'err');
    } finally {
      ui.mat.busy -= 1;
      updatePreview();
    }

    li.querySelector('.f-del').addEventListener('click', () => {
      const idx = ui.mat.files.indexOf(entry);
      if (idx >= 0) ui.mat.files.splice(idx, 1);
      li.remove();
    });
  }

  async function makeCards() {
    clearTimeout(ui.mat.parseTimer);
    const res = P.parse(activeText());
    ui.mat.parsed = res;
    if (!res || !res.stats.items) {
      toast('카드로 나눌 문장을 찾지 못했어요. 자료를 확인해 주세요.', 'err');
      return;
    }
    const targetVal = $('#targetSubject').value;
    const name = $('#newSubjectName').value.trim();
    let subject;
    if (targetVal === '__new') {
      subject = S.newSubject(name || '새 과목');
    } else {
      subject = S.getSubject(targetVal);
      if (!subject) {
        subject = S.newSubject(name || '새 과목');
      }
    }

    const t = S.now();
    let added = 0;
    res.units.forEach((u) => {
      const unit = {
        id: S.uid('unit'),
        title: u.title || '정리',
        createdAt: t,
        updatedAt: t,
        items: u.items.map((it) => ({
          id: S.uid('item'),
          term: it.term || '',
          body: it.body,
          keywords: it.keywords || [],
          rounds: [false, false, false],
          star: false,
          memo: '',
          createdAt: t,
          updatedAt: t
        }))
      };
      added += unit.items.length;
      subject.units.push(unit);
    });
    S.touch(subject);
    S.state.ui.activeSubjectId = subject.id;
    S.save();
    closeModal('modalMaterial');
    ui.mat.parsed = null;
    ui.mat.files = [];
    $('#pdfText').value = '';
    $('#pasteText').value = '';
    $('#fileList').innerHTML = '';
    $('#extractWrap').hidden = true;
    renderAll();
    toast(added + '장 카드를 만들었어요 · ' + subject.name, 'ok');
    setTimeout(() => {
      const first = $('.unit');
      if (first) first.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 120);
  }

  /* ---------------- 카드 편집 ---------------- */
  function openItemEditor(mode, subjectId, unitId, itemId) {
    const subject = S.getSubject(subjectId);
    const unit = S.getUnit(subjectId, unitId);
    if (!subject || !unit) return;
    ui.editing = { mode: mode, subjectId: subjectId, unitId: unitId, itemId: itemId };
    $('#itemTitle').textContent = mode === 'new' ? '카드 추가' : '카드 편집';
    $('#btnDeleteItem').hidden = mode === 'new';
    if (mode === 'new') {
      $('#editTerm').value = '';
      $('#editBody').value = '';
      $('#editKws').value = '';
      $('#editStar').checked = false;
      $('#editMemo').value = '';
    } else {
      const found = S.getItem(subjectId, itemId);
      if (!found) return;
      $('#editTerm').value = found.item.term;
      $('#editBody').value = found.item.body;
      $('#editKws').value = found.item.keywords.join(', ');
      $('#editStar').checked = found.item.star;
      $('#editMemo').value = found.item.memo || '';
    }
    openModal('modalItem');
    setTimeout(() => $('#editTerm').focus(), 40);
  }

  function saveItemEditor() {
    const ed = ui.editing;
    if (!ed) return;
    const subject = S.getSubject(ed.subjectId);
    const unit = S.getUnit(ed.subjectId, ed.unitId);
    if (!subject || !unit) return;
    const term = $('#editTerm').value.trim();
    const body = $('#editBody').value.trim();
    if (!body) {
      toast('설명을 넣어 주세요', 'err');
      return;
    }
    const rawKws = $('#editKws').value.split(',').map((x) => x.trim()).filter(Boolean);
    const invalid = rawKws.filter((k) => body.indexOf(k) < 0 && term.indexOf(k) < 0);
    const kws = rawKws.filter((k) => !invalid.includes(k));
    if (invalid.length) toast('설명에 없는 핵심어는 뺐어요: ' + invalid.join(', '), 'err');

    if (ed.mode === 'new') {
      const t = S.now();
      unit.items.push({
        id: S.uid('item'),
        term: term,
        body: body,
        keywords: kws,
        rounds: [false, false, false],
        star: $('#editStar').checked,
        memo: $('#editMemo').value.trim(),
        createdAt: t,
        updatedAt: t
      });
    } else {
      const found = S.getItem(ed.subjectId, ed.itemId);
      if (!found) return;
      Object.assign(found.item, {
        term: term,
        body: body,
        keywords: kws,
        star: $('#editStar').checked,
        memo: $('#editMemo').value.trim()
      });
      S.touch(found.item);
    }
    S.touch(unit);
    S.touch(subject);
    S.save();
    closeModal('modalItem');
    renderAll();
    toast('저장했어요', 'ok');
  }

  async function deleteEditingItem() {
    const ed = ui.editing;
    if (!ed || ed.mode === 'new') return;
    const ok = await confirmDialog('카드 삭제', '이 카드를 지울까요?', '삭제', true);
    if (!ok) return;
    S.removeItem(ed.subjectId, ed.unitId, ed.itemId);
    S.save();
    closeModal('modalItem');
    renderAll();
    toast('카드를 지웠어요');
  }

  /* ---------------- PDF 내보내기 ---------------- */
  function openPrint() {
    if (!S.state.subjects.length) {
      toast('먼저 과목과 카드를 만들어 주세요', 'err');
      return;
    }
    ui.print.scope = S.getSubject(S.state.ui.activeSubjectId) ? 'current' : 'all';
    syncPrintControls();
    openModal('modalPrint');
    buildPrint();
  }

  function syncPrintControls() {
    const m = document.querySelector('input[name="pmode"][value="' + ui.print.mode + '"]');
    if (m) m.checked = true;
    const s = document.querySelector('input[name="pscope"][value="' + ui.print.scope + '"]');
    if (s) s.checked = true;
    $('#optStar').checked = ui.print.starOnly;
    $('#optMemo').checked = ui.print.memo;
    $('#optRounds').checked = ui.print.rounds;
  }

  function readPrintControls() {
    const m = document.querySelector('input[name="pmode"]:checked');
    const s = document.querySelector('input[name="pscope"]:checked');
    ui.print.mode = m ? m.value : 'card';
    ui.print.scope = s ? s.value : 'current';
    ui.print.starOnly = $('#optStar').checked;
    ui.print.memo = $('#optMemo').checked;
    ui.print.rounds = $('#optRounds').checked;
  }

  function buildPrint() {
    const host = $('#paperHost');
    const res = EPW.Print.build(host, ui.print);
    const labels = { card: '요약 카드', blank: '빈칸 시험지', answer: '정답 해설' };
    $('#printPageInfo').textContent = labels[ui.print.mode] + ' · A4 ' + res.count + '페이지';
  }

  function pdfName() {
    const cur = S.getSubject(S.state.ui.activeSubjectId);
    const base = ui.print.scope === 'current' && cur ? cur.name : '시험정리노트';
    const labels = { card: '요약카드', blank: '빈칸시험지', answer: '정답해설' };
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return (base + '-' + labels[ui.print.mode] + '-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '.pdf').replace(/[\\/:*?"<>|[\]]/g, '');
  }

  async function downloadPdfNow() {
    if (ui.pdfBusy) return;
    ui.pdfBusy = true;
    const btn = $('#btnDownloadPdf');
    btn.disabled = true;
    $('#modalPdfBusy').classList.add('open');
    $('#modalPdfBusy').setAttribute('aria-hidden', 'false');
    try {
      await EPW.Print.downloadPdf($('#paperHost'), pdfName(), (i, total, msg) => {
        $('#pdfBusyBar').style.width = Math.round((i / total) * 100) + '%';
        $('#pdfBusyMsg').textContent = i + ' / ' + total + '쪽 · ' + msg;
      });
      closeModal('modalPdfBusy');
      toast('PDF 파일을 저장했어요', 'ok');
    } catch (e) {
      closeModal('modalPdfBusy');
      toast('PDF 저장 실패: ' + String(e.message || e), 'err');
    } finally {
      ui.pdfBusy = false;
      btn.disabled = false;
    }
  }

  /* ---------------- 백업 ---------------- */
  function openBackup() {
    $('#kvKey').textContent = S.KEYS.state;
    $('#kvSize').textContent = fmtSize(S.storageSize());
    $('#backupInfo').textContent = '현재 카드 ' + S.state.subjects.reduce((n, s) => n + s.units.reduce((m, u) => m + u.items.length, 0), 0) + '장 · ' + fmtSize(S.storageSize());
    const sync = EPW.Sync.status();
    $('#kvSync').textContent = sync.connected ? '연결됨 (코드 끝 ' + sync.code.slice(-4) + ')' : '연결 안 됨';
    const undoBtn = $('#btnUndoImport');
    if (S.hasUndo()) {
      undoBtn.hidden = false;
      $('#undoTime').textContent = S.undoTime() ? '(' + fmtWhen(S.undoTime()) + ')' : '';
    } else {
      undoBtn.hidden = true;
    }
    openModal('modalBackup');
  }

  /* ---------------- 동기화 ---------------- */
  function renderSyncModal() {
    const s = EPW.Sync.status();
    $('#syncDot').className = 'sync-dot ' + (s.connected ? 'on' : s.lastError ? 'warn' : '');
    $('#syncStateText').textContent = s.connected
      ? '연결됨 · ' + s.deviceName + ' · 마지막 ' + fmtWhen(s.lastSyncAt)
      : '연결 안 됨 · 이 기기에만 저장 중';
    $('#syncOffBox').hidden = s.connected;
    $('#syncOnBox').hidden = !s.connected;
    $('#syncCodeVal').textContent = s.code || '—';
    $('#chkAutoSync').checked = s.auto;
    $('#syncDetail').textContent =
      '마지막 동기화: ' + fmtWhen(s.lastSyncAt) + ' · 저장소: ' + s.adapter + (EPW.Sync.hasCrypto() ? ' · 암호화 켜짐' : ' · 암호화 미지원 브라우저');
    $('#syncServerNote').innerHTML =
      '<b>지금은 로컬 시뮬레이션 모드예요.</b> 이 시안은 서버를 쓰지 않는 로컬 버전이라, 동기화는 같은 브라우저 안의 ‘다른 기기 저장소’로 동작을 검증합니다. ' +
      '실제 PC ↔ 폰 동기화는 승인된 원격 저장소가 연결될 때 이 화면 그대로 켜집니다 (코드 단위 격리 · AES-GCM 암호화 구조는 미리 들어가 있어요).';
  }

  function openSync() {
    renderSyncModal();
    openModal('modalSync');
  }

  async function afterSync(res, verb) {
    renderAll();
    renderSyncModal();
    if (res && res.applied) toast(verb + ' · ' + (res.device || '다른 기기') + ' 데이터와 맞췄어요', 'ok');
    else toast(verb + ' · 연결된 다른 기기 데이터가 아직 없어요', 'ok');
  }

  /* ---------------- 정보 ---------------- */
  function openInfo() {
    $('#infoKey').textContent = S.KEYS.state;
    $('#infoSize').textContent = fmtSize(S.storageSize());
    $('#infoVersion').textContent = 'v' + EPW.Update.version + ' · ' + (/Electron/i.test(navigator.userAgent) ? '데스크톱 앱' : location.protocol === 'file:' ? '파일로 열림' : '웹/PWA');
    openModal('modalInfo');
  }

  function openDday() {
    $('#examDateInput').value = S.state.examDate || '';
    openModal('modalDday');
  }

  /* ---------------- 모바일 시트 ---------------- */
  function openSubjectsSheet() {
    const st = S.state;
    $('#sheetTitle').textContent = '과목';
    $('#sheetBody').innerHTML =
      st.subjects
        .map((s) => {
          const p = S.subjectProgress(s);
          return (
            '<button class="subject-card ' + (s.id === st.ui.activeSubjectId ? 'active' : '') + '" data-act="select-subject" data-id="' + s.id + '">' +
            '<span class="sc-top"><span class="swatch" style="background:' + s.color + '"></span><span class="sc-name">' + esc(s.name) + '</span></span>' +
            '<span class="sc-meta"><span class="mini-bar"><i style="width:' + p.percent + '%"></i></span><span>' + p.percent + '% · ' + p.total + '장</span></span></button>'
          );
        })
        .join('') +
      '<button class="btn primary" data-act="add-material" style="margin-top:6px">＋ 자료 추가</button>';
    openModal('modalSheet');
  }

  function openMoreSheet() {
    $('#sheetTitle').textContent = '더보기';
    $('#sheetBody').innerHTML =
      '<button class="btn ghost" data-act="print-open" style="justify-content:flex-start">🖨️ PDF로 저장 · 인쇄</button>' +
      '<button class="btn ghost" data-act="backup-open" style="justify-content:flex-start">🗂️ 백업 · 복원 (.json · .txt)</button>' +
      '<button class="btn ghost" data-act="sync-open" style="justify-content:flex-start">🔗 내 기기 동기화</button>' +
      '<button class="btn ghost" data-act="dday-open" style="justify-content:flex-start">📅 시험일 · D-day</button>' +
      '<button class="btn ghost" data-act="info-open" style="justify-content:flex-start">🔒 저장 위치 · 정보</button>';
    openModal('modalSheet');
  }

  /* ---------------- 이벤트 연결 ---------------- */
  function bind() {
    document.addEventListener('click', (e) => {
      const closer = e.target.closest('[data-close]');
      if (closer) {
        const m = closer.closest('.modal');
        if (m) closeModal(m);
        return;
      }
      if (e.target.classList && e.target.classList.contains('modal')) {
        closeModal(e.target);
        return;
      }
      const el = e.target.closest('[data-act]');
      if (!el) return;
      if (el.disabled) return;
      // 모바일 시트에서 다른 화면을 열 때는 시트를 먼저 닫는다
      const sheet = el.closest('#modalSheet');
      if (sheet) closeModal(sheet);
      const act = el.dataset.act;
      const run = () => handleAction(act, el, e);
      try {
        const r = run();
        if (r && r.catch) r.catch((err) => toast(String(err.message || err), 'err'));
      } catch (err) {
        toast(String(err.message || err), 'err');
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const open = $('.modal.open');
        if (open) {
          closeModal(open);
          return;
        }
      }
      const blank = e.target.closest && e.target.closest('.blk-input');
      if (blank && e.key === 'Enter') {
        e.preventDefault();
        checkBlank(blank);
        const all = $$('.blk-input');
        const idx = all.indexOf(blank);
        if (all[idx + 1]) all[idx + 1].focus();
      }
    });

    document.addEventListener('input', (e) => {
      const blank = e.target.closest && e.target.closest('.blk-input');
      if (blank) {
        const key = blank.dataset.key;
        ui.blanks[key] = blank.value;
        if (blank.classList.contains('ok') || blank.classList.contains('no')) {
          blank.classList.remove('ok', 'no');
          delete ui.status[key];
        }
        return;
      }
      if (e.target.id === 'pdfText' || e.target.id === 'pasteText') updatePreview();
    });

    // 자료 추가 모달
    $$('#modalMaterial .tab').forEach((b) => b.addEventListener('click', () => switchMatTab(b.dataset.tab)));
    $('#btnPickFile').addEventListener('click', () => $('#fileInput').click());
    $('#dropzone').addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      $('#fileInput').click();
    });
    $('#dropzone').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        $('#fileInput').click();
      }
    });
    $('#fileInput').addEventListener('change', (e) => {
      Array.prototype.slice.call(e.target.files || []).forEach((f) => handleFile(f));
      e.target.value = '';
    });
    ['dragenter', 'dragover'].forEach((ev) =>
      $('#dropzone').addEventListener(ev, (e) => {
        e.preventDefault();
        e.stopPropagation();
        $('#dropzone').classList.add('over');
      })
    );
    ['dragleave', 'drop'].forEach((ev) =>
      $('#dropzone').addEventListener(ev, (e) => {
        e.preventDefault();
        e.stopPropagation();
        $('#dropzone').classList.remove('over');
      })
    );
    $('#dropzone').addEventListener('drop', (e) => {
      const files = e.dataTransfer && e.dataTransfer.files;
      Array.prototype.slice.call(files || []).forEach((f) => handleFile(f));
    });
    $('#btnCopyPrompt').addEventListener('click', async () => {
      const ok = await copyText(PROMPT);
      toast(ok ? '프롬프트를 복사했어요. 피클에게 붙여넣어 보세요.' : '복사에 실패했어요. 형식 안내를 참고해 주세요.', ok ? 'ok' : 'err');
    });
    $('#btnToggleGuide').addEventListener('click', () => {
      const g = $('#guide');
      g.hidden = !g.hidden;
      $('#btnToggleGuide').setAttribute('aria-expanded', String(!g.hidden));
      $('#btnToggleGuide').textContent = g.hidden ? '형식 안내 보기' : '형식 안내 닫기';
    });
    $('#btnMakeCards').addEventListener('click', () => makeCards());
    $('#btnEmptySubject').addEventListener('click', () => {
      const name = $('#newSubjectName').value.trim();
      const s = S.newSubject(name || '새 과목');
      S.save();
      closeModal('modalMaterial');
      renderAll();
      toast('과목을 만들었어요. 자료를 추가해 보세요.', 'ok');
    });

    // 카드 편집
    $('#btnSaveItem').addEventListener('click', saveItemEditor);
    $('#btnDeleteItem').addEventListener('click', deleteEditingItem);

    // 확인 모달
    $('#btnConfirmYes').addEventListener('click', () => settleConfirm(true));
    $('#btnConfirmNo').addEventListener('click', () => settleConfirm(false));

    // 상단 버튼
    $('#btnAddMaterial').addEventListener('click', () => openMaterial('file'));
    $('#btnAddSubject').addEventListener('click', () => openMaterial('paste'));
    $('#ddayChip').addEventListener('click', openDday);
    $('#btnBackup').addEventListener('click', openBackup);
    $('#btnSync').addEventListener('click', openSync);
    $('#btnPrint').addEventListener('click', openPrint);
    ['btnStorageInfo', 'btnStorageInfo2'].forEach((id) => {
      const b = document.getElementById(id);
      if (b) b.addEventListener('click', openInfo);
    });

    // D-day
    $('#btnSaveDday').addEventListener('click', () => {
      const v = $('#examDateInput').value;
      S.state.examDate = v || null;
      S.touch(S.state);
      S.save();
      closeModal('modalDday');
      renderDday();
      renderHero();
      toast(v ? '시험일을 ' + v + '로 저장했어요' : '시험일을 지웠어요', 'ok');
    });
    $('#btnClearDday').addEventListener('click', () => {
      S.state.examDate = null;
      S.touch(S.state);
      S.save();
      closeModal('modalDday');
      renderDday();
      renderHero();
      toast('시험일을 지웠어요');
    });

    // 출력
    $$('input[name="pmode"], input[name="pscope"]').forEach((r) =>
      r.addEventListener('change', () => {
        readPrintControls();
        buildPrint();
      })
    );
    ['optStar', 'optMemo', 'optRounds'].forEach((id) =>
      document.getElementById(id).addEventListener('change', () => {
        readPrintControls();
        buildPrint();
      })
    );
    $('#btnDoPrint').addEventListener('click', () => {
      readPrintControls();
      buildPrint();
      EPW.Print.printNow($('#paperHost'));
    });
    $('#btnDownloadPdf').addEventListener('click', downloadPdfNow);

    // 백업
    $('#btnExportJson').addEventListener('click', () => {
      const payload = S.exportPayload();
      download(S.exportFileName(), JSON.stringify(payload, null, 2));
      try {
        localStorage.setItem(S.KEYS.backup, S.now());
      } catch (e) {}
      toast('백업 파일을 저장했어요', 'ok');
    });
    $('#btnImportJson').addEventListener('click', () => $('#importFile').click());
    $('#importFile').addEventListener('change', async (e) => {
      const file = (e.target.files || [])[0];
      e.target.value = '';
      if (!file) return;
      const text = await file.text();
      const ok = await confirmDialog('백업 가져오기', '지금 화면의 과목·카드가 백업 파일 내용으로 바뀝니다. (가져오기 직전 상태는 따로 보관돼요)', '가져오기');
      if (!ok) return;
      const res = S.importPayload(text);
      if (!res.ok) {
        toast(res.error, 'err');
        return;
      }
      renderAll();
      openBackup();
      toast('백업을 가져왔어요 · 과목 ' + res.subjects + '개', 'ok');
    });
    $('#btnUndoImport').addEventListener('click', () => {
      if (S.undoImport()) {
        renderAll();
        openBackup();
        toast('가져오기 전 상태로 되돌렸어요', 'ok');
      } else {
        toast('되돌릴 상태가 없어요', 'err');
      }
    });

    // 동기화
    $('#btnGenCode').addEventListener('click', async () => {
      try {
        const code = await EPW.Sync.createCode();
        renderSyncModal();
        toast('동기화 코드를 만들었어요. 다른 기기에 붙여넣으세요.', 'ok');
      } catch (e) {
        toast(String(e.message || e), 'err');
      }
    });
    $('#btnJoinCode').addEventListener('click', async () => {
      try {
        const code = EPW.Sync.connect($('#syncJoinInput').value);
        $('#syncJoinInput').value = '';
        const res = await EPW.Sync.pull();
        await EPW.Sync.push();
        renderSyncModal();
        renderAll();
        toast(res.applied ? '연결 완료 · ' + (res.device || '다른 기기') + ' 데이터를 받았어요' : '연결했어요. 이 기기 데이터를 올렸습니다.', 'ok');
      } catch (e) {
        toast(String(e.message || e), 'err');
      }
    });
    $('#btnCopyCode').addEventListener('click', async () => {
      const code = EPW.Sync.status().code;
      if (!code) return;
      const ok = await copyText(code);
      toast(ok ? '코드를 복사했어요' : '복사 실패 — 길게 눌러 복사해 주세요', ok ? 'ok' : 'err');
    });
    $('#btnSyncNow').addEventListener('click', async () => {
      try {
        const res = await EPW.Sync.syncNow();
        await afterSync(res, '동기화 완료');
      } catch (e) {
        toast(String(e.message || e), 'err');
      }
    });
    $('#btnSyncPush').addEventListener('click', async () => {
      try {
        await EPW.Sync.push();
        renderSyncModal();
        toast('이 기기 데이터를 올렸어요', 'ok');
      } catch (e) {
        toast(String(e.message || e), 'err');
      }
    });
    $('#btnSyncPull').addEventListener('click', async () => {
      try {
        const res = await EPW.Sync.pull();
        await afterSync(res, '받기 완료');
      } catch (e) {
        toast(String(e.message || e), 'err');
      }
    });
    $('#chkAutoSync').addEventListener('change', (e) => {
      EPW.Sync.setAuto(e.target.checked);
      toast(e.target.checked ? '화면 복귀 시 자동 동기화를 켰어요' : '자동 동기화를 껐어요');
    });
    $('#btnSyncDisconnect').addEventListener('click', async () => {
      const ok = await confirmDialog('연결 해제', '동기화 코드 연결만 끊습니다. 카드와 기록은 이 기기에 그대로 남아요.', '해제', true);
      if (!ok) return;
      EPW.Sync.disconnect();
      renderSyncModal();
      toast('연결을 해제했어요');
    });

    // 정보
    $('#btnWipeAll').addEventListener('click', async () => {
      const ok = await confirmDialog('모두 지우기', '이 브라우저에 저장된 카드·회독 기록·동기화 코드를 모두 지웁니다. 되돌릴 수 없어요.', '모두 지우기', true);
      if (!ok) return;
      S.clearAll();
      ui.blanks = Object.create(null);
      ui.status = Object.create(null);
      closeModal('modalInfo');
      renderAll();
      toast('이 기기의 자료를 모두 지웠어요');
    });
    $('#btnClearExample').addEventListener('click', async () => {
      if (!S.state.subjects.some((s) => s.example)) {
        toast('예시 과목이 없어요');
        return;
      }
      S.clearExample();
      S.save();
      renderAll();
      closeModal('modalInfo');
      toast('예시를 지웠어요', 'ok');
    });
    $('#btnCheckUpdate').addEventListener('click', async () => {
      const r = await EPW.Update.check(true);
      toast(r && r.version ? '최신 버전 v' + r.version : '업데이트 확인을 마쳤어요');
    });

    // 모바일 내비
    $('#mobileNav').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-nav]');
      if (!b) return;
      const nav = b.dataset.nav;
      if (nav === 'card' || nav === 'blank') {
        setMode(nav);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (nav === 'add') {
        openMaterial('file');
      } else if (nav === 'subjects') {
        openSubjectsSheet();
      } else if (nav === 'more') {
        openMoreSheet();
      }
    });

    // 다른 탭에서 바뀌면 따라가기
    window.addEventListener('storage', (e) => {
      if (e.key === S.KEYS.state && e.newValue) {
        S.load();
        renderAll();
      }
    });

    document.addEventListener('epw:save-error', () => {
      toast('저장 공간이 부족해 저장하지 못했어요. JSON 백업 후 오래된 과목을 정리해 주세요.', 'err');
    });

    // 자동 동기화 (화면 복귀)
    document.addEventListener('visibilitychange', async () => {
      const s = EPW.Sync.status();
      if (document.visibilityState === 'visible' && s.connected && s.auto) {
        try {
          const res = await EPW.Sync.syncNow();
          if (res && res.applied) renderAll();
        } catch (e) {}
      }
    });
  }

  /* ---------------- 시작 ---------------- */
  function init() {
    S.load();
    EPW.Sync.load();
    bind();
    renderAll();
    EPW.Update.init().catch(() => {});
    if (!window.matchMedia('(min-width: 721px)').matches) {
      $('#btnStorageInfo').classList.add('compact');
    }
    const fv = document.getElementById('footVersion');
    if (fv) fv.textContent = EPW.Update.version;

    // PWA 바로가기 (?action=add, ?mode=blank)
    const params = new URLSearchParams(location.search);
    if (params.get('action') === 'add') setTimeout(() => openMaterial('file'), 260);
    if (params.get('mode') === 'blank') setTimeout(() => setMode('blank'), 260);

    // 콘솔에서 상태를 확인할 수 있게 (개발/검수용)
    window.__examPrep = { ui, renderAll, Store: S };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window.EPW);
