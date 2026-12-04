/* =========================================================
   print.js — A4 페이지 나누기 · 인쇄 · PDF 파일 저장
   · 미리보기와 인쇄/PDF 결과가 같도록 같은 DOM을 쓴다.
   · PDF는 html2canvas + jsPDF (한글은 화면 그대로 그려지므로 깨지지 않음)
   ========================================================= */
window.EPW = window.EPW || {};
(function (EPW) {
  'use strict';

  const A4 = { w: 210, h: 297, margin: 14 };
  const PX_PER_MM = 96 / 25.4;
  const CONTENT_MM = A4.h - A4.margin * 2;

  function esc(s) {
    return EPW.Parser.escapeHtml(s);
  }

  function kw(text, keywords, mode) {
    const segs = EPW.Parser.segment(text, keywords);
    return segs
      .map((s) => {
        if (s.type === 'text') return esc(s.v);
        if (mode === 'blank') return '<span class="p-blank">&nbsp;</span>';
        return '<span class="p-kw">' + esc(s.v) + '</span>';
      })
      .join('');
  }

  function ddayText() {
    const d = EPW.Store.dday();
    if (!d.set) return '';
    const date = EPW.Store.state.examDate || '';
    return '시험일 ' + date + ' (' + d.label + ')';
  }

  function todayText() {
    const d = new Date();
    return d.getFullYear() + '. ' + (d.getMonth() + 1) + '. ' + d.getDate() + '.';
  }

  function subjectMeta(s, p) {
    const bits = [];
    bits.push('단원 ' + s.units.length);
    bits.push('카드 ' + p.total);
    bits.push('회독 ' + p.percent + '%');
    const dd = ddayText();
    if (dd) bits.push(dd);
    bits.push('만든 날 ' + todayText());
    return bits.join(' · ');
  }

  function itemHTML(it, mode, opts) {
    const termIsKw = it.term && it.keywords.indexOf(it.term) >= 0;
    const term = it.term
      ? '<span class="p-term">' + (mode === 'blank' && termIsKw ? '<span class="p-blank">&nbsp;</span>' : esc(it.term)) + '</span>'
      : '';
    const body = kw(it.body, it.keywords, mode);
    const star = it.star ? '<span class="p-star">★</span>' : '';
    let rounds = '';
    if (opts.rounds) {
      const marks = it.rounds.map((v, i) => (v ? '①②③'[i] : '○')).join('');
      rounds = '<span class="p-rounds">' + marks + '</span>';
    }
    const memo = opts.memo && it.memo ? '<div class="p-memo" style="font-size:8pt;color:#7c847c">메모: ' + esc(it.memo) + '</div>' : '';
    return '<div class="p-item">' + term + '<span class="p-body">' + body + '</span> ' + star + rounds + memo + '</div>';
  }

  function unitAnswersHTML(u) {
    const lines = [];
    u.items.forEach((it) => {
      const kws = it.keywords.length ? it.keywords.join(', ') : it.term;
      if (!kws) return;
      lines.push('<li>' + esc(kws) + '</li>');
    });
    if (!lines.length) return '';
    return '<div class="p-ans-box"><b>이 단원 빈칸 정답</b><ol>' + lines.join('') + '</ol></div>';
  }

  /**
   * host 안에 A4 .paper 들을 만든다.
   * @returns {{pages: HTMLElement[], count: number}}
   */
  function build(host, opts) {
    const o = Object.assign(
      { mode: 'card', scope: 'current', starOnly: false, memo: false, rounds: false },
      opts || {}
    );
    const st = EPW.Store.state;
    let subjects = st.subjects.slice();
    if (o.scope === 'current') {
      const cur = EPW.Store.getSubject(st.ui.activeSubjectId);
      subjects = cur ? [cur] : [];
    }

    if (o.starOnly) {
      subjects = subjects
        .map((s) => ({
          id: s.id,
          name: s.name,
          color: s.color,
          units: s.units
            .map((u) => ({ title: u.title, items: u.items.filter((it) => it.star) }))
            .filter((u) => u.items.length)
        }))
        .filter((s) => s.units.length);
    }

    host.innerHTML = '';

    const papers = [];
    let ctx = null;

    function makePage(subjectName, continued) {
      const paper = document.createElement('div');
      paper.className = 'paper';
      const doc = document.createElement('div');
      doc.className = 'p-doc';
      paper.appendChild(doc);
      if (continued && subjectName) {
        const rh = document.createElement('div');
        rh.className = 'p-runhead';
        rh.style.cssText = 'font-size:7.8pt;color:#8a918a;border-bottom:.5pt solid #dfe3de;padding-bottom:3pt;margin-bottom:7pt;display:flex;justify-content:space-between';
        rh.innerHTML = '<span>' + esc(subjectName) + ' (계속)</span><span>시험 정리 노트</span>';
        doc.appendChild(rh);
      }
      host.appendChild(paper);
      papers.push(paper);
      ctx = { paper: paper, doc: doc, subjectName: subjectName };
      return ctx;
    }

    function addNode(node) {
      if (!ctx) makePage('', false);
      ctx.doc.appendChild(node);
      const max = CONTENT_MM * PX_PER_MM - 14;
      if (ctx.doc.scrollHeight > max && ctx.doc.children.length > 1) {
        ctx.doc.removeChild(node);
        makePage(ctx.subjectName, true);
        ctx.doc.appendChild(node);
      }
    }

    // 표지 헤더
    const head = document.createElement('div');
    head.className = 'p-head';
    const nSubjects = subjects.length;
    const totalCards = subjects.reduce((n, s) => n + s.units.reduce((m, u) => m + u.items.length, 0), 0);
    head.innerHTML =
      '<div><h1>' +
      (o.scope === 'current' && subjects[0] ? esc(subjects[0].name) : '시험 정리 노트') +
      '</h1><div style="font-size:8.4pt;color:#5c635c;margin-top:2pt">' +
      (o.mode === 'blank' ? '빈칸 시험지' : o.mode === 'answer' ? '정답 포함 해설' : '요약 카드') +
      ' · 과목 ' + nSubjects + ' · 카드 ' + totalCards +
      (o.starOnly ? ' · 헷갈림만' : '') +
      '</div></div>' +
      '<div class="p-meta">' + esc(ddayText() || '') + '<br />' + todayText() + ' · 내 기기에만 저장됨</div>';
    papers.length ? null : makePage(subjects[0] ? subjects[0].name : '', false);
    ctx.doc.appendChild(head);

    subjects.forEach((s, si) => {
      const p = EPW.Store.subjectProgress(s);
      if (si > 0) makePage(s.name, false);

      if (si > 0) {
        const t = document.createElement('h2');
        t.className = 'p-subject';
        t.textContent = s.name;
        const m = document.createElement('div');
        m.className = 'p-submeta';
        m.textContent = subjectMeta(s, p);
        addNode(t);
        addNode(m);
      } else if (subjects.length > 1) {
        ctx.doc.appendChild(Object.assign(document.createElement('div'), { className: 'p-submeta', textContent: s.name }));
      }

      s.units.forEach((u) => {
        const h = document.createElement('div');
        h.className = 'p-unit';
        h.innerHTML = '<h3>' + esc(u.title) + '</h3>';
        addNode(h);
        u.items.forEach((it) => {
          const w = document.createElement('div');
          w.innerHTML = itemHTML(it, o.mode, o);
          addNode(w.firstElementChild);
        });
        if (o.mode === 'answer') {
          const html = unitAnswersHTML(u);
          if (html) {
            const w = document.createElement('div');
            w.innerHTML = html;
            addNode(w.firstElementChild);
          }
        }
      });
    });

    if (!papers.length) {
      makePage('', false);
      const empty = document.createElement('div');
      empty.className = 'p-empty-unit';
      empty.textContent = '출력할 카드가 없습니다. 자료를 먼저 추가해 주세요.';
      ctx.doc.appendChild(empty);
    }

    // 꼬리말 (페이지 번호)
    papers.forEach((paper, i) => {
      const f = document.createElement('div');
      f.className = 'p-foot';
      f.style.cssText =
        'position:absolute;left:14mm;right:14mm;bottom:9mm;margin:0;padding-top:4pt;border-top:.5pt solid #dfe3de;display:flex;justify-content:space-between;font-size:7.2pt;color:#8b928b';
      f.innerHTML = '<span>내가 올린 자료만으로 만든 노트 · 서버 전송 0%</span><span>' + (i + 1) + ' / ' + papers.length + '</span>';
      paper.style.position = 'relative';
      paper.appendChild(f);
    });

    return { pages: papers, count: papers.length };
  }

  /* ---------------- 인쇄 ---------------- */
  function printNow(host) {
    const root = document.getElementById('printRoot');
    root.innerHTML = '';
    Array.prototype.forEach.call(host.querySelectorAll('.paper'), (p) => {
      root.appendChild(p.cloneNode(true));
    });
    document.body.classList.add('printing');
    window.setTimeout(() => {
      try {
        window.print();
      } finally {
        window.setTimeout(() => document.body.classList.remove('printing'), 400);
      }
    }, 60);
  }

  /* ---------------- PDF 파일 저장 ---------------- */
  let busy = false;

  async function downloadPdf(host, name, onProgress) {
    if (busy) throw new Error('이미 PDF를 만들고 있어요.');
    if (!window.html2canvas) throw new Error('PDF 도구를 불러오지 못했어요. 인쇄로 저장해 주세요.');
    if (!window.jspdf || !window.jspdf.jsPDF) throw new Error('PDF 도구를 불러오지 못했어요. 인쇄로 저장해 주세요.');

    busy = true;
    const holder = document.createElement('div');
    holder.id = 'pdfRenderHost';
    holder.style.cssText =
      'position:fixed;left:-12000px;top:0;width:210mm;background:#fff;z-index:-1;';
    document.body.appendChild(holder);

    // 인쇄와 똑같은 마크업을 transform 없이 다시 그린다
    const styleFix = document.createElement('style');
    styleFix.textContent = '#pdfRenderHost .paper{transform:none !important;zoom:1 !important;margin:0 !important;box-shadow:none !important;}';
    document.head.appendChild(styleFix);

    try {
      const papers = Array.prototype.slice.call(host.querySelectorAll('.paper'));
      Array.prototype.forEach.call(papers, (p) => holder.appendChild(p.cloneNode(true)));

      const { jsPDF } = window.jspdf;
      const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
      const nodes = Array.prototype.slice.call(holder.querySelectorAll('.paper'));

      for (let i = 0; i < nodes.length; i += 1) {
        if (onProgress) onProgress(i + 1, nodes.length, '페이지를 그리고 있어요');
        const canvas = await window.html2canvas(nodes[i], {
          scale: 2,
          backgroundColor: '#ffffff',
          useCORS: false,
          logging: false,
          windowWidth: nodes[i].scrollWidth
        });
        const img = canvas.toDataURL('image/jpeg', 0.92);
        if (i > 0) pdf.addPage('a4', 'portrait');
        pdf.addImage(img, 'JPEG', 0, 0, A4.w, A4.h, undefined, 'FAST');
        await new Promise((r) => setTimeout(r, 30));
      }

      if (onProgress) onProgress(nodes.length, nodes.length, '파일을 저장하고 있어요');
      pdf.save(name || '시험정리노트.pdf');
      return { pages: nodes.length };
    } finally {
      busy = false;
      holder.remove();
      styleFix.remove();
    }
  }

  EPW.Print = {
    build,
    printNow,
    downloadPdf,
    isBusy: () => busy,
    A4: A4
  };
})(window.EPW);
