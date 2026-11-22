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
    images: SAMPLE_IMAGES.map((i) => ({ ...i })),
    formulas: [],
    aiLayoutNotes: [],
    tokenUsage: null,
    serverGeminiConfigured: false,
    userApiKey: '',
    activeTab: 'preview',
    beforeMode: 'highlight', // 'highlight' | 'edit'
    afterMode: 'a4',         // 'a4' | 'plain'
    showTabBadge: true,
    a4Font: 'IBM Plex Sans Thai',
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
    optDouble: $('optDouble'),
    optLeading: $('optLeading'),
    optTrailing: $('optTrailing'),
    optThai: $('optThai'),
    badgeDouble: $('badgeDouble'),
    badgeLeading: $('badgeLeading'),
    badgeTrailing: $('badgeTrailing'),
    badgeThai: $('badgeThai'),
    optAiOcr: $('optAiOcr'),
    optAiFormula: $('optAiFormula'),
    optAiFormat: $('optAiFormat'),
    badgeImages: $('badgeImages'),
    badgeFormulas: $('badgeFormulas'),
    aiModelSelect: $('aiModelSelect'),
    btnRunGemini: $('btnRunGemini'),
    btnRunGeminiLabel: $('btnRunGeminiLabel'),
    statDouble: $('statDouble'),
    statLeading: $('statLeading'),
    statTrailing: $('statTrailing'),
    statFormulas: $('statFormulas'),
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
    const result = window.ThaiCleaner.analyze(state.rawText, getCleanerOptions());
    state.cleanedText = result.text;
    state.stats = result.stats;
    state.issues = result.issues;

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
    el.beforeHighlightView.innerHTML = html;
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
    const re = /\$([^$\n]+?)\$/g;
    let html = '';
    let last = 0;
    let m;
    while ((m = re.exec(lineText))) {
      html += esc(lineText.slice(last, m.index));
      html += `<span class="inline-math">${window.MathRenderer.renderLatexToHtml(m[1], false)}</span>`;
      last = m.index + m[0].length;
    }
    html += esc(lineText.slice(last));
    return html;
  }

  function renderAfterPreview() {
    const outText = getActiveOutputText();

    // Plain text view
    el.plainAfterView.textContent = outText;

    // A4 Paper Sheet classes
    el.a4Sheet.classList.toggle('is-sarabun', state.a4Font === 'TH SarabunPSK');
    el.a4Sheet.classList.toggle('is-thai-academic', state.a4Margin === 'thai-academic');

    const lines = outText.replace(/\r\n?/g, '\n').split('\n');
    const blocks = [];
    const renderedImgIds = new Set();

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;

      // Embedded image OCR card: [[IMG:id]]
      const imgMatch = /^\[\[IMG:([^\]]+)\]\]$/.exec(trimmed);
      if (imgMatch) {
        const imgId = imgMatch[1];
        const img = state.images.find((i) => i.id === imgId);
        renderedImgIds.add(imgId);
        if (img && img.ocrText) {
          blocks.push(`
            <div class="ocr-card">
              <div class="ocr-card-head">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M12 2L14.8 9.2L22 12L14.8 14.8L12 22L9.2 14.8L2 12L9.2 9.2L12 2Z" fill="#7C3AED"/></svg>
                <span>ข้อความที่อ่านจากรูปภาพ (${esc(img.filename)} • Gemini OCR)</span>
              </div>
              <p class="ocr-card-text">${esc(img.ocrText)}</p>
            </div>`);
        } else if (img) {
          blocks.push(`
            <div class="ocr-card">
              <div class="ocr-card-head">
                <span>รูปภาพ ${esc(img.filename)} — กด “ประมวลผลด้วย Gemini AI” เพื่อดึงข้อความ OCR</span>
              </div>
            </div>`);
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

      // Headings
      if (/^#\s+/.test(trimmed)) {
        blocks.push(`<h4 class="a4-h1">${renderInlineMath(trimmed.replace(/^#\s+/, ''))}</h4>`);
        continue;
      }
      if (/^##\s+/.test(trimmed)) {
        blocks.push(`<h5 class="a4-h2">${renderInlineMath(trimmed.replace(/^##\s+/, ''))}</h5>`);
        continue;
      }
      if (!line.startsWith('\t') && /^\d+\.\s+[^\n]{1,60}$/.test(trimmed)) {
        blocks.push(`<h4 class="a4-h1">${renderInlineMath(trimmed)}</h4>`);
        continue;
      }

      // Tab-indented paragraph
      if (line.startsWith('\t')) {
        const content = renderInlineMath(line.replace(/^\t+/, ''));
        if (state.showTabBadge) {
          blocks.push(`<p class="a4-para a4-para--indented"><span class="tab-marker">Tab →</span><span>${content}</span></p>`);
        } else {
          blocks.push(`<p class="a4-para a4-para--indent-clean">${content}</p>`);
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

  // ==================== API & FILE ACTIONS ====================
  async function checkServerStatus() {
    try {
      const res = await fetch('/api/status');
      const data = await res.json();
      state.serverGeminiConfigured = Boolean(data.geminiConfigured);
      updateApiStatusPill();
    } catch (_) {
      el.btnApiStatus.className = 'status-pill status-pill--warn';
      el.apiStatusText.textContent = 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์';
    }
  }

  function updateApiStatusPill() {
    const ready = state.serverGeminiConfigured || Boolean(state.userApiKey);
    if (ready) {
      el.btnApiStatus.className = 'status-pill status-pill--ok';
      el.apiStatusText.textContent = 'Gemini API ออนไลน์';
      el.modalServerHint.textContent = state.serverGeminiConfigured
        ? 'สถานะเซิร์ฟเวอร์: พบ GEMINI_API_KEY ในไฟล์ .env พร้อมใช้งานแล้ว'
        : 'สถานะ: กำลังใช้ API Key ชั่วคราวในเบราว์เซอร์';
    } else {
      el.btnApiStatus.className = 'status-pill status-pill--warn';
      el.apiStatusText.textContent = 'ตั้งค่า Gemini API Key';
      el.modalServerHint.textContent =
        'สถานะเซิร์ฟเวอร์: ยังไม่ได้ตั้งค่า GEMINI_API_KEY ใน .env (ฟีเจอร์ Client-Side ใช้งานได้ฟรี 100%)';
    }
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
      state.images = data.images || [];
      state.formulas = data.formulas || [];
      el.rawInput.value = state.rawText;

      const summaryParts = ['ไฟล์ถูกต้อง (0 Token)'];
      if (state.images.length) summaryParts.push(`พบรูปภาพ ${state.images.length} รูป`);
      if (state.formulas.length) summaryParts.push(`พบสูตร ${state.formulas.length} สูตร`);
      setFileStatus(true, `✓ ${data.filename} (${formatBytes(data.sizeBytes)})`, summaryParts.join(' • '));

      recomputeClientClean();
      showToast(`นำเข้าไฟล์ ${data.filename} สำเร็จ`, 'success');
    } catch (err) {
      setFileStatus(false, '✕ เกิดข้อผิดพลาดในการอัปโหลด', err.message);
      showToast(err.message, 'error');
    }
  }

  async function runGeminiAi() {
    if (!state.serverGeminiConfigured && !state.userApiKey) {
      openApiModal();
      showToast('กรุณาระบุ Gemini API Key ก่อนเรียกใช้งาน AI', 'error');
      return;
    }

    const originalLabel = el.btnRunGeminiLabel.textContent;
    el.btnRunGemini.disabled = true;
    el.btnRunGeminiLabel.textContent = 'กำลังประมวลผลด้วย Gemini AI...';

    try {
      const headers = { 'Content-Type': 'application/json' };
      if (state.userApiKey) headers['x-gemini-api-key'] = state.userApiKey;

      const payloadImages = state.images
        .filter((img) => Boolean(img.base64))
        .map((img) => ({ id: img.id, filename: img.filename, mimeType: img.mimeType, base64: img.base64 }));

      const res = await fetch('/api/gemini/process', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: el.aiModelSelect.value,
          text: state.cleanedText,
          images: payloadImages,
          options: {
            ocr: el.optAiOcr.checked,
            formula: el.optAiFormula.checked,
            formatA4: el.optAiFormat.checked,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        if (data.code === 'MISSING_API_KEY') openApiModal();
        throw new Error(data.error || 'เรียกใช้ Gemini API ไม่สำเร็จ');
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
              source: f.source || 'gemini-ocr',
            });
            known.add(f.latex);
          }
        }
      }

      state.aiLayoutNotes = Array.isArray(data.layoutNotes) ? data.layoutNotes : [];
      state.tokenUsage = data.usage || null;
      el.afterStatusBadge.textContent = `จัดหน้าด้วย ${data.model} แล้ว`;

      if (state.tokenUsage) {
        const total = state.tokenUsage.total_tokens ?? (
          (state.tokenUsage.total_input_tokens || 0) + (state.tokenUsage.total_output_tokens || 0)
        );
        el.tokenStatusText.textContent = `Client-Side: 0 Tokens • Gemini (${data.model}): ใช้ไป ${total.toLocaleString()} Tokens`;
      } else {
        el.tokenStatusText.textContent = `Client-Side: 0 Tokens • Gemini (${data.model}): ประมวลผลสำเร็จ`;
      }

      renderAll();
      showToast(`ประมวลผลด้วย ${data.model} เสร็จสมบูรณ์`, 'ai');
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
    const out = getActiveOutputText();
    const blob = new Blob([out], { type: 'text/plain;charset=utf-8' });
    const baseName = state.filename.replace(/\.[^.]+$/, '') || 'document';
    triggerDownload(blob, `${baseName}_cleaned.txt`);
    showToast('ดาวน์โหลดไฟล์ .txt เรียบร้อยแล้ว', 'success');
  }

  async function downloadDocx() {
    try {
      const res = await fetch('/api/export/docx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: state.filename,
          text: getActiveOutputText(),
          fontName: state.a4Font,
          marginPreset: state.a4Margin,
        }),
      });
      if (!res.ok) throw new Error('สร้างไฟล์ .docx ไม่สำเร็จ');
      const blob = await res.blob();
      const baseName = state.filename.replace(/\.[^.]+$/, '') || 'document';
      triggerDownload(blob, `${baseName}_formatted.docx`);
      showToast('ดาวน์โหลดไฟล์ Word (.docx) ขนาด A4 เรียบร้อยแล้ว', 'success');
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

    // Before pane switch + click-to-edit
    el.btnBeforeHighlight.addEventListener('click', () => setBeforeMode('highlight'));
    el.btnBeforeEdit.addEventListener('click', () => setBeforeMode('edit'));
    el.beforeHighlightView.addEventListener('click', () => setBeforeMode('edit'));
    el.rawInput.addEventListener('input', () => {
      state.rawText = el.rawInput.value;
      state.aiFormattedText = null;
      recomputeClientClean();
    });

    // After pane switch & tab badge toggle
    el.btnAfterA4.addEventListener('click', () => setAfterMode('a4'));
    el.btnAfterPlain.addEventListener('click', () => setAfterMode('plain'));
    el.optShowTabBadge.addEventListener('change', () => {
      state.showTabBadge = el.optShowTabBadge.checked;
      renderAfterPreview();
    });

    // A4 settings
    el.a4FontSelect.addEventListener('change', () => {
      state.a4Font = el.a4FontSelect.value;
      renderAfterPreview();
    });
    el.a4MarginSelect.addEventListener('change', () => {
      state.a4Margin = el.a4MarginSelect.value;
      renderAfterPreview();
    });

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

    el.btnCopyText.addEventListener('click', () => copyToClipboard(getActiveOutputText(), 'คัดลอกข้อความที่จัดรูปแบบแล้ว'));
    el.btnDownloadTxt.addEventListener('click', downloadTxt);
    el.btnDownloadDocx.addEventListener('click', downloadDocx);

    el.btnLoadSample.addEventListener('click', () => {
      state.rawText = SAMPLE_TEXT;
      state.aiFormattedText = null;
      state.filename = 'รายงานวิจัย_บทที่1.docx';
      state.fileExt = '.docx';
      state.images = SAMPLE_IMAGES.map((i) => ({ ...i }));
      state.formulas = [];
      el.rawInput.value = state.rawText;
      setFileStatus(true, '✓ รายงานวิจัย_บทที่1.docx (ตัวอย่าง)', 'ไฟล์ถูกต้อง (0 Token) • พบรูปภาพ 1 รูป, สูตร 1 สูตร');
      recomputeClientClean();
      showToast('โหลดเอกสารตัวอย่างเรียบร้อยแล้ว', 'success');
    });

    // Gemini AI button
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
      updateApiStatusPill();
      closeApiModal();
      showToast(state.userApiKey ? 'บันทึก API Key ชั่วคราวแล้ว' : 'ไม่ได้ระบุคีย์', 'success');
    });
    el.btnClearApiKey.addEventListener('click', () => {
      state.userApiKey = '';
      el.userApiKeyInput.value = '';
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
