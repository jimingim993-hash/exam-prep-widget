/* =========================================================
   pdf-extract.js — PDF 텍스트를 브라우저 안에서만 뽑는다.
   · pdfjs-dist 로컬 번들 (vendor/pdfjs) 사용, 네트워크 전송 없음
   · 줄 복원 → 머리말/쪽번호 제거 → 원문 그대로 반환
   ========================================================= */
window.EPW = window.EPW || {};
(function (EPW) {
  'use strict';

  let workerReady = false;

  function lib() {
    const pdfjs = window.pdfjsLib || window['pdfjs-dist/build/pdf'];
    if (!pdfjs) throw new Error('PDF 엔진을 불러오지 못했어요. vendor/pdfjs 파일이 있는지 확인해 주세요.');
    if (!workerReady) {
      try {
        pdfjs.GlobalWorkerOptions.workerSrc = 'vendor/pdfjs/pdf.worker.min.js';
      } catch (e) {}
      workerReady = true;
    }
    return pdfjs;
  }

  /* 페이지의 textContent → 시각적 줄 복원 */
  function linesFromPage(textContent) {
    const items = (textContent.items || []).filter((it) => it && typeof it.str === 'string');
    const lines = [];
    let cur = null;

    items.forEach((it) => {
      const y = it.transform ? it.transform[5] : 0;
      const x = it.transform ? it.transform[4] : 0;
      const h = it.height || 10;
      const w = it.width || 0;

      if (!cur || Math.abs(y - cur.y) > Math.max(2.2, h * 0.42)) {
        cur = { y: y, parts: [it.str], lastX: x + w, h: h };
        lines.push(cur);
      } else {
        const gap = x - cur.lastX;
        const joined = cur.parts.join('');
        const needSpace = gap > Math.max(1.1, h * 0.12);
        if (needSpace && joined && !/\s$/.test(joined) && !/^\s/.test(it.str)) {
          cur.parts.push(' ');
        }
        cur.parts.push(it.str);
        cur.lastX = x + w;
      }
      if (it.hasEOL) cur = null;
    });

    return lines
      .map((l) => ({ text: l.parts.join('').replace(/\s+/g, ' ').trim(), y: l.y, h: l.h }))
      .filter((l) => l.text);
  }

  /* 줄 사이 간격으로 문단 구분을 살린다 */
  function pageToText(lines) {
    if (!lines.length) return '';
    const gaps = [];
    for (let i = 1; i < lines.length; i += 1) gaps.push(Math.abs(lines[i - 1].y - lines[i].y));
    gaps.sort((a, b) => a - b);
    const median = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 14;
    const threshold = median * 1.52;

    const out = [];
    lines.forEach((l, i) => {
      if (i > 0 && Math.abs(lines[i - 1].y - l.y) > threshold) out.push('');
      out.push(l.text);
    });
    return out.join('\n');
  }

  async function extract(file, opts) {
    const o = opts || {};
    const pdfjs = lib();
    const buf = await file.arrayBuffer();
    const data = new Uint8Array(buf);

    let doc;
    try {
      doc = await pdfjs.getDocument({
        data: data,
        isEvalSupported: false,
        useSystemFonts: true,
        disableFontFace: false
      }).promise;
    } catch (e) {
      const msg = String((e && e.message) || e);
      if (/password|Password/i.test(msg)) throw new Error('암호가 걸린 PDF예요. 암호를 푼 파일로 다시 올려 주세요.');
      throw new Error('PDF를 여는 데 실패했어요. (' + msg.slice(0, 120) + ')');
    }

    const pages = [];
    let emptyPages = 0;
    for (let p = 1; p <= doc.numPages; p += 1) {
      if (o.signal && o.signal.aborted) {
        try { doc.destroy(); } catch (e) {}
        throw new Error('취소됨');
      }
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      const lines = linesFromPage(tc);
      const pageText = pageToText(lines);
      if (!pageText.trim()) emptyPages += 1;
      pages.push(pageText);
      try { page.cleanup(); } catch (e) {}
      if (o.onProgress) o.onProgress(p, doc.numPages);
    }

    const raw = pages.join('\n\n');
    const cleaned = EPW.Parser.cleanupExtracted(raw, doc.numPages);
    try { doc.destroy(); } catch (e) {}

    return {
      text: cleaned,
      rawText: raw,
      pageCount: doc.numPages,
      charCount: cleaned.length,
      emptyPages: emptyPages,
      scanned: cleaned.trim().length < 40
    };
  }

  /* txt / md 읽기 (UTF-8 우선, 깨지면 EUC-KR) */
  async function readTextFile(file) {
    const buf = await file.arrayBuffer();
    let text = new TextDecoder('utf-8', { fatal: false }).decode(buf);
    const bad = (text.match(/\ufffd/g) || []).length;
    if (bad > 2 && bad / Math.max(1, text.length) > 0.004) {
      try {
        text = new TextDecoder('euc-kr').decode(buf);
      } catch (e) {}
    }
    return {
      text: EPW.Parser.normalize(text),
      pageCount: null,
      charCount: text.length,
      scanned: false
    };
  }

  EPW.Pdf = { extract, readTextFile };
})(window.EPW);
