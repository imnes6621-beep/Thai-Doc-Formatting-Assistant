/*
 * app.js — Logic หลักของเว็บ Thai Doc & Formatting Assistant
 * ครบทุกความสามารถตามขอบเขต 3.1–3.7 และ 4.1–4.2
 */
(function () {
  'use strict';

  const SAMPLE_TEXT = [
    '     1. บทคัดย่อ   ',
    '    การศึกษา   และพัฒนา   เว็บแอปพลิเคชัน   Thai Doc & Formatting Assistant   เพื่อช่วยตรวจสอบ   และเเก้ไขปัญหาการเว้นวรรคซ้ำ   การจัดย่อหน้าด้วย Spacebar   เเละเว้นวรรคส่วนเกินท้ายบรรทัด   โดยอัตโนมัติ   ',
    '',
    '$$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$',
    '',
    '[[IMG:sample_ocr_1]]',
  ].join('\n');

  const SAMPLE_IMAGES = [
    {
      id: 'sample_ocr_1',
      filename: 'table_result_02.png',
      mimeType: 'image/png',
      sizeBytes: 12400,
      source: 'sample',
      ocrText:
        'ตารางที่ 1 เปรียบเทียบเวลาการประมวลผล: Client-Side Cleaning ใช้เวลา 0.02 วินาที (0 Tokens) และ Gemini API OCR + จัดหน้าใช้เวลาเฉลี่ย 1.4 วินาทีต่อหน้า',
    },
  ];

  // State หลักของแอป
  const state = {
    rawText: SAMPLE_TEXT,
    cleanedText: '',
    aiFormattedText: null, // เมื่อผู้ใช้กดประมวลผลด้วย Gemini AI
    stats: { double: 0, leading: 0, trailing: 0, thai: 0, total: 0 },
    issues: [],
    filename: 'รายงานวิจัย_บทที่1.docx',
    fileExt: '.docx',
    originalDocxBase64: null,
    docProfile: null,
    userEditedText: false,
    images: SAMPLE_IMAGES.map((i) => ({ ...i })),
    tables: [],
    cleanedTables: [],
    formulas: [],
    aiLayoutNotes: [],
    tokenUsage: null,
    serverGeminiConfigured: false,
    serverTyphoonConfigured: false,
    userApiKey: '',
    userTyphoonKey: '',
    activeTab: 'preview',
    beforeMode: 'highlight', // 'highlight' | 'edit'
    afterMode: 'a4',         // 'a4' | 'plain'
    showTabBadge: true,
    a4Font: 'auto',
    a4Margin: 'standard',
  };

  // DOM References
  const $ = (id) => document.getElementById(id);
  const el = {
    modeTabs: document.querySelectorAll('.mode-tab'),
    panels: {
      preview: $('panelPreview'),
      'ai-ocr': $('panelAiOcr'),
      latex: $('panelLatex'),
    },
    btnApiStatus: $('btnApiStatus'),
    apiStatusText: $('apiStatusText'),
    btnTopUpload: $('btnTopUpload'),
    btnTopExport: $('btnTopExport'),
    exportMenu: $('exportMenu'),
    dropzone: $('dropzone'),
    fileInput: $('fileInput'),
    fileStatusCard: $('fileStatusCard'),
    fileStatusTitle: $('fileStatusTitle'),
    fileStatusSub: $('fileStatusSub'),
    preserveBanner: $('preserveBanner'),
    optDouble: $('optDouble'),
    optLeading: $('optLeading'),
    optTrailing: $('optTrailing'),
    optThai: $('optThai'),
    optPreserveOriginal: $('optPreserveOriginal'),
    badgeDouble: $('badgeDouble'),
    badgeLeading: $('badgeLeading'),
    badgeTrailing: $('badgeTrailing'),
    badgeThai: $('badgeThai'),
    badgePreserve: $('badgePreserve'),
    optAiOcr: $('optAiOcr'),
    optAiFormula: $('optAiFormula'),
    optAiFormat: $('optAiFormat'),
    badgeAiFormat: $('badgeAiFormat'),
    badgeImages: $('badgeImages'),
    badgeFormulas: $('badgeFormulas'),
    aiModelSelect: $('aiModelSelect'),
    btnRunGemini: $('btnRunGemini'),
    btnRunGeminiLabel: $('btnRunGeminiLabel'),
    statDouble: $('statDouble'),
    statLeading: $('statLeading'),
    statTrailing: $('statTrailing'),
    statFormulas: $('statFormulas'),
    btnClearAll: $('btnClearAll'),
    btnLoadSample: $('btnLoadSample'),
    btnCopyText: $('btnCopyText'),
    btnDownloadTxt: $('btnDownloadTxt'),
    btnDownloadDocx: $('btnDownloadDocx'),
    beforeIssueBadge: $('beforeIssueBadge'),
    fileExtBadge: $('fileExtBadge'),
    btnBeforeHighlight: $('btnBeforeHighlight'),
    btnBeforeEdit: $('btnBeforeEdit'),
    beforeHighlightView: $('beforeHighlightView'),
    rawInput: $('rawInput'),
    beforeImagesTray: $('beforeImagesTray'),
    afterStatusBadge: $('afterStatusBadge'),
    optShowTabBadge: $('optShowTabBadge'),
    btnAfterA4: $('btnAfterA4'),
    btnAfterPlain: $('btnAfterPlain'),
    a4Sheet: $('a4Sheet'),
    plainAfterView: $('plainAfterView'),
    beforePaper: $('beforePaper'),
    afterPaper: $('afterPaper'),
    beforeRuler: $('beforeRuler'),
    afterRuler: $('afterRuler'),
    a4Desk: $('a4Desk'),
    a4FontQuick: $('a4FontQuick'),
    a4MarginQuick: $('a4MarginQuick'),
    a4ZoomSelect: $('a4ZoomSelect'),
    a4FontSelect: $('a4FontSelect'),
    a4MarginSelect: $('a4MarginSelect'),
    aiLayoutNotesList: $('aiLayoutNotesList'),
    btnAddOcrImage: $('btnAddOcrImage'),
    ocrImageInput: $('ocrImageInput'),
    ocrGallery: $('ocrGallery'),
    latexCountBadge: $('latexCountBadge'),
    formulaList: $('formulaList'),
    latexEditorInput: $('latexEditorInput'),
    latexLivePreview: $('latexLivePreview'),
    btnInsertFormula: $('btnInsertFormula'),
    btnCopyLatex: $('btnCopyLatex'),
    tokenStatusText: $('tokenStatusText'),
    apiModal: $('apiModal'),
    btnCloseModal: $('btnCloseModal'),
    userApiKeyInput: $('userApiKeyInput'),
    userTyphoonKeyInput: $('userTyphoonKeyInput'),
    modalServerHint: $('modalServerHint'),
    btnClearApiKey: $('btnClearApiKey'),
    btnSaveApiKey: $('btnSaveApiKey'),
    toastContainer: $('toastContainer'),
  };

  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
  const esc = (s) => String(s || '').replace(/[&<>"]/g, (m) => ESC[m]);

  function showToast(msg, variant = 'default') {
    const node = document.createElement('div');
    node.className = `toast${variant !== 'default' ? ` toast--${variant}` : ''}`;
    node.textContent = msg;
    el.toastContainer.appendChild(node);
    setTimeout(() => {
      node.style.opacity = '0';
      node.style.transition = 'opacity 0.2s';
      setTimeout(() => node.remove(), 220);
    }, 2800);
  }

  function formatBytes(bytes) {
    if (!bytes) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  function getCleanerOptions() {
    return {
      double: el.optDouble.checked,
      leading: el.optLeading.checked,
      trailing: el.optTrailing.checked,
      thai: el.optThai.checked,
    };
  }

  function getActiveOutputText() {
    return state.aiFormattedText !== null ? state.aiFormattedText : state.cleanedText;
  }

  // สำหรับ Copy Text และ .txt: แทนที่แท็ก [[IMG:id]] และ [[TBL:id]] ให้เป็นข้อความที่อ่านง่าย
  function getPlainExportText() {
    return getActiveOutputText()
      .replace(/\[\[IMG:([^\]]+)\]\]/g, (_, id) => {
        const img = state.images.find((i) => i.id === id);
        if (img && img.ocrText) return img.ocrText;
        return '';
      })
      .replace(/\[\[TBL:([^\]]+)\]\]/g, (_, id) => {
        const tbl = state.cleanedTables.find((t) => t.id === id) || state.tables.find((t) => t.id === id);
        if (!tbl) return '';
        return (tbl.rows || [])
          .map((row) =>
            row
              .filter((c) => !c.hidden)
              .map((c) => String(c.text || '').replace(/\n+/g, ' '))
              .join('\t')
          )
          .join('\n');
      })
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  // ดึงสูตร LaTeX ทั้งหมดจากข้อความ ($...$ และ $$...$$)
  function extractFormulasFromText(text) {
    const found = [];
    const seen = new Set();
    const re = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g;
    let m;
    while ((m = re.exec(text))) {
      const display = m[1] !== undefined;
      const latex = (display ? m[1] : m[2]).trim();
      if (latex && !seen.has(latex)) {
        seen.add(latex);
        found.push({
          id: `f${found.length + 1}`,
          latex,
          display,
          source: 'document',
        });
      }
    }
    return found;
  }

  // ==================== CLIENT-SIDE RECOMPUTE (0 TOKEN) ====================
  function recomputeClientClean() {
    const opts = getCleanerOptions();
    const result = window.ThaiCleaner.analyze(state.rawText, opts);
    state.cleanedText = result.text;
    state.stats = { ...result.stats };
    state.issues = result.issues;

    // ทำความสะอาดช่องว่างภายในเซลล์ของตาราง Word ด้วย (คงโครงสร้างแถว/คอลัมน์/ผสานเซลล์/ไร้เส้นขอบไว้ครบ)
    state.cleanedTables = (state.tables || []).map((tbl) => ({
      id: tbl.id,
      borderless: Boolean(tbl.borderless),
      rows: (tbl.rows || []).map((row) =>
        row.map((cell) => {
          if (!cell.text) return { ...cell };
          const cRes = window.ThaiCleaner.analyze(cell.text, opts);
          state.stats.double += cRes.stats.double;
          state.stats.leading += cRes.stats.leading;
          state.stats.trailing += cRes.stats.trailing;
          state.stats.thai += cRes.stats.thai;
          state.stats.total += cRes.stats.total;
          return { ...cell, text: cRes.text };
        })
      ),
    }));

    // ผสานสูตรที่พบในข้อความกับสูตรจาก Word/OCR
    const textFormulas = extractFormulasFromText(getActiveOutputText());
    const merged = [...textFormulas];
    const known = new Set(merged.map((f) => f.latex));
    for (const f of state.formulas) {
      if (f.source !== 'document' && !known.has(f.latex)) {
        merged.push(f);
        known.add(f.latex);
      }
    }
    state.formulas = merged;

    renderAll();
  }

  // ==================== RENDERING ====================
  function renderStats() {
    const s = state.stats;
    el.badgeDouble.textContent = `${s.double} จุด`;
    el.badgeLeading.textContent = `${s.leading} จุด`;
    el.badgeTrailing.textContent = `${s.trailing} จุด`;
    el.badgeThai.textContent = `${s.thai} จุด`;

    el.statDouble.textContent = String(s.double);
    el.statLeading.textContent = String(s.leading);
    el.statTrailing.textContent = String(s.trailing);
    el.statFormulas.textContent = String(state.formulas.length);

    el.badgeImages.textContent = `${state.images.length} รูป`;
    el.badgeFormulas.textContent = `${state.formulas.length} สูตร`;
    el.latexCountBadge.textContent = `${state.formulas.length} สูตร`;

    el.beforeIssueBadge.textContent =
      s.total > 0 ? `พบจุดผิดพลาด ${s.total} จุด` : 'ไม่พบจุดผิดพลาด';
    el.beforeIssueBadge.className = s.total > 0 ? 'badge badge--danger' : 'badge badge--success';
    el.fileExtBadge.textContent = state.fileExt;
  }

  function renderTableHtml(tblObj, editable = false) {
    if (!tblObj || !Array.isArray(tblObj.rows) || tblObj.rows.length === 0) return '';
    const maxCols = tblObj.rows.reduce(
      (max, row) => Math.max(max, row.reduce((sum, c) => sum + (c.hidden ? 0 : (c.colspan || 1)), 0)),
      0
    );
    const isWide = maxCols >= 10;
    const isBorderless = Boolean(tblObj.borderless);

    const rowsHtml = tblObj.rows
      .map((row, rowIdx) => {
        const isHeaderRow =
          !isBorderless &&
          (rowIdx === 0 || (rowIdx === 1 && row.every((c) => c.hidden || String(c.text || '').length <= 3)));
        const cellsHtml = row
          .map((cell, colIdx) => {
            if (cell.hidden) return '';
            const tag = isHeaderRow ? 'th' : 'td';
            const cs = cell.colspan > 1 ? ` colspan="${cell.colspan}"` : '';
            const rs = cell.rowspan > 1 ? ` rowspan="${cell.rowspan}"` : '';
            const alignStyle = cell.align && cell.align !== 'left' ? ` style="text-align:${esc(cell.align)}"` : '';
            const cellText = String(cell.text || '');
            const hasImageTag = /\[\[IMG:[^\]]+\]\]/.test(cellText);
            const editAttrs =
              editable && !hasImageTag
                ? ` contenteditable="true" spellcheck="false" data-tbl-id="${esc(tblObj.id)}" data-row="${rowIdx}" data-col="${colIdx}" title="คลิกเพื่อแก้ไขข้อความในช่องตารางนี้"`
                : '';
            const body =
              editable && !hasImageTag
                ? esc(cellText).replace(/\n/g, '<br/>')
                : cellText
                    .split('\n')
                    .map((ln) => renderInlineMath(ln))
                    .join('<br/>');
            return `<${tag}${cs}${rs}${alignStyle}${editAttrs}>${body || (editable ? '' : '&nbsp;')}</${tag}>`;
          })
          .join('');
        return `<tr>${cellsHtml}</tr>`;
      })
      .join('');

    const tblClasses = [
      'doc-table',
      editable ? 'doc-table--editable' : '',
      isBorderless ? 'doc-table--borderless' : '',
      isWide ? 'doc-table--wide' : '',
    ]
      .filter(Boolean)
      .join(' ');
    return `<div class="a4-table-wrap${editable ? ' a4-table-wrap--before' : ''}"><table class="${tblClasses}">${rowsHtml}</table></div>`;
  }

  function renderBeforeHighlight() {
    const normalized = String(state.rawText || '').replace(/\r\n?/g, '\n');
    if (!normalized) {
      el.beforeHighlightView.innerHTML =
        '<span style="color:#94a3b8">คลิกที่นี่เพื่อพิมพ์หรือวางข้อความภาษาไทย...</span>';
      return;
    }

    let html = '';
    let cursor = 0;
    for (const issue of state.issues) {
      if (issue.start > cursor) {
        html += esc(normalized.slice(cursor, issue.start));
      }
      const rawSeg = normalized.slice(issue.start, issue.end);
      let visual = esc(rawSeg);
      if (issue.type === 'leading') {
        visual = esc(rawSeg.replace(/ /g, '␣').replace(/\t/g, '→'));
      } else if (issue.type === 'double' || issue.type === 'trailing') {
        visual = esc(rawSeg.replace(/ /g, '·').replace(/\t/g, '→'));
      }
      const titles = {
        double: 'Spacebar ซ้ำระหว่างคำ (จะลดเหลือ 1 เคาะ)',
        leading: 'Spacebar ต้นบรรทัด (จะแปลงเป็น Tab)',
        trailing: 'เว้นวรรคส่วนเกินท้ายบรรทัด (จะลบทิ้ง)',
        thai: 'สระลอยหรือคำไทยพิมพ์ผิด (จะแก้ไขอัตโนมัติ)',
      };
      html += `<span class="hl hl--${issue.type}" title="${titles[issue.type] || ''}">${visual}</span>`;
      cursor = issue.end;
    }
    if (cursor < normalized.length) {
      html += esc(normalized.slice(cursor));
    }

    // แสดงตาราง Word และรูปภาพจริงในฝั่ง Before แทนที่จะโชว์แท็ก [[TBL:...]] หรือ [[IMG:...]]
    html = html
      .replace(/\[\[TBL:([^\]]+)\]\]/g, (_, id) => {
        const tbl = state.tables.find((t) => t.id === id);
        return tbl ? renderTableHtml(tbl, true) : '';
      })
      .replace(/\[\[IMG:([^\]]+)\]\]/g, (_, id) => {
        const img = state.images.find((i) => i.id === id);
        if (img && img.dataUrl) {
          return `<div class="before-img-inline"><img class="a4-embedded-img" src="${img.dataUrl}" alt="${esc(img.filename)}" /></div>`;
        }
        return '';
      });

    el.beforeHighlightView.innerHTML = html;

    // ผูก event ให้แก้ไขข้อความภายในช่องตารางได้โดยตรง โดยไม่สลับไปเป็น [[TBL:...]]
    el.beforeHighlightView.querySelectorAll('[data-tbl-id]').forEach((cellEl) => {
      cellEl.addEventListener('input', () => {
        const tbl = state.tables.find((t) => t.id === cellEl.dataset.tblId);
        const r = Number(cellEl.dataset.row);
        const c = Number(cellEl.dataset.col);
        if (!tbl || !tbl.rows[r] || !tbl.rows[r][c]) return;
        tbl.rows[r][c].text = cellEl.innerText.replace(/\r\n?/g, '\n');
        state.userEditedText = true;
        state.aiFormattedText = null;
        // อัปเดตสถิติและฝั่ง After Live Preview ทันทีโดยไม่เขียนทับ DOM ของตารางฝั่ง Before ที่กำลังพิมพ์อยู่
        const opts = getCleanerOptions();
        const baseRes = window.ThaiCleaner.analyze(state.rawText, opts);
        state.cleanedText = baseRes.text;
        state.stats = { ...baseRes.stats };
        state.cleanedTables = state.tables.map((t) => ({
          id: t.id,
          rows: t.rows.map((row) =>
            row.map((cell) => {
              if (!cell.text) return { ...cell };
              const cRes = window.ThaiCleaner.analyze(cell.text, opts);
              state.stats.double += cRes.stats.double;
              state.stats.leading += cRes.stats.leading;
              state.stats.trailing += cRes.stats.trailing;
              state.stats.thai += cRes.stats.thai;
              state.stats.total += cRes.stats.total;
              return { ...cell, text: cRes.text };
            })
          ),
        }));
        renderStats();
        renderAfterPreview();
      });
    });
  }

  function renderBeforeImagesTray() {
    if (state.images.length === 0) {
      el.beforeImagesTray.innerHTML = '';
      return;
    }
    el.beforeImagesTray.innerHTML = state.images
      .map((img) => {
        const thumb = img.dataUrl
          ? `<img class="embedded-thumb" src="${img.dataUrl}" alt="${esc(img.filename)}" />`
          : `<div class="embedded-thumb"><svg width="20" height="20" viewBox="0 0 24 24" fill="none"><rect x="3" y="3" width="18" height="18" rx="2" stroke="#7C3AED" stroke-width="2"/><circle cx="8.5" cy="8.5" r="1.5" fill="#7C3AED"/><polyline points="21 15 16 10 5 21" stroke="#7C3AED" stroke-width="2"/></svg></div>`;
        const status = img.ocrText
          ? '<span class="badge badge--success">อ่าน OCR แล้ว</span>'
          : '<span class="badge badge--ai">พร้อมส่ง Gemini OCR</span>';
        return `
          <div class="embedded-card">
            ${thumb}
            <div class="embedded-meta">
              <div class="embedded-title">รูปภาพในเอกสาร: ${esc(img.filename)}</div>
              <div class="embedded-sub">รหัส [[IMG:${esc(img.id)}]] • ${formatBytes(img.sizeBytes)}</div>
            </div>
            ${status}
          </div>`;
      })
      .join('');
  }

  function renderInlineMath(lineText) {
    const re = /(\[\[(?:IMG|TBL):[^\]]+\]\]|\$[^$\n]+?\$)/g;
    let html = '';
    let last = 0;
    let m;
    while ((m = re.exec(lineText))) {
      html += esc(lineText.slice(last, m.index));
      const tok = m[0];
      if (tok.startsWith('[[IMG:')) {
        const imgId = tok.slice(6, -2);
        const img = state.images.find((i) => i.id === imgId);
        if (img && img.dataUrl) {
          html += `<img class="a4-inline-img" src="${img.dataUrl}" alt="${esc(img.filename)}" />`;
        } else if (img && img.ocrText) {
          html += esc(img.ocrText);
        }
      } else if (tok.startsWith('[[TBL:')) {
        const tblId = tok.slice(6, -2);
        const tbl = state.cleanedTables.find((t) => t.id === tblId) || state.tables.find((t) => t.id === tblId);
        if (tbl) html += renderTableHtml(tbl, false);
      } else {
        html += `<span class="inline-math">${window.MathRenderer.renderLatexToHtml(tok.slice(1, -1), false)}</span>`;
      }
      last = m.index + tok.length;
    }
    html += esc(lineText.slice(last));
    return html;
  }

  function renderAfterPreview() {
    const outText = getActiveOutputText();

    // Plain text view (ไม่แสดงแท็กภายใน [[IMG:...]])
    el.plainAfterView.textContent = getPlainExportText();

    // A4 Paper Sheet classes (ใช้ฟอนต์และระยะขอบ A4 เหมือนกันทั้งฝั่ง Before และ After!)
    const detectedSarabun =
      state.a4Font === 'auto' &&
      state.docProfile &&
      Array.isArray(state.docProfile.detectedFonts) &&
      state.docProfile.detectedFonts.some((f) => /sarabun/i.test(f));
    const useSarabun = state.a4Font === 'TH SarabunPSK' || detectedSarabun;
    const useAcademicMargin = state.a4Margin === 'thai-academic';
    [el.a4Sheet, el.beforePaper, el.afterPaper].forEach((paper) => {
      if (!paper) return;
      paper.classList.toggle('is-sarabun', useSarabun);
      paper.classList.toggle('is-thai-academic', useAcademicMargin);
    });
    renderWordRulers();

    const lines = outText.replace(/\r\n?/g, '\n').split('\n');
    const blocks = [];
    const renderedImgIds = new Set();

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;

      // Word Table block: [[TBL:id]] -> แสดงตารางจริงพร้อมเส้นขอบและเซลล์ที่ผสาน (colspan/rowspan)
      const tblMatch = /^\[\[TBL:([^\]]+)\]\]$/.exec(trimmed);
      if (tblMatch) {
        const tbl = state.cleanedTables.find((t) => t.id === tblMatch[1]) || state.tables.find((t) => t.id === tblMatch[1]);
        if (tbl) blocks.push(renderTableHtml(tbl, false));
        continue;
      }

      // Embedded image block: [[IMG:id]] -> แสดงรูปภาพจริงบนหน้ากระดาษ A4 (+ การ์ด OCR ถ้ามี)
      const imgMatch = /^\[\[IMG:([^\]]+)\]\]$/.exec(trimmed);
      if (imgMatch) {
        const imgId = imgMatch[1];
        const img = state.images.find((i) => i.id === imgId);
        renderedImgIds.add(imgId);
        if (img) {
          if (img.dataUrl) {
            blocks.push(`
              <figure class="a4-figure">
                <img class="a4-embedded-img" src="${img.dataUrl}" alt="${esc(img.filename)}" />
                <figcaption class="a4-figcap">${esc(img.filename)}</figcaption>
              </figure>`);
          }
          if (img.ocrText) {
            blocks.push(`
              <div class="ocr-card">
                <div class="ocr-card-head">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M12 2L14.8 9.2L22 12L14.8 14.8L12 22L9.2 14.8L2 12L9.2 9.2L12 2Z" fill="#7C3AED"/></svg>
                  <span>ข้อความที่อ่านจากรูปภาพ (${esc(img.filename)} • Gemini OCR)</span>
                </div>
                <p class="ocr-card-text">${esc(img.ocrText)}</p>
              </div>`);
          }
        }
        continue;
      }

      // Display Math block: $$...$$
      const mathMatch = /^\$\$([\s\S]+?)\$\$$/.exec(trimmed);
      if (mathMatch) {
        const latex = mathMatch[1].trim();
        const rendered = window.MathRenderer.renderLatexToHtml(latex, true);
        blocks.push(`
          <div class="formula-card">
            <div class="formula-card-head">
              <span class="formula-card-title">สูตรคณิตศาสตร์ที่ตรวจพบ (แปลงเป็น LaTeX)</span>
              <span class="badge badge--neutral">Word Equation / OCR</span>
            </div>
            <div class="math-display-box">
              <div class="math-rendered">${rendered}</div>
              <div class="math-source">LaTeX: ${esc(latex)}</div>
            </div>
          </div>`);
        continue;
      }

      // Headings (สม่ำเสมอทุกข้อ: เฉพาะ # / ## หรือหัวข้อเลขข้อที่ไม่ได้มีจุดไข่ปลา/Tab จัดคอลัมน์)
      if (/^#\s+/.test(trimmed)) {
        blocks.push(`<h4 class="a4-h1">${renderInlineMath(trimmed.replace(/^#\s+/, ''))}</h4>`);
        continue;
      }
      if (/^##\s+/.test(trimmed)) {
        blocks.push(`<h5 class="a4-h2">${renderInlineMath(trimmed.replace(/^##\s+/, ''))}</h5>`);
        continue;
      }
      if (!line.startsWith('\t') && /^\d+\.\s+/.test(trimmed) && !/\.{5,}|…{3,}/.test(trimmed)) {
        // ทำตัวหนาเฉพาะส่วนหัวข้อ (ก่อนวงเล็บคำอธิบายหรือแท็บ) ให้สม่ำเสมอทุกข้อตั้งแต่ข้อ 1 ถึง 16
        const splitM = /^(\d+\.\s+[^\t(]+)([\s\S]*)$/.exec(trimmed);
        if (splitM && splitM[2]) {
          blocks.push(`<p class="a4-para"><strong>${renderInlineMath(splitM[1].trimEnd())}</strong> ${renderInlineMath(splitM[2].trimStart())}</p>`);
        } else {
          blocks.push(`<h4 class="a4-h1">${renderInlineMath(trimmed)}</h4>`);
        }
        continue;
      }

      // Tab-indented paragraph (รองรับทั้งย่อหน้าเดี่ยว Tab → และหลาย Tab สำหรับหัวข้อย่อย/เส้นลงชื่อฝั่งขวา)
      if (line.startsWith('\t')) {
        const leadingTabs = /^\t+/.exec(line)[0].length;
        const restContent = renderInlineMath(line.slice(leadingTabs));
        if (leadingTabs === 1 && state.showTabBadge && !/\t/.test(line.slice(1))) {
          blocks.push(`<p class="a4-para a4-para--indented"><span class="tab-marker">Tab →</span><span>${restContent}</span></p>`);
        } else {
          blocks.push(`<p class="a4-para">${renderInlineMath(line)}</p>`);
        }
        continue;
      }

      blocks.push(`<p class="a4-para">${renderInlineMath(line)}</p>`);
    }

    // แสดง OCR ที่อ่านได้แต่ยังไม่มีแท็ก [[IMG:...]] อยู่ในข้อความ
    for (const img of state.images) {
      if (img.ocrText && !renderedImgIds.has(img.id)) {
        blocks.push(`
          <div class="ocr-card">
            <div class="ocr-card-head">
              <span>ข้อความที่อ่านจากรูปภาพ (${esc(img.filename)} • Gemini OCR)</span>
            </div>
            <p class="ocr-card-text">${esc(img.ocrText)}</p>
          </div>`);
      }
    }

    el.a4Sheet.innerHTML =
      blocks.length > 0
        ? blocks.join('')
        : '<p class="a4-para" style="color:#94a3b8">ยังไม่มีข้อความสำหรับแสดงผล</p>';
  }

  function renderOcrGallery() {
    if (state.images.length === 0) {
      el.ocrGallery.innerHTML =
        '<p style="margin:0;color:#64748b;font-size:13px">ยังไม่มีรูปภาพในเอกสาร กดปุ่ม “+ เพิ่มรูปภาพสำหรับ OCR” หรืออัปโหลดไฟล์ .docx ที่มีรูปภาพแทรกอยู่</p>';
      return;
    }
    el.ocrGallery.innerHTML = state.images
      .map(
        (img) => `
        <div class="ocr-item">
          <div class="ocr-item-top">
            <strong>${esc(img.filename)}</strong>
            <span class="badge ${img.ocrText ? 'badge--success' : 'badge--ai'}">${img.ocrText ? 'อ่านแล้ว' : 'รอ OCR'}</span>
          </div>
          ${img.dataUrl ? `<img class="ocr-preview-img" src="${img.dataUrl}" alt="${esc(img.filename)}" />` : ''}
          <textarea class="latex-textarea" rows="3" data-ocr-id="${esc(img.id)}" placeholder="ผลลัพธ์ข้อความจาก Gemini OCR จะแสดงที่นี่...">${esc(img.ocrText || '')}</textarea>
        </div>`
      )
      .join('');

    el.ocrGallery.querySelectorAll('textarea[data-ocr-id]').forEach((ta) => {
      ta.addEventListener('input', () => {
        const img = state.images.find((i) => i.id === ta.dataset.ocrId);
        if (img) {
          img.ocrText = ta.value;
          renderAfterPreview();
        }
      });
    });
  }

  function renderFormulaList() {
    if (state.formulas.length === 0) {
      el.formulaList.innerHTML =
        '<p style="margin:0;color:#64748b;font-size:13px">ยังไม่พบสูตรในเอกสาร คุณสามารถอัปโหลดไฟล์ .docx ที่มี Word Equation หรือสร้างสูตรจากตัวแก้ไขด้านขวาได้ทันที</p>';
      return;
    }
    el.formulaList.innerHTML = state.formulas
      .map(
        (f, idx) => `
        <div class="formula-card">
          <div class="formula-card-head">
            <span class="formula-card-title">สูตรที่ ${idx + 1}</span>
            <button type="button" class="btn btn--secondary btn--sm" data-copy-formula="${esc(f.latex)}">คัดลอก LaTeX</button>
          </div>
          <div class="math-display-box">
            <div class="math-rendered">${window.MathRenderer.renderLatexToHtml(f.latex, true)}</div>
            <div class="math-source">${esc(f.latex)}</div>
          </div>
        </div>`
      )
      .join('');

    el.formulaList.querySelectorAll('[data-copy-formula]').forEach((btn) => {
      btn.addEventListener('click', () => copyToClipboard(btn.dataset.copyFormula, 'คัดลอกโค้ด LaTeX แล้ว'));
    });
  }

  function renderLatexPlayground() {
    el.latexLivePreview.innerHTML = window.MathRenderer.renderLatexToHtml(el.latexEditorInput.value, true);
  }

  function renderAiNotes() {
    if (state.aiLayoutNotes.length === 0) return;
    el.aiLayoutNotesList.innerHTML = state.aiLayoutNotes.map((n) => `<li>${esc(n)}</li>`).join('');
  }

  function renderAll() {
    renderStats();
    renderBeforeHighlight();
    renderBeforeImagesTray();
    renderAfterPreview();
    renderOcrGallery();
    renderFormulaList();
    renderAiNotes();
  }

  // สร้างไม้บรรทัด A4 (0–21 ซม.) ที่ตรงสเกลกับระยะขอบกระดาษจริง 100%
  function renderWordRulers() {
    const A4_CM = 21;
    const leftMarginCm = state.a4Margin === 'thai-academic' ? 3.81 : 2.54;
    const rightMarginCm = 2.54;
    const leftPct = (leftMarginCm / A4_CM) * 100;
    const rightPct = (rightMarginCm / A4_CM) * 100;
    const rightEdgePct = 100 - rightPct;

    const parts = [
      `<div class="ruler-margin ruler-margin--left" style="width:${leftPct.toFixed(3)}%"></div>`,
      `<div class="ruler-margin ruler-margin--right" style="width:${rightPct.toFixed(3)}%"></div>`,
      `<div class="ruler-marker" style="left:${leftPct.toFixed(3)}%" title="ระยะขอบซ้าย ${leftMarginCm} ซม."></div>`,
      `<div class="ruler-marker ruler-marker--bottom" style="left:${leftPct.toFixed(3)}%"></div>`,
      `<div class="ruler-marker ruler-marker--bottom" style="left:${rightEdgePct.toFixed(3)}%" title="ระยะขอบขวา ${rightMarginCm} ซม."></div>`,
    ];

    // ขีดสเกลทุก 0.25 ซม. และตัวเลขทุก 1 ซม. (ตำแหน่งอ้างอิงตามระยะขอบซ้าย เหมือน Microsoft Word)
    for (let step = 1; step < A4_CM * 4; step++) {
      const cm = step / 4;
      const pct = (cm / A4_CM) * 100;
      const isWhole = step % 4 === 0;
      const isHalf = step % 2 === 0;
      const tickCls = isWhole ? 'ruler-tick--cm' : isHalf ? 'ruler-tick--half' : 'ruler-tick--quarter';
      parts.push(`<span class="ruler-tick ${tickCls}" style="left:${pct.toFixed(3)}%"></span>`);
      if (isWhole) {
        parts.push(`<span class="ruler-num" style="left:${pct.toFixed(3)}%">${cm}</span>`);
      }
    }

    const html = parts.join('');
    if (el.beforeRuler) el.beforeRuler.innerHTML = html;
    if (el.afterRuler) el.afterRuler.innerHTML = html;
  }

  function getSelectedProvider() {
    const model = el.aiModelSelect ? el.aiModelSelect.value : 'gemini-3.5-flash-lite';
    return model.startsWith('typhoon') ? 'typhoon' : 'gemini';
  }

  // ==================== API & FILE ACTIONS ====================
  async function checkServerStatus() {
    try {
      const res = await fetch('/api/status');
      const data = await res.json();
      state.serverGeminiConfigured = Boolean(data.geminiConfigured);
      state.serverTyphoonConfigured = Boolean(data.typhoonConfigured);
      updateApiStatusPill();
    } catch (_) {
      el.btnApiStatus.className = 'status-pill status-pill--warn';
      el.apiStatusText.textContent = 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์';
    }
  }

  function updateApiStatusPill() {
    const provider = getSelectedProvider();
    const geminiReady = state.serverGeminiConfigured || Boolean(state.userApiKey);
    const typhoonReady = state.serverTyphoonConfigured || Boolean(state.userTyphoonKey);
    const activeReady = provider === 'typhoon' ? typhoonReady : geminiReady;
    const label = provider === 'typhoon' ? 'Typhoon API' : 'Gemini API';

    if (activeReady) {
      el.btnApiStatus.className = 'status-pill status-pill--ok';
      el.apiStatusText.textContent = `${label} ออนไลน์`;
    } else {
      el.btnApiStatus.className = 'status-pill status-pill--warn';
      el.apiStatusText.textContent = `ตั้งค่า ${label} Key`;
    }

    const hints = [
      `Gemini: ${state.serverGeminiConfigured ? 'พร้อมใช้งานจาก .env' : state.userApiKey ? 'ใช้คีย์ชั่วคราวแล้ว' : 'ยังไม่ตั้งค่า'}`,
      `Typhoon: ${state.serverTyphoonConfigured ? 'พร้อมใช้งานจาก .env' : state.userTyphoonKey ? 'ใช้คีย์ชั่วคราวแล้ว' : 'ยังไม่ตั้งค่า'}`,
    ];
    el.modalServerHint.textContent = `สถานะปัจจุบัน — ${hints.join('  |  ')} (Client-Side ใช้งานฟรี 100%)`;
  }

  function setFileStatus(ok, title, sub) {
    el.fileStatusCard.className = `file-chip ${ok ? 'file-chip--ok' : 'file-chip--err'}`;
    el.fileStatusTitle.textContent = title;
    el.fileStatusSub.textContent = sub;
  }

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || '');
        const comma = result.indexOf(',');
        resolve(comma >= 0 ? result.slice(comma + 1) : result);
      };
      reader.onerror = () => reject(new Error('ไม่สามารถอ่านไฟล์จากเครื่องได้'));
      reader.readAsDataURL(file);
    });
  }

  async function handleFileUpload(file, appendAsImageOnly = false) {
    if (!file) return;
    try {
      const base64 = await fileToBase64(file);
      const res = await fetch('/api/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: file.name, base64 }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setFileStatus(false, `✕ ${file.name} ไม่ผ่านการตรวจสอบ`, `${data.error} (ยังไม่เสีย Token)`);
        showToast(data.error || 'ไฟล์ไม่ถูกต้อง', 'error');
        return;
      }

      if (appendAsImageOnly && data.images && data.images.length > 0) {
        const img = { ...data.images[0], id: `img${state.images.length + 1}` };
        state.images.push(img);
        state.rawText = `${state.rawText.trimEnd()}\n\n[[IMG:${img.id}]]`;
        el.rawInput.value = state.rawText;
        state.aiFormattedText = null;
        recomputeClientClean();
        showToast(`เพิ่มรูปภาพ ${img.filename} สำหรับ OCR แล้ว`, 'success');
        return;
      }

      state.filename = data.filename;
      state.fileExt = data.ext;
      state.rawText = data.text || '';
      state.aiFormattedText = null;
      state.originalDocxBase64 = data.ext === '.docx' ? base64 : null;
      state.docProfile = data.profile || null;
      state.userEditedText = false;
      state.images = data.images || [];
      state.tables = data.tables || [];
      state.formulas = data.formulas || [];
      el.rawInput.value = state.rawText;

      const summaryParts = ['ไฟล์ถูกต้อง (0 Token)'];
      if (state.tables.length) summaryParts.push(`พบตาราง ${state.tables.length} ตาราง`);
      if (state.images.length) summaryParts.push(`พบรูปภาพ ${state.images.length} รูป`);
      if (state.formulas.length) summaryParts.push(`พบสูตร ${state.formulas.length} สูตร`);
      setFileStatus(true, `✓ ${data.filename} (${formatBytes(data.sizeBytes)})`, summaryParts.join(' • '));

      updatePreserveUiFromProfile();
      recomputeClientClean();
      showToast(`นำเข้าไฟล์ ${data.filename} สำเร็จ`, 'success');
    } catch (err) {
      setFileStatus(false, '✕ เกิดข้อผิดพลาดในการอัปโหลด', err.message);
      showToast(err.message, 'error');
    }
  }

  function updatePreserveUiFromProfile() {
    const p = state.docProfile;
    if (!p) {
      el.preserveBanner.hidden = true;
      el.badgePreserve.textContent = 'อัตโนมัติ';
      el.afterStatusBadge.textContent = 'จัดหน้า A4 เรียบร้อย';
      el.badgeAiFormat.textContent = el.optAiFormat.checked ? 'เปิด' : 'คงเดิม';
      return;
    }

    const fonts = Array.isArray(p.detectedFonts) ? p.detectedFonts : [];
    const reasons = [];
    if (p.hasMultipleFonts) {
      reasons.push(`พบฟอนต์ ${fonts.length} รูปแบบ (${fonts.slice(0, 3).join(', ')}${fonts.length > 3 ? '…' : ''})`);
    } else if (fonts.length === 1) {
      reasons.push(`ฟอนต์ต้นฉบับ: ${fonts[0]}`);
    }
    if (p.hasGoodStructure) {
      reasons.push('โครงสร้าง/ตารางจัดไว้ดีอยู่แล้ว');
    }

    if (p.hasMultipleFonts || p.hasGoodStructure) {
      el.optPreserveOriginal.checked = true;
      // ปิดการให้ AI รื้อโครงสร้างหน้ากระดาษใหม่อัตโนมัติ (ป้องกันโครงสร้างดีๆ เพี้ยน)
      el.optAiFormat.checked = false;
      el.badgeAiFormat.textContent = 'คงเดิม';
      el.badgePreserve.textContent = p.hasMultipleFonts ? `คง ${fonts.length} ฟอนต์` : 'คงเดิม 100%';
      el.afterStatusBadge.textContent = p.hasMultipleFonts
        ? `คงฟอนต์ต้นฉบับ (${fonts.length} แบบ) & โครงสร้างเดิม`
        : 'คงโครงสร้างต้นฉบับ 100%';
      el.preserveBanner.hidden = false;
      el.preserveBanner.textContent =
        `คงรูปแบบต้นฉบับอัตโนมัติ: ${reasons.join(' • ')} — ระบบจะแก้ไขเฉพาะช่องว่างและจุดที่ผิด ไม่รื้อโครงสร้างหรือเปลี่ยนฟอนต์เพื่อป้องกันไฟล์เพี้ยน`;
    } else {
      el.preserveBanner.hidden = true;
      el.badgePreserve.textContent = el.optPreserveOriginal.checked ? 'คงเดิม' : 'จัดใหม่';
      el.badgeAiFormat.textContent = el.optAiFormat.checked ? 'เปิด' : 'คงเดิม';
    }
  }

  async function runGeminiAi() {
    const provider = getSelectedProvider();
    const providerName = provider === 'typhoon' ? 'Typhoon' : 'Gemini';
    const hasKey =
      provider === 'typhoon'
        ? state.serverTyphoonConfigured || Boolean(state.userTyphoonKey)
        : state.serverGeminiConfigured || Boolean(state.userApiKey);

    if (!hasKey) {
      openApiModal();
      showToast(`กรุณาระบุ ${providerName} API Key ก่อนเรียกใช้งาน AI`, 'error');
      return;
    }

    const originalLabel = el.btnRunGeminiLabel.textContent;
    el.btnRunGemini.disabled = true;
    el.btnRunGeminiLabel.textContent = `กำลังเรียก ${providerName}...`;

    try {
      const headers = { 'Content-Type': 'application/json' };
      if (state.userApiKey) headers['x-gemini-api-key'] = state.userApiKey;
      if (state.userTyphoonKey) headers['x-typhoon-api-key'] = state.userTyphoonKey;

      const payloadImages = state.images
        .filter((img) => Boolean(img.base64))
        .map((img) => ({ id: img.id, filename: img.filename, mimeType: img.mimeType, base64: img.base64 }));

      const res = await fetch('/api/ai/process', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          provider,
          model: el.aiModelSelect.value,
          text: state.cleanedText,
          images: payloadImages,
          options: {
            ocr: el.optAiOcr.checked,
            formula: el.optAiFormula.checked,
            formatA4: el.optAiFormat.checked,
            preserveOriginalStructure:
              el.optPreserveOriginal.checked || Boolean(state.docProfile && state.docProfile.hasGoodStructure),
          },
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        if (data.code === 'MISSING_API_KEY') openApiModal();
        throw new Error(data.error || `เรียกใช้ ${providerName} API ไม่สำเร็จ`);
      }

      if (data.formattedText) {
        state.aiFormattedText = data.formattedText;
      }

      if (Array.isArray(data.ocrResults)) {
        for (const r of data.ocrResults) {
          const target = state.images.find((i) => i.id === r.imageId || i.filename === r.filename);
          if (target) target.ocrText = r.extractedText;
        }
      }

      if (Array.isArray(data.formulas) && data.formulas.length > 0) {
        const known = new Set(state.formulas.map((f) => f.latex));
        for (const f of data.formulas) {
          if (f.latex && !known.has(f.latex)) {
            state.formulas.push({
              id: `ai_${state.formulas.length + 1}`,
              latex: f.latex,
              display: true,
              source: f.source || `${provider}-ocr`,
            });
            known.add(f.latex);
          }
        }
      }

      state.aiLayoutNotes = Array.isArray(data.layoutNotes) ? data.layoutNotes : [];
      state.tokenUsage = data.usage || null;
      el.afterStatusBadge.textContent = `ประมวลผลด้วย ${data.model} แล้ว`;

      if (state.tokenUsage) {
        const total = state.tokenUsage.total_tokens ?? (
          (state.tokenUsage.total_input_tokens || 0) + (state.tokenUsage.total_output_tokens || 0)
        );
        el.tokenStatusText.textContent = `Client-Side: 0 Tokens • ${providerName} (${data.model}): ใช้ไป ${total.toLocaleString()} Tokens`;
      } else {
        el.tokenStatusText.textContent = `Client-Side: 0 Tokens • ${providerName} (${data.model}): ประมวลผลสำเร็จ`;
      }

      renderAll();
      showToast(`ประมวลผลด้วย ${providerName} (${data.model}) เสร็จสมบูรณ์`, 'ai');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      el.btnRunGemini.disabled = false;
      el.btnRunGeminiLabel.textContent = originalLabel;
    }
  }

  async function copyToClipboard(text, successMsg) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(successMsg, 'success');
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      showToast(successMsg, 'success');
    }
  }

  function downloadTxt() {
    const out = getPlainExportText();
    const blob = new Blob([out], { type: 'text/plain;charset=utf-8' });
    const baseName = state.filename.replace(/\.[^.]+$/, '') || 'document';
    triggerDownload(blob, `${baseName}_cleaned.txt`);
    showToast('ดาวน์โหลดไฟล์ .txt เรียบร้อยแล้ว', 'success');
  }

  async function downloadDocx() {
    try {
      const canPreserveInPlace =
        el.optPreserveOriginal.checked &&
        Boolean(state.originalDocxBase64) &&
        !state.userEditedText &&
        state.aiFormattedText === null;

      const exportImages = state.images.map((i) => ({
        id: i.id,
        filename: i.filename,
        mimeType: i.mimeType,
        width: i.width,
        height: i.height,
        base64: i.base64,
        ocrText: i.ocrText,
      }));

      const payload = canPreserveInPlace
        ? {
            filename: state.filename,
            preserveOriginal: true,
            originalBase64: state.originalDocxBase64,
            cleanerOptions: getCleanerOptions(),
          }
        : {
            filename: state.filename,
            text: getActiveOutputText(),
            images: exportImages,
            tables: state.cleanedTables,
            fontName: state.a4Font === 'auto' ? 'TH SarabunPSK' : state.a4Font,
            marginPreset: state.a4Margin,
          };

      const res = await fetch('/api/export/docx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error('สร้างไฟล์ .docx ไม่สำเร็จ');
      const blob = await res.blob();
      const baseName = state.filename.replace(/\.[^.]+$/, '') || 'document';
      triggerDownload(blob, `${baseName}_formatted.docx`);
      showToast(
        canPreserveInPlace
          ? 'ดาวน์โหลดไฟล์ .docx (คงฟอนต์และโครงสร้างต้นฉบับ 100%) เรียบร้อยแล้ว'
          : 'ดาวน์โหลดไฟล์ Word (.docx) ขนาด A4 เรียบร้อยแล้ว',
        'success'
      );
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // ==================== MODAL & TABS ====================
  function switchTab(tabName) {
    state.activeTab = tabName;
    el.modeTabs.forEach((btn) => {
      const active = btn.dataset.tab === tabName;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    Object.entries(el.panels).forEach(([key, panel]) => {
      panel.hidden = key !== tabName;
      panel.classList.toggle('is-active', key === tabName);
    });
  }

  function setBeforeMode(mode) {
    state.beforeMode = mode;
    el.btnBeforeHighlight.classList.toggle('is-active', mode === 'highlight');
    el.btnBeforeEdit.classList.toggle('is-active', mode === 'edit');
    el.beforeHighlightView.hidden = mode !== 'highlight';
    el.rawInput.hidden = mode !== 'edit';
    if (mode === 'edit') el.rawInput.focus();
  }

  function setAfterMode(mode) {
    state.afterMode = mode;
    el.btnAfterA4.classList.toggle('is-active', mode === 'a4');
    el.btnAfterPlain.classList.toggle('is-active', mode === 'plain');
    el.a4Sheet.hidden = mode !== 'a4';
    el.plainAfterView.hidden = mode !== 'plain';
  }

  function openApiModal() {
    el.userApiKeyInput.value = state.userApiKey;
    if (el.userTyphoonKeyInput) el.userTyphoonKeyInput.value = state.userTyphoonKey;
    updateApiStatusPill();
    el.apiModal.hidden = false;
  }

  function closeApiModal() {
    el.apiModal.hidden = true;
  }

  // ==================== EVENT BINDING ====================
  function bindEvents() {
    el.modeTabs.forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // Cleaner toggle switches
    [el.optDouble, el.optLeading, el.optTrailing, el.optThai].forEach((input) => {
      input.addEventListener('change', () => {
        state.aiFormattedText = null;
        recomputeClientClean();
      });
    });

    // Before pane switch (ไม่สลับไป textarea อัตโนมัติเมื่อคลิกบนตารางหรือรูปภาพ เพื่อไม่ให้ตารางกลายเป็น [[TBL:...]])
    el.btnBeforeHighlight.addEventListener('click', () => setBeforeMode('highlight'));
    el.btnBeforeEdit.addEventListener('click', () => setBeforeMode('edit'));
    el.beforeHighlightView.addEventListener('dblclick', (e) => {
      if (e.target.closest('.a4-table-wrap, .before-img-inline')) return;
      setBeforeMode('edit');
    });
    el.rawInput.addEventListener('input', () => {
      state.rawText = el.rawInput.value;
      state.aiFormattedText = null;
      state.userEditedText = true;
      // ล้างการ์ดรูปตัวอย่างเก่าอัตโนมัติเมื่อผู้ใช้ลบ/วางข้อความใหม่ที่ไม่มีแท็กรูปตัวอย่าง
      if (state.images.length > 0 && state.images.every((i) => i.source === 'sample') && !state.rawText.includes('[[IMG:sample_ocr_1]]')) {
        state.images = [];
      }
      recomputeClientClean();
    });

    el.optPreserveOriginal.addEventListener('change', () => {
      el.badgePreserve.textContent = el.optPreserveOriginal.checked ? 'คงเดิม' : 'จัดใหม่';
    });
    el.optAiFormat.addEventListener('change', () => {
      el.badgeAiFormat.textContent = el.optAiFormat.checked ? 'เปิด' : 'คงเดิม';
    });

    // After pane switch & tab badge toggle
    el.btnAfterA4.addEventListener('click', () => setAfterMode('a4'));
    el.btnAfterPlain.addEventListener('click', () => setAfterMode('plain'));
    el.optShowTabBadge.addEventListener('change', () => {
      state.showTabBadge = el.optShowTabBadge.checked;
      renderAfterPreview();
    });

    // A4 settings (ซิงก์ทั้งแถบ Ribbon ด้านบนและแท็บตั้งค่า A4)
    const syncFont = (val) => {
      state.a4Font = val;
      if (el.a4FontSelect) el.a4FontSelect.value = val;
      if (el.a4FontQuick) el.a4FontQuick.value = val;
      renderAfterPreview();
    };
    const syncMargin = (val) => {
      state.a4Margin = val;
      if (el.a4MarginSelect) el.a4MarginSelect.value = val;
      if (el.a4MarginQuick) el.a4MarginQuick.value = val;
      renderAfterPreview();
    };
    el.a4FontSelect.addEventListener('change', () => syncFont(el.a4FontSelect.value));
    el.a4MarginSelect.addEventListener('change', () => syncMargin(el.a4MarginSelect.value));
    if (el.a4FontQuick) el.a4FontQuick.addEventListener('change', () => syncFont(el.a4FontQuick.value));
    if (el.a4MarginQuick) el.a4MarginQuick.addEventListener('change', () => syncMargin(el.a4MarginQuick.value));
    if (el.a4ZoomSelect && el.a4Desk) {
      el.a4ZoomSelect.addEventListener('change', () => {
        el.a4Desk.classList.remove('a4-desk--fit', 'a4-desk--85', 'a4-desk--100');
        el.a4Desk.classList.add(`a4-desk--${el.a4ZoomSelect.value}`);
      });
    }

    // Upload triggers & Drag-and-Drop
    el.btnTopUpload.addEventListener('click', () => el.fileInput.click());
    el.dropzone.addEventListener('click', () => el.fileInput.click());
    el.dropzone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        el.fileInput.click();
      }
    });
    el.fileInput.addEventListener('change', () => {
      if (el.fileInput.files && el.fileInput.files[0]) {
        handleFileUpload(el.fileInput.files[0], false);
        el.fileInput.value = '';
      }
    });

    el.dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      el.dropzone.classList.add('is-dragover');
    });
    el.dropzone.addEventListener('dragleave', () => el.dropzone.classList.remove('is-dragover'));
    el.dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      el.dropzone.classList.remove('is-dragover');
      const file = e.dataTransfer?.files?.[0];
      if (file) handleFileUpload(file, false);
    });

    // Add extra OCR image
    el.btnAddOcrImage.addEventListener('click', () => el.ocrImageInput.click());
    el.ocrImageInput.addEventListener('change', () => {
      if (el.ocrImageInput.files && el.ocrImageInput.files[0]) {
        handleFileUpload(el.ocrImageInput.files[0], true);
        el.ocrImageInput.value = '';
      }
    });

    // Export dropdown & toolbar actions
    el.btnTopExport.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = el.exportMenu.hidden;
      el.exportMenu.hidden = !willOpen;
      el.btnTopExport.setAttribute('aria-expanded', String(willOpen));
    });
    document.addEventListener('click', () => {
      el.exportMenu.hidden = true;
      el.btnTopExport.setAttribute('aria-expanded', 'false');
    });
    el.exportMenu.querySelectorAll('button[data-export]').forEach((btn) => {
      btn.addEventListener('click', () => {
        el.exportMenu.hidden = true;
        if (btn.dataset.export === 'docx') downloadDocx();
        else if (btn.dataset.export === 'txt') downloadTxt();
        else if (btn.dataset.export === 'print') {
          switchTab('preview');
          setAfterMode('a4');
          setTimeout(() => window.print(), 100);
        }
      });
    });

    el.btnCopyText.addEventListener('click', () => copyToClipboard(getPlainExportText(), 'คัดลอกข้อความที่จัดรูปแบบแล้ว'));
    el.btnDownloadTxt.addEventListener('click', downloadTxt);
    el.btnDownloadDocx.addEventListener('click', downloadDocx);

    el.btnClearAll.addEventListener('click', () => {
      state.rawText = '';
      state.cleanedText = '';
      state.aiFormattedText = null;
      state.originalDocxBase64 = null;
      state.docProfile = null;
      state.userEditedText = false;
      state.filename = 'untitled.txt';
      state.fileExt = '.txt';
      state.images = [];
      state.tables = [];
      state.cleanedTables = [];
      state.formulas = [];
      state.aiLayoutNotes = [];
      el.rawInput.value = '';
      el.optAiFormat.checked = true;
      updatePreserveUiFromProfile();
      setFileStatus(true, 'พร้อมรับข้อความหรือไฟล์ใหม่', 'วางข้อความในช่องด้านขวา หรืออัปโหลด .docx / .txt');
      setBeforeMode('edit');
      recomputeClientClean();
      showToast('ล้างพื้นที่ทำงานเรียบร้อยแล้ว');
    });

    el.btnLoadSample.addEventListener('click', () => {
      state.rawText = SAMPLE_TEXT;
      state.aiFormattedText = null;
      state.originalDocxBase64 = null;
      state.docProfile = null;
      state.userEditedText = false;
      state.filename = 'รายงานวิจัย_บทที่1.docx';
      state.fileExt = '.docx';
      state.images = SAMPLE_IMAGES.map((i) => ({ ...i }));
      state.tables = [];
      state.cleanedTables = [];
      state.formulas = [];
      el.rawInput.value = state.rawText;
      el.optAiFormat.checked = true;
      updatePreserveUiFromProfile();
      setFileStatus(true, '✓ รายงานวิจัย_บทที่1.docx (ตัวอย่าง)', 'ไฟล์ถูกต้อง (0 Token) • พบรูปภาพ 1 รูป, สูตร 1 สูตร');
      recomputeClientClean();
      showToast('โหลดเอกสารตัวอย่างเรียบร้อยแล้ว', 'success');
    });

    // AI model change & run button
    el.aiModelSelect.addEventListener('change', updateApiStatusPill);
    el.btnRunGemini.addEventListener('click', runGeminiAi);

    // LaTeX Playground
    el.latexEditorInput.addEventListener('input', renderLatexPlayground);
    document.querySelectorAll('.preset-chip[data-latex]').forEach((chip) => {
      chip.addEventListener('click', () => {
        el.latexEditorInput.value = chip.dataset.latex;
        renderLatexPlayground();
      });
    });
    el.btnInsertFormula.addEventListener('click', () => {
      const code = el.latexEditorInput.value.trim();
      if (!code) return;
      state.rawText = `${state.rawText.trimEnd()}\n\n$$${code}$$`;
      el.rawInput.value = state.rawText;
      state.aiFormattedText = null;
      recomputeClientClean();
      switchTab('preview');
      showToast('แทรกสูตร LaTeX ลงในเอกสารแล้ว', 'success');
    });
    el.btnCopyLatex.addEventListener('click', () => copyToClipboard(el.latexEditorInput.value.trim(), 'คัดลอกโค้ด LaTeX แล้ว'));

    // API Modal
    el.btnApiStatus.addEventListener('click', openApiModal);
    el.btnCloseModal.addEventListener('click', closeApiModal);
    el.apiModal.addEventListener('click', (e) => {
      if (e.target === el.apiModal) closeApiModal();
    });
    el.btnSaveApiKey.addEventListener('click', () => {
      state.userApiKey = el.userApiKeyInput.value.trim();
      state.userTyphoonKey = el.userTyphoonKeyInput ? el.userTyphoonKeyInput.value.trim() : '';
      updateApiStatusPill();
      closeApiModal();
      showToast(
        state.userApiKey || state.userTyphoonKey ? 'บันทึก API Key ชั่วคราวแล้ว' : 'ไม่ได้ระบุคีย์',
        'success'
      );
    });
    el.btnClearApiKey.addEventListener('click', () => {
      state.userApiKey = '';
      state.userTyphoonKey = '';
      el.userApiKeyInput.value = '';
      if (el.userTyphoonKeyInput) el.userTyphoonKeyInput.value = '';
      updateApiStatusPill();
      closeApiModal();
      showToast('ล้าง API Key ชั่วคราวแล้ว');
    });
  }

  // ==================== INIT ====================
  function init() {
    el.rawInput.value = state.rawText;
    bindEvents();
    recomputeClientClean();
    renderLatexPlayground();
    checkServerStatus();
    // Re-render math after deferred KaTeX script finishes loading
    window.addEventListener('load', () => {
      renderAfterPreview();
      renderFormulaList();
      renderLatexPlayground();
    });
  }

  init();
})();
