/* =========================================================
   parser.js — 사용자가 올린 원문만으로 카드/빈칸 만들기
   · AI 창작 없음: 원문에 있는 문자열만 잘라 쓰고, 빈칸도 원문 단어만 가린다.
   · 마크다운 / 줄글 / PDF 추출문 / 표 복사본을 모두 받아들인다.
   ========================================================= */
window.EPW = window.EPW || {};
(function (EPW) {
  'use strict';

  const BULLET_RE = /^([-*•·▪◦‣●○■□▶▷–—]|\d{1,2}[.)]|[①-⑳]|[가-힣][.)]|[a-zA-Z][.)])\s+(.*)$/;
  const MD_HEAD_RE = /^(#{1,6})\s*(.+?)\s*#*$/;
  const KR_HEAD_RE = /^(?:제\s*)?(\d{1,2})\s*(?:장|절|강|과|단원|주차|차시)\b\s*[.:)]?\s*(.*)$/;
  const ROMAN_HEAD_RE = /^([ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]|[IVX]{1,4})\s*[.)]\s*(\S.*)$/;
  const BRACKET_HEAD_RE = /^[\[【〔]\s*([^\[\]【】〔〕]{2,44})\s*[\]】〕]$/;
  const COLON_RE = /^([^:：]{1,44})\s*[:：]\s*(.+)$/;
  const PAGE_NO_RE = /^(?:[-–—]?\s*\d{1,3}\s*[-–—]?|[pP]\.?\s*\d{1,3}|\d{1,3}\s*\/\s*\d{1,3}|[Pp]age\s*\d{1,3}|-\s*\d+\s*-)$/;
  const SENT_END_RE = /(다|요|음|함|니까|니다|세요|죠)\s*[.!?。]?\s*$/;
  const PART_RE = /^(?:PART|CHAPTER|Chapter|Section|Topic)\s*\d*/i;

  const AUTO_STOP = new Set([
    '그리고', '그러나', '그런데', '하지만', '그러므로', '따라서', '때문에', '그래서', '또한', '즉',
    '이는', '이것은', '그것은', '저것은', '이러한', '그러한', '저러한', '이런', '그런', '저런',
    '것은', '것을', '것이', '것도', '수', '있다', '없다', '한다', '된다', '이다', '아니다',
    '위해', '위한', '대한', '대해', '통해', '관해', '대하여', '관하여', '매우', '아주', '가장',
    '다음', '경우', '때문', '그것', '이것', '저것', '사람', '사람들', '학생', '학생들', '우리',
    '여러', '다른', '같은', '모든', '각각', '보다', '에서', '으로', '에게', '부터', '까지',
    '하는', '되는', '있는', '없는', '같이', '처럼', '만큼', '정도', '그리고', '또는', '및',
    '첫째', '둘째', '셋째', '예를', '들어', '즉', '반면', '한편', '이때', '당시', '이후', '이전'
  ]);

  const KO_TAIL_RE = /(학|론|법|칙|성|화|자|제|계|관|설|용|어|문|층|단|기|율|도|상|적|의|력|감|식|형|태|질|량|값|선|점|면|부|안|화)$/;
  const PARTICLE_TAIL_RE = /(에서|에게|으로|부터|까지|처럼|보다|이라|라고|하고|이나|에는|에도|의|가|이|은|는|을|를|에|로|와|과|도|만|께|랑|야)$/;
  const VERB_TAIL_RE = /(하게|되며|된다|한다|하며|하여|되고|하는|되는|있는|없는|였던|이며|이며)$/;
  const META_LABEL = /^(용어|정의|개념|핵심|요약|포인트|예시|설명|내용|특징|정리)$/;
  const DASH_SPLIT_RE = /^(.{2,34}?)\s*(?:—|–|::?)\s*(.+)$/;

  /* ---------------- 기본 정리 ---------------- */
  function normalize(text) {
    return String(text || '')
      .replace(/\r\n?/g, '\n')
      .replace(/\u00a0/g, ' ')
      .replace(/[\u200b-\u200d\ufeff]/g, '')
      .replace(/[ \t]+$/gm, '')
      .replace(/\n{3,}/g, '\n\n');
  }

  /* PDF 추출문 후처리: 쪽번호·겹치는 머리말 제거 */
  function cleanupExtracted(text, pageCount) {
    const t = normalize(text);
    const lines = t.split('\n');
    const counts = new Map();
    const sig = (s) => s.replace(/\d+/g, '#');
    lines.forEach((l) => {
      const k = l.trim();
      if (k.length < 2 || k.length > 90) return;
      const key = sig(k);
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    const need = pageCount && pageCount >= 2 ? Math.max(2, Math.ceil(pageCount * 0.6)) : 3;
    const out = [];
    lines.forEach((raw) => {
      const line = raw.trim();
      if (!line) {
        if (out.length && out[out.length - 1] !== '') out.push('');
        return;
      }
      if (PAGE_NO_RE.test(line)) return;
      if (/^[-–—\s]*\d{1,3}\s*[-–—\s]*$/.test(line)) return;
      // 여러 쪽에 똑같이(숫자만 다르게) 나오는 줄 = 머리말/꼬리말로 본다
      if ((counts.get(sig(line)) || 0) >= need && line.length <= 70) return;
      out.push(line);
    });
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  /* ---------------- 문자열 도우미 ---------------- */
  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function dedupe(arr) {
    const seen = new Set();
    const out = [];
    arr.forEach((x) => {
      const v = String(x || '').trim();
      if (!v || v.length > 40) return;
      const k = v.replace(/\s+/g, ' ').toLowerCase();
      if (seen.has(k)) return;
      seen.add(k);
      out.push(v);
    });
    return out;
  }

  function extractBrackets(text, bag) {
    return text.replace(/[\[［]\s*([^\[\]［］]{1,36}?)\s*[\]］]/g, (m, inner) => {
      const v = inner.trim();
      if (v && !/^[\d\s.,~-]+$/.test(v)) bag.push(v);
      return v;
    });
  }

  function extractBold(text, bag) {
    let out = text.replace(/(\*\*|__)(.+?)\1/g, (m, mark, inner) => {
      const v = inner.trim();
      if (v && v.length <= 40) bag.push(v);
      return v;
    });
    out = out.replace(/`([^`]{1,40})`/g, (m, inner) => {
      const v = inner.trim();
      if (v && v.length <= 40) bag.push(v);
      return v;
    });
    return out;
  }

  function isSentenceLike(s) {
    return SENT_END_RE.test(s) || /[.!?。]$/.test(s);
  }

  function looksLikeTerm(left) {
    const v = left.trim();
    if (!v || v.length > 34) return false;
    if (/[.!?。]$/.test(v)) return false;
    if (SENT_END_RE.test(v)) return false;
    if (/^[-*•·]/.test(v)) return false;
    if ((v.match(/\s/g) || []).length > 5) return false;
    return true;
  }

  /* 원문에 실제로 있는 단어 중에서만 고른다 (창작 없음) */
  function autoKeyword(text) {
    const tokens = String(text)
      .split(/[\s,.;:!?()\[\]{}"'“”‘’·…、,/]+/)
      .map((t) => t.replace(/^[-–—]+|[-–—]+$/g, ''))
      .filter((t) => t.length >= 2 && t.length <= 20);
    let best = '';
    let bestScore = 0;
    tokens.forEach((tok) => {
      if (/^[\d.~%-]+$/.test(tok)) return;
      if (AUTO_STOP.has(tok)) return;
      if (/^[A-Za-z]{1,3}$/.test(tok)) return;
      let score = tok.length * 1.0;
      if (/[가-힣]/.test(tok)) score += 1.6;
      if (KO_TAIL_RE.test(tok)) score += 1.8;
      if (tok.length >= 3 && PARTICLE_TAIL_RE.test(tok)) score -= 2.2;
      if (tok.length >= 3 && VERB_TAIL_RE.test(tok)) score -= 1.8;
      if (/^[A-Za-z][A-Za-z\s]+$/.test(tok)) score -= 0.6;
      if (tokens.length > 40) score -= 0.4;
      if (score > bestScore) {
        bestScore = score;
        best = tok;
      }
    });
    return best;
  }

  /* ---------------- 항목 만들기 ---------------- */
  function makeItem(rawText, opts) {
    const o = opts || {};
    let text = String(rawText || '').trim();
    text = text.replace(/^[-–—]\s*/, '').trim();
    if (!text) return null;

    const bag = [];
    text = extractBrackets(text, bag);
    text = extractBold(text, bag);
    text = text.replace(/\s{2,}/g, ' ').trim();

    let term = '';
    let body = text;
    let m = text.match(COLON_RE);
    if (m && looksLikeTerm(m[1])) {
      term = m[1].trim();
      body = m[2].trim();
      // "용어: 도식 — 설명" 처럼 라벨 뒤에 실제 용어가 오는 경우
      if (META_LABEL.test(term)) {
        const d = body.match(DASH_SPLIT_RE);
        if (d) {
          term = d[1].trim();
          body = d[2].trim();
        } else {
          term = '';
        }
      }
      if (term) {
        if (!bag.length) bag.push(term);
        if (!bag.some((k) => k === term) && term.length <= 30) bag.push(term);
      }
    }

    // "1) 내용" 처럼 남은 번호 제거
    body = body.replace(/^[①-⑳]\s*/, '').trim();

    let keywords = dedupe(bag).filter((k) => body.indexOf(k) >= 0 || term.indexOf(k) >= 0);
    if (!keywords.length) {
      const auto = autoKeyword(body);
      if (auto) keywords = [auto];
    }
    if (!body && term) body = term;

    return {
      term: term,
      body: body,
      keywords: keywords,
      _raw: text,
      _forcedTerm: !!term
    };
  }

  /* ---------------- 제목 판정 ---------------- */
  function headingOf(line, ctx) {
    let m = line.match(MD_HEAD_RE);
    if (m) return { title: m[2].trim(), level: m[1].length };

    m = line.match(KR_HEAD_RE);
    if (m) {
      const rest = (m[2] || '').trim();
      const title = rest ? m[1] + '. ' + rest : m[1] + '장';
      return { title: title, level: 1 };
    }

    m = line.match(ROMAN_HEAD_RE);
    if (m && !isSentenceLike(line) && line.length <= 40) return { title: line.trim(), level: 1 };

    m = line.match(BRACKET_HEAD_RE);
    if (m && m[1].trim().length >= 2 && !isSentenceLike(m[1])) return { title: m[1].trim(), level: 2 };

    if (PART_RE.test(line) && line.length <= 60) return { title: line.trim(), level: 1 };

    // 번호 + 짧은 제목 (PDF 처럼 불릿이 사라진 줄글에서도 소제목을 찾는다)
    const nm = line.match(/^(\d{1,2})[.)]\s+(\S.*)$/);
    if (nm && line.length <= 30 && !COLON_RE.test(line) && !isSentenceLike(line) && !/[?!]$/.test(line)) {
      return { title: line.trim(), level: 2 };
    }
    if (ctx && ctx.prevBlank && line.length <= 24 && !BULLET_RE.test(line) && !isSentenceLike(line) && !COLON_RE.test(line)) {
      return { title: line.trim(), level: 2 };
    }
    return null;
  }

  /* ---------------- 본 파서 ---------------- */
  function parse(rawText, opts) {
    const o = Object.assign({ splitSentences: true, autoKeyword: true }, opts || {});
    const text = normalize(rawText);
    const lines = text.split('\n');

    const units = [];
    let currentUnit = null;

    const ensureUnit = (title) => {
      const u = { title: title || '정리', items: [] };
      units.push(u);
      currentUnit = u;
      return u;
    };

    const pushItem = (raw) => {
      const item = makeItem(raw);
      if (!item) return null;
      if (!item.body || item.body.length < 2) return null;
      if (!currentUnit) ensureUnit('정리');
      const dup = currentUnit.items.find((x) => x.body === item.body && x.term === item.term);
      if (dup) return null;
      currentUnit.items.push(item);
      return item;
    };

    let prevBlank = true;
    let lastItem = null;
    let blockBuf = [];

    const flushBlock = () => {
      if (!blockBuf.length) return;
      const block = blockBuf.join(' ').replace(/\s+/g, ' ').trim();
      blockBuf = [];
      if (!block) return;
      if (o.splitSentences) {
        const parts = block.split(/(?<=[.!?。])\s+/);
        parts.forEach((p) => {
          const t = p.trim();
          if (t) pushItem(t);
        });
      } else {
        pushItem(block);
      }
    };

    for (let i = 0; i < lines.length; i += 1) {
      const rawLine = lines[i];
      const line = rawLine.trim();
      const nextNonEmpty = (() => {
        for (let j = i + 1; j < lines.length; j += 1) {
          if (lines[j].trim()) return lines[j].trim();
        }
        return '';
      })();

      if (!line) {
        flushBlock();
        prevBlank = true;
        continue;
      }
      if (PAGE_NO_RE.test(line)) {
        prevBlank = true;
        continue;
      }

      // 표지 같은 짧은 꼬리말(3회 이상 반복) 은 미리 정리된 상태를 가정

      const head = headingOf(line, { prevBlank: prevBlank, next: nextNonEmpty });
      if (head) {
        flushBlock();
        ensureUnit(head.title);
        lastItem = null;
        prevBlank = false;
        continue;
      }

      const bm = line.match(BULLET_RE);
      if (bm) {
        flushBlock();
        const marker = bm[1];
        const rest = bm[2].trim();
        const item = pushItem(rest);
        lastItem = item;
        prevBlank = false;
        continue;
      }

      // 번호/불릿 없는 줄
      if (lastItem && !prevBlank) {
        const prevText = lastItem.body || '';
        if (!isSentenceLike(prevText)) {
          // 앞 문장이 끝나지 않았으면 이어 붙인다 (PDF 줄바꿈)
          const bag = [];
          let clean = extractBrackets(line, bag);
          clean = extractBold(clean, bag);
          lastItem.body = (prevText + ' ' + clean).replace(/\s+/g, ' ').trim();
          lastItem.keywords = dedupe(lastItem.keywords.concat(bag)).filter((k) => lastItem.body.indexOf(k) >= 0 || (lastItem.term || '').indexOf(k) >= 0);
          if (!lastItem.keywords.length && o.autoKeyword) {
            const auto = autoKeyword(lastItem.body);
            if (auto) lastItem.keywords = [auto];
          }
          prevBlank = false;
          continue;
        }
      }

      // 새 문단
      flushBlock();
      blockBuf.push(line);
      prevBlank = false;

      // 다음 줄이 들여쓰기/불릿이면 제목일 수 있으나 위에서 처리됨
      const nextIsBlank = !nextNonEmpty;
      if (nextIsBlank) flushBlock();
    }
    flushBlock();

    // 빈 단원/항목 정리
    const cleaned = units
      .map((u) => ({ title: u.title, items: u.items.filter((it) => it.body && it.body.length >= 2) }))
      .filter((u) => u.items.length);
    if (!cleaned.length) {
      // 구조를 못 찾은 경우: 문장 단위로라도
      return { units: [], stats: { units: 0, items: 0, keywords: 0 } };
    }

    // 단원 제목이 중복이면 합치기
    const merged = [];
    cleaned.forEach((u) => {
      const found = merged.find((x) => x.title === u.title);
      if (found) found.items = found.items.concat(u.items);
      else merged.push(u);
    });

    const stats = merged.reduce(
      (acc, u) => {
        acc.units += 1;
        u.items.forEach((it) => {
          acc.items += 1;
          acc.keywords += it.keywords.length;
        });
        return acc;
      },
      { units: 0, items: 0, keywords: 0 }
    );

    return { units: merged, stats: stats };
  }

  /* 렌더링용: 원문 문자열 속 핵심어 위치 표시 */
  function segment(text, keywords) {
    let segs = [{ type: 'text', v: String(text || '') }];
    (keywords || []).forEach((kw, idx) => {
      if (!kw) return;
      for (let i = 0; i < segs.length; i += 1) {
        const s = segs[i];
        if (s.type !== 'text') continue;
        const pos = s.v.indexOf(kw);
        if (pos < 0) continue;
        const before = s.v.slice(0, pos);
        const after = s.v.slice(pos + kw.length);
        const rep = [];
        if (before) rep.push({ type: 'text', v: before });
        rep.push({ type: 'kw', v: kw, i: idx });
        if (after) rep.push({ type: 'text', v: after });
        segs.splice(i, 1, ...rep);
        break;
      }
    });
    return segs;
  }

  EPW.Parser = {
    parse,
    normalize,
    cleanupExtracted,
    makeItem,
    autoKeyword,
    segment,
    escapeHtml,
    dedupe
  };
})(window.EPW);
