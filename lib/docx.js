'use strict';
const path = require('node:path');
const { readZip, writeZip } = require('./zip');
const { ommlToLatex, latexToOmml } = require('./omml');
const ThaiCleaner = require('../public/js/cleaner');

const ALLOWED_DOC_EXT = new Set(['.txt', '.docx']);
const ALLOWED_IMG_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

const XML_UNESCAPE = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" };
const unescapeXml = (s) => String(s || '').replace(/&(amp|lt|gt|quot|apos);/g, (m) => XML_UNESCAPE[m]);
const escapeXml = (s) =>
  String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function guessMime(filename) {
  const ext = path.extname(filename).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  if (ext === '.bmp') return 'image/bmp';
  return 'application/octet-stream';
}

function extFromMime(mimeType, fallbackName = '') {
  const fromName = path.extname(fallbackName).toLowerCase().replace(/^\./, '');
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'].includes(fromName)) return fromName;
  if (mimeType === 'image/png') return 'png';
  if (mimeType === 'image/jpeg') return 'jpeg';
  if (mimeType === 'image/gif') return 'gif';
  if (mimeType === 'image/webp') return 'webp';
  return 'png';
}

/**
 * อ่านขนาดกว้าง x สูง (พิกเซล) ของรูป PNG / JPEG / GIF / WebP เพื่อคงสัดส่วนภาพตอนฝังลง Word (.docx)
 */
function getImageDimensions(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 24) return { width: 480, height: 320 };
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    if (width > 0 && height > 0) return { width, height };
  }
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) {
    const width = buf.readUInt16LE(6);
    const height = buf.readUInt16LE(8);
    if (width > 0 && height > 0) return { width, height };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = buf[i + 1];
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2 || marker === 0xc3) {
        const height = buf.readUInt16BE(i + 5);
        const width = buf.readUInt16BE(i + 7);
        if (width > 0 && height > 0) return { width, height };
        break;
      }
      if (marker === 0xd9 || marker === 0xda) break;
      const len = buf.readUInt16BE(i + 2);
      if (len < 2) break;
      i += 2 + len;
    }
  }
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP' && buf.length >= 30) {
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8X') {
      const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
      const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
      if (width > 0 && height > 0) return { width, height };
    } else if (chunk === 'VP8 ' && buf[23] === 0x9d && buf[24] === 0x01 && buf[25] === 0x2a) {
      const width = buf.readUInt16LE(26) & 0x3fff;
      const height = buf.readUInt16LE(28) & 0x3fff;
      if (width > 0 && height > 0) return { width, height };
    }
  }
  return { width: 480, height: 320 };
}

/**
 * ตรวจสอบความถูกต้องของไฟล์นำเข้าก่อนประมวลผลและก่อนเรียกใช้ API (ป้องกันเสีย Token ฟรี)
 */
function validateUpload(filename, buffer) {
  const ext = path.extname(filename || '').toLowerCase();
  if (!ALLOWED_DOC_EXT.has(ext) && !ALLOWED_IMG_EXT.has(ext)) {
    return {
      valid: false,
      error: `ไม่รองรับนามสกุลไฟล์ "${ext || '(ไม่มี)'}" — รองรับเฉพาะ .txt, .docx และรูปภาพ (.png, .jpg, .webp)`,
    };
  }
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { valid: false, error: 'ไฟล์ว่างเปล่า ไม่มีข้อมูลสำหรับประมวลผล' };
  }
  if (buffer.length > MAX_FILE_BYTES) {
    return { valid: false, error: 'ไฟล์มีขนาดเกิน 10 MB กรุณาลดขนาดไฟล์ก่อนอัปโหลด' };
  }
  if (ext === '.docx') {
    if (buffer.length < 4 || buffer.readUInt32LE(0) !== 0x04034b50) {
      return { valid: false, error: 'ไฟล์ .docx เสียหายหรือไม่ใช่รูปแบบ Word มาตรฐาน (OOXML)' };
    }
    try {
      const zip = readZip(buffer);
      if (!zip.has('word/document.xml')) {
        return { valid: false, error: 'ไม่พบ word/document.xml ภายในไฟล์ .docx' };
      }
    } catch (err) {
      return { valid: false, error: `ไม่สามารถอ่านไฟล์ .docx ได้: ${err.message}` };
    }
  }
  if (ext === '.txt') {
    const text = buffer.toString('utf8');
    if (!text.trim()) {
      return { valid: false, error: 'ไฟล์ .txt ไม่มีข้อความอยู่ภายใน' };
    }
  }
  return { valid: true, ext, kind: ALLOWED_IMG_EXT.has(ext) ? 'image' : 'document' };
}

/**
 * หาจุดสิ้นสุดของแท็ก XML ที่ซ้อนกันได้ (เช่น <w:tbl>...</w:tbl>, <w:tr>...</w:tr>, <w:tc>...</w:tc>, <w:p>...</w:p>)
 */
function findBalancedElement(xml, tagName, startPos) {
  const openTag = `<${tagName}`;
  const closeTag = `</${tagName}>`;
  const openEnd = xml.indexOf('>', startPos);
  if (openEnd === -1) return null;
  if (xml[openEnd - 1] === '/') {
    return { inner: '', end: openEnd + 1 };
  }

  let depth = 1;
  let pos = openEnd + 1;
  while (pos < xml.length && depth > 0) {
    const nextOpen = xml.indexOf(openTag, pos);
    const nextClose = xml.indexOf(closeTag, pos);
    if (nextClose === -1) return null;

    if (nextOpen !== -1 && nextOpen < nextClose) {
      const afterChar = xml[nextOpen + openTag.length];
      if (afterChar === '>' || afterChar === ' ' || afterChar === '\t' || afterChar === '\r' || afterChar === '\n' || afterChar === '/') {
        const gt = xml.indexOf('>', nextOpen);
        if (gt === -1) return null;
        if (xml[gt - 1] !== '/') depth++;
        pos = gt + 1;
      } else {
        pos = nextOpen + openTag.length;
      }
    } else {
      depth--;
      if (depth === 0) {
        return { inner: xml.slice(openEnd + 1, nextClose), end: nextClose + closeTag.length };
      }
      pos = nextClose + closeTag.length;
    }
  }
  return null;
}

/**
 * แยกแท็กระดับเดียวกันทั้งหมดของชื่อ tagName (เช่น ทุก <w:tr> ใน <w:tbl> หรือทุก <w:tc> ใน <w:tr>)
 */
function extractDirectTagBlocks(xml, tagName) {
  const results = [];
  const openTag = `<${tagName}`;
  let pos = 0;
  while (pos < xml.length) {
    const idx = xml.indexOf(openTag, pos);
    if (idx === -1) break;
    const afterChar = xml[idx + openTag.length];
    if (afterChar === '>' || afterChar === ' ' || afterChar === '\t' || afterChar === '\r' || afterChar === '\n' || afterChar === '/') {
      const block = findBalancedElement(xml, tagName, idx);
      if (!block) break;
      results.push(block.inner);
      pos = block.end;
    } else {
      pos = idx + openTag.length;
    }
  }
  return results;
}

/**
 * แยกย่อหน้า (<w:p>) และตาราง (<w:tbl>) ใน <w:body> ตามลำดับจริงของเอกสาร
 */
function extractBodyBlocks(bodyXml) {
  const blocks = [];
  let pos = 0;
  while (pos < bodyXml.length) {
    const nextP = findNextTag(bodyXml, 'w:p', pos);
    const nextTbl = findNextTag(bodyXml, 'w:tbl', pos);
    if (nextP === -1 && nextTbl === -1) break;

    if (nextTbl !== -1 && (nextP === -1 || nextTbl < nextP)) {
      const block = findBalancedElement(bodyXml, 'w:tbl', nextTbl);
      if (!block) break;
      blocks.push({ type: 'table', inner: block.inner });
      pos = block.end;
    } else {
      const block = findBalancedElement(bodyXml, 'w:p', nextP);
      if (!block) break;
      blocks.push({ type: 'paragraph', inner: block.inner });
      pos = block.end;
    }
  }
  return blocks;
}

function findNextTag(xml, tagName, fromPos) {
  const openTag = `<${tagName}`;
  let pos = fromPos;
  while (pos < xml.length) {
    const idx = xml.indexOf(openTag, pos);
    if (idx === -1) return -1;
    const afterChar = xml[idx + openTag.length];
    if (afterChar === '>' || afterChar === ' ' || afterChar === '\t' || afterChar === '\r' || afterChar === '\n' || afterChar === '/') {
      return idx;
    }
    pos = idx + openTag.length;
  }
  return -1;
}

/**
 * แปลงเนื้อหาภายใน <w:p> เป็นข้อความ + สูตร OMML + รูปภาพที่ฝังอยู่
 */
function extractParagraphText(pXml, ctx) {
  let line = '';
  const tokenRe =
    /<m:oMathPara\b[^>]*>([\s\S]*?)<\/m:oMathPara>|<m:oMath\b[^>]*>([\s\S]*?)<\/m:oMath>|<a:blip\b[^>]*r:embed="([^"]+)"[^>]*\/?>|<v:imagedata\b[^>]*r:id="([^"]+)"[^>]*\/?>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>|<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g;
  let tm;
  while ((tm = tokenRe.exec(pXml))) {
    if (tm[1] !== undefined || tm[2] !== undefined) {
      const isDisplay = tm[1] !== undefined;
      const inner = isDisplay ? tm[1] : tm[2];
      const latex = ommlToLatex(inner);
      if (latex) {
        const id = `eq${ctx.formulas.length + 1}`;
        ctx.formulas.push({
          id,
          latex,
          display: isDisplay,
          source: 'word-equation',
          label: `สูตรจาก Word Equation #${ctx.formulas.length + 1}`,
        });
        line += isDisplay ? `$$${latex}$$` : `$${latex}$`;
      }
    } else if (tm[3] !== undefined || tm[4] !== undefined) {
      const rId = tm[3] || tm[4];
      const target = ctx.relsMap.get(rId);
      if (target && ctx.zip.has(target)) {
        let imgRecord = ctx.seenImgByTarget.get(target);
        if (!imgRecord) {
          const imgBuf = ctx.zip.get(target);
          const filename = path.basename(target);
          const mimeType = guessMime(filename);
          if (mimeType.startsWith('image/')) {
            const id = `img${ctx.images.length + 1}`;
            const dims = getImageDimensions(imgBuf);
            imgRecord = {
              id,
              filename,
              mimeType,
              width: dims.width,
              height: dims.height,
              sizeBytes: imgBuf.length,
              base64: imgBuf.toString('base64'),
              dataUrl: `data:${mimeType};base64,${imgBuf.toString('base64')}`,
              source: 'docx-embedded',
            };
            ctx.images.push(imgRecord);
            ctx.seenImgByTarget.set(target, imgRecord);
          }
        }
        if (imgRecord) {
          line += (line && !line.endsWith('\n') ? '\n' : '') + `[[IMG:${imgRecord.id}]]`;
        }
      }
    } else if (tm[0].startsWith('<w:tab')) {
      line += '\t';
    } else if (tm[0].startsWith('<w:br')) {
      line += '\n';
    } else if (tm[5] !== undefined) {
      line += unescapeXml(tm[5]);
    }
  }
  return line;
}

/**
 * แปลงตาราง Word (<w:tbl>) เป็นโครงสร้างแถว/คอลัมน์ พร้อมรองรับการผสานเซลล์ (gridSpan / vMerge) และสถานะไร้เส้นขอบ
 */
function parseTableBlock(tblXml, ctx) {
  // ตรวจจับว่าตารางนี้เป็นตารางไร้เส้นขอบหรือไม่ (เช่น ตารางหัวกระดาษใส่โลโก้ + ชื่อแบบฟอร์ม)
  const tblPrM = /<w:tblPr\b[^>]*>([\s\S]*?)<\/w:tblPr>/.exec(tblXml);
  const tblPr = tblPrM ? tblPrM[1] : '';
  const bordersM = /<w:tblBorders\b[^>]*>([\s\S]*?)<\/w:tblBorders>/.exec(tblPr);
  let borderless = false;
  if (bordersM) {
    const vals = [...bordersM[1].matchAll(/w:val="([^"]+)"/g)].map((m) => m[1].toLowerCase());
    if (vals.length > 0 && vals.every((v) => v === 'none' || v === 'nil')) {
      borderless = true;
    }
  }

  const trBlocks = extractDirectTagBlocks(tblXml, 'w:tr');
  const rows = [];
  const activeVAnchors = []; // columnIndex -> anchor cell object

  for (const trXml of trBlocks) {
    const tcBlocks = extractDirectTagBlocks(trXml, 'w:tc');
    const rowCells = [];
    let colIdx = 0;

    for (const tcXml of tcBlocks) {
      const tcPrM = /<w:tcPr\b[^>]*>([\s\S]*?)<\/w:tcPr>/.exec(tcXml);
      const tcPr = tcPrM ? tcPrM[1] : '';

      const spanM = /<w:gridSpan\b[^>]*w:val="(\d+)"[^>]*\/?>/.exec(tcPr);
      const colspan = spanM ? Math.max(1, Number(spanM[1])) : 1;

      const vMergeM = /<w:vMerge\b([^>]*)\/?>/.exec(tcPr);
      let vMerge = null;
      if (vMergeM) {
        const valM = /w:val="([^"]+)"/.exec(vMergeM[1]);
        vMerge = valM && valM[1] === 'restart' ? 'restart' : 'continue';
      }

      const alignM = /<w:jc\b[^>]*w:val="(center|right|left|both)"[^>]*\/?>/.exec(tcXml);
      const align = alignM ? (alignM[1] === 'both' ? 'left' : alignM[1]) : 'left';

      const cellParagraphs = extractDirectTagBlocks(tcXml, 'w:p').map((pInner) => extractParagraphText(pInner, ctx));
      const cellText = cellParagraphs.join('\n').trim();

      const cell = {
        text: cellText,
        colspan,
        rowspan: 1,
        vMerge,
        align,
        hidden: false,
      };

      if (vMerge === 'restart') {
        for (let c = colIdx; c < colIdx + colspan; c++) {
          activeVAnchors[c] = cell;
        }
      } else if (vMerge === 'continue') {
        const anchor = activeVAnchors[colIdx];
        if (anchor) {
          anchor.rowspan = (anchor.rowspan || 1) + 1;
          cell.hidden = true;
        }
      } else {
        for (let c = colIdx; c < colIdx + colspan; c++) {
          activeVAnchors[c] = null;
        }
      }

      rowCells.push(cell);
      colIdx += colspan;
    }

    if (rowCells.length > 0) rows.push(rowCells);
  }

  return { rows, borderless };
}

/**
 * อ่านไฟล์ .docx และดึงข้อความ, Tab, ตาราง Word (<w:tbl>), สูตร Word Equation (OMML -> LaTeX) และรูปภาพที่แทรกอยู่
 */
function parseDocx(buffer) {
  const zip = readZip(buffer);
  const docXmlBuf = zip.get('word/document.xml');
  if (!docXmlBuf) throw new Error('ไม่พบ word/document.xml');

  // ตัด <mc:Fallback> ออกเพื่อไม่ให้อ่านข้อความใน Text Box ของ Word ซ้ำ 2 รอบ
  const docXml = docXmlBuf
    .toString('utf8')
    .replace(/<mc:Fallback\b[^>]*>[\s\S]*?<\/mc:Fallback>/g, '');

  const relsMap = new Map();
  const relsBuf = zip.get('word/_rels/document.xml.rels');
  if (relsBuf) {
    const relsXml = relsBuf.toString('utf8');
    const relRe = /<Relationship\b[^>]*>/g;
    let rm;
    while ((rm = relRe.exec(relsXml))) {
      const idM = /Id="([^"]+)"/.exec(rm[0]);
      const targetM = /Target="([^"]+)"/.exec(rm[0]);
      if (idM && targetM) {
        const normalized = targetM[1].replace(/^\/?/, '');
        relsMap.set(idM[1], normalized.startsWith('word/') ? normalized : `word/${normalized}`);
      }
    }
  }

  const bodyMatch = /<w:body(?:\s[^>]*)?>([\s\S]*?)<\/w:body>/.exec(docXml);
  const bodyXml = bodyMatch ? bodyMatch[1] : docXml;

  const ctx = {
    zip,
    relsMap,
    formulas: [],
    images: [],
    seenImgByTarget: new Map(),
  };

  const tables = [];
  const lines = [];

  for (const block of extractBodyBlocks(bodyXml)) {
    if (block.type === 'table') {
      const parsedTbl = parseTableBlock(block.inner, ctx);
      if (parsedTbl.rows.length > 0) {
        const id = `tbl${tables.length + 1}`;
        tables.push({ id, rows: parsedTbl.rows, borderless: parsedTbl.borderless });
        lines.push(`[[TBL:${id}]]`);
      }
    } else {
      // แยกย่อหน้าใน Text Box (<w:txbxContent>) ออกจากเนื้อหาปกติเพื่อไม่ให้ชนกัน
      const txbxRe = /<w:txbxContent\b[^>]*>([\s\S]*?)<\/w:txbxContent>/g;
      const txbxLines = [];
      const cleanedP = block.inner.replace(txbxRe, (_, inner) => {
        for (const tp of extractDirectTagBlocks(inner, 'w:p')) {
          const t = extractParagraphText(tp, ctx);
          if (t) txbxLines.push(t);
        }
        return '';
      });
      for (const tl of txbxLines) lines.push(tl);
      const mainLine = extractParagraphText(cleanedP, ctx);
      if (mainLine || txbxLines.length === 0) {
        lines.push(mainLine);
      }
    }
  }

  return {
    text: lines.join('\n'),
    formulas: ctx.formulas,
    images: ctx.images,
    tables,
    profile: detectDocxProfile(zip, docXml, tables, ctx.images),
  };
}

/**
 * วิเคราะห์โปรไฟล์ของไฟล์ .docx ต้นฉบับ: ตรวจหาฟอนต์ทั้งหมดที่ใช้ และประเมินว่าจัดโครงสร้างไว้ดีอยู่แล้วหรือไม่
 */
function detectDocxProfile(zip, docXml, tables, images) {
  const fontSet = new Set();
  const collectFonts = (xml) => {
    if (!xml) return;
    const rfRe = /<w:rFonts\b([^>]*)\/?>/g;
    let m;
    while ((m = rfRe.exec(xml))) {
      const attrs = m[1];
      for (const attr of ['w:cs', 'w:ascii', 'w:hAnsi']) {
        const vm = new RegExp(`${attr}="([^"]+)"`).exec(attrs);
        if (vm && vm[1].trim()) fontSet.add(vm[1].trim());
      }
    }
  };
  collectFonts(docXml);
  if (fontSet.size === 0 && zip.has('word/styles.xml')) {
    collectFonts(zip.get('word/styles.xml').toString('utf8'));
  }

  const detectedFonts = [...fontSet];
  const hasMultipleFonts = detectedFonts.length > 1;
  const textBoxCount = (docXml.match(/<w:txbxContent\b/g) || []).length;
  const headingCount = (docXml.match(/<w:pStyle\b[^>]*w:val="Heading/gi) || []).length;
  const hasCustomLayout =
    hasMultipleFonts ||
    tables.length > 0 ||
    images.length > 0 ||
    textBoxCount > 0 ||
    headingCount >= 2;

  return {
    detectedFonts,
    hasMultipleFonts,
    hasGoodStructure: hasCustomLayout,
    tableCount: tables.length,
    imageCount: images.length,
    textBoxCount,
    headingCount,
  };
}

/**
 * ทำความสะอาดช่องว่าง/คำไทยภายใน <w:t> ของย่อหน้าหนึ่งย่อหน้า โดยคง <w:rFonts>, ขนาดฟอนต์, สี,
 * ตาราง, รูปภาพ, กล่องข้อความ และการจัดหน้าต้นฉบับไว้ 100%
 */
function cleanSingleParagraphXml(pInnerXml, opts) {
  // ปกป้องส่วนที่ห้ามแตะ: สมการ OMML และกล่องข้อความซ้อน (จะถูกทำความสะอาดในรอบของมันเอง)
  const protectedTokens = [];
  const mask = (s) => {
    const idx = protectedTokens.push(s) - 1;
    return `__PROT_${idx}__`;
  };

  let work = pInnerXml
    .replace(/<m:oMathPara\b[^>]*>[\s\S]*?<\/m:oMathPara>/g, mask)
    .replace(/<m:oMath\b[^>]*>[\s\S]*?<\/m:oMath>/g, mask)
    .replace(/<w:txbxContent\b[^>]*>[\s\S]*?<\/w:txbxContent>/g, mask);

  // ค้นหาทุก <w:t ...>...</w:t> ของย่อหน้านี้
  const tRe = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g;
  const matches = [];
  let m;
  while ((m = tRe.exec(work))) {
    matches.push({
      start: m.index,
      end: m.index + m[0].length,
      full: m[0],
      text: unescapeXml(m[1]),
      prependTab: false,
    });
  }

  if (matches.length === 0) {
    return work.replace(/__PROT_(\d+)__/g, (_, i) => protectedTokens[Number(i)]);
  }

  // ตรวจสอบว่าต้นย่อหน้ามี <w:tab/> อยู่ก่อนข้อความแรกแล้วหรือไม่
  const beforeFirst = work.slice(0, matches[0].start);
  const hasLeadingTab = /<w:tab\b[^>]*\/>/.test(beforeFirst);

  // 3.2 ต้นบรรทัด: Spacebar ซ้ำ -> แทรก <w:tab/> ตามระดับระยะจริง (คงฟอนต์ของ run แรกไว้ครบ)
  if (opts.leading !== false && !hasLeadingTab) {
    const firstNonEmptyIdx = matches.findIndex((seg) => seg.text.length > 0);
    if (firstNonEmptyIdx !== -1) {
      const seg = matches[firstNonEmptyIdx];
      const leadM = /^[ \u00A0\u3000]+/.exec(seg.text);
      if (leadM) {
        const rest = seg.text.slice(leadM[0].length);
        const hasAnyVisible = matches.some((x) => x.text.trim().length > 0);
        if (hasAnyVisible) {
          seg.text = rest;
          const len = leadM[0].length;
          if (len >= 2) {
            seg.prependTabs = len <= 10 ? 1 : Math.min(8, Math.max(2, Math.round(len / 8)));
          }
        }
      }
    }
  }

  // 3.3 ท้ายบรรทัด: ลบช่องว่างส่วนเกินที่ปลายข้อความสุดท้ายของย่อหน้า
  if (opts.trailing !== false) {
    for (let i = matches.length - 1; i >= 0; i--) {
      if (matches[i].text.length === 0) continue;
      const trimmed = matches[i].text.replace(/[ \u00A0\u3000]+$/, '');
      matches[i].text = trimmed;
      if (trimmed.length > 0) break;
    }
  }

  // 3.1 ลบ Spacebar ซ้ำระหว่างคำ (รวมถึงรอยต่อข้าม run) + แก้คำไทย
  let prevEndedWithSpace = false;
  for (const seg of matches) {
    if (!seg.text) continue;
    let t = seg.text;
    if (opts.double !== false) {
      if (prevEndedWithSpace && /^[ \u00A0\u3000]+/.test(t)) {
        t = t.replace(/^[ \u00A0\u3000]+/, '');
      } else {
        t = t.replace(/^[ \u00A0\u3000]{2,}/, ' ');
      }
      t = t.replace(/[ \u00A0\u3000]{2,}$/, ' ');
    }
    const cleaned = ThaiCleaner.analyze(t, {
      double: opts.double !== false,
      leading: false,
      trailing: false,
      thai: opts.thai !== false,
    }).text;
    seg.text = cleaned;
    if (cleaned.length > 0) {
      prevEndedWithSpace = /[ \u00A0]$/.test(cleaned);
    }
  }

  // ประกอบ XML ของย่อหน้ากลับโดยคงแท็ก <w:rPr>, <w:rFonts>, <w:sz>, <w:b/> เดิมทุกประการ
  let rebuilt = '';
  let cursor = 0;
  for (const seg of matches) {
    rebuilt += work.slice(cursor, seg.start);
    const tabPrefix = seg.prependTabs ? '<w:tab/>'.repeat(seg.prependTabs) : '';
    // แปลง \t ภายในข้อความ (จากการจัดระยะคอลัมน์ 3.2) เป็น <w:tab/> จริงใน Word
    const parts = seg.text.split('\t');
    const textXml = parts
      .map((part, idx) => {
        const tNode = part.length > 0 || parts.length === 1 ? `<w:t xml:space="preserve">${escapeXml(part)}</w:t>` : '';
        return idx < parts.length - 1 ? `${tNode}<w:tab/>` : tNode;
      })
      .join('');
    rebuilt += `${tabPrefix}${textXml}`;
    cursor = seg.end;
  }
  rebuilt += work.slice(cursor);

  return rebuilt.replace(/__PROT_(\d+)__/g, (_, i) => protectedTokens[Number(i)]);
}

/**
 * ทำความสะอาดเฉพาะข้อความในไฟล์ .docx ต้นฉบับแบบ In-Place (คงฟอนต์ทุกแบบ โครงสร้าง ตาราง รูปภาพ
 * กล่องข้อความ ระยะขอบ และหัว/ท้ายกระดาษต้นฉบับไว้ 100%)
 */
function cleanDocxInPlace(originalBuffer, cleanerOpts = {}) {
  const zip = readZip(originalBuffer);
  const docXmlBuf = zip.get('word/document.xml');
  if (!docXmlBuf) throw new Error('ไม่พบ word/document.xml ในไฟล์ต้นฉบับ');

  const opts = Object.assign({ double: true, leading: true, trailing: true, thai: true }, cleanerOpts);

  function walkAndCleanParagraphs(xml) {
    let out = '';
    let pos = 0;
    while (pos < xml.length) {
      const idx = findNextTag(xml, 'w:p', pos);
      if (idx === -1) {
        out += xml.slice(pos);
        break;
      }
      const openEnd = xml.indexOf('>', idx);
      if (openEnd === -1) {
        out += xml.slice(pos);
        break;
      }
      if (xml[openEnd - 1] === '/') {
        out += xml.slice(pos, openEnd + 1);
        pos = openEnd + 1;
        continue;
      }
      const block = findBalancedElement(xml, 'w:p', idx);
      if (!block) {
        out += xml.slice(pos);
        break;
      }
      out += xml.slice(pos, openEnd + 1);
      // ทำความสะอาดย่อหน้าที่ซ้อนอยู่ใน Text Box ก่อน แล้วค่อยทำความสะอาดย่อหน้าชั้นนอก
      let innerCleaned = block.inner.replace(
        /<w:txbxContent\b([^>]*)>([\s\S]*?)<\/w:txbxContent>/g,
        (_, attrs, txbxInner) => `<w:txbxContent${attrs}>${walkAndCleanParagraphs(txbxInner)}</w:txbxContent>`
      );
      innerCleaned = cleanSingleParagraphXml(innerCleaned, opts);
      out += innerCleaned + '</w:p>';
      pos = block.end;
    }
    return out;
  }

  const cleanedDocXml = walkAndCleanParagraphs(docXmlBuf.toString('utf8'));
  const entries = [];
  for (const [name, data] of zip.entries()) {
    if (name === 'word/document.xml') {
      entries.push({ name, data: cleanedDocXml });
    } else {
      entries.push({ name, data });
    }
  }
  return writeZip(entries);
}

/**
 * สร้าง XML <w:drawing> สำหรับฝังรูปภาพจริงลงในไฟล์ .docx
 */
function buildDrawingRunXml(imgEntry, docPrId) {
  const MAX_CX = 5328000;
  const MAX_CY = 6800000;
  let cx = Math.max(1, (imgEntry.width || 480) * 9525);
  let cy = Math.max(1, (imgEntry.height || 320) * 9525);
  if (cx > MAX_CX) {
    const scale = MAX_CX / cx;
    cx = Math.round(cx * scale);
    cy = Math.round(cy * scale);
  }
  if (cy > MAX_CY) {
    const scale = MAX_CY / cy;
    cx = Math.round(cx * scale);
    cy = Math.round(cy * scale);
  }

  const safeName = escapeXml(imgEntry.filename || `image${docPrId}.png`);
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${docPrId}" name="${safeName}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${docPrId}" name="${safeName}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${imgEntry.rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
}

/**
 * สร้าง XML ตาราง Word (<w:tbl>) พร้อมเส้นขอบและการผสานเซลล์ (gridSpan / vMerge)
 */
function buildTableXml(tableObj, opts, imgCtx) {
  const font = opts.fontName || 'TH SarabunPSK';
  const rPr = `<w:rPr><w:rFonts w:ascii="${escapeXml(font)}" w:hAnsi="${escapeXml(font)}" w:cs="${escapeXml(font)}"/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr>`;

  const rowsXml = (tableObj.rows || [])
    .map((row, rowIdx) => {
      const cellsXml = row
        .map((cell) => {
          const spanXml = cell.colspan > 1 ? `<w:gridSpan w:val="${cell.colspan}"/>` : '';
          const vMergeXml =
            cell.vMerge === 'restart'
              ? '<w:vMerge w:val="restart"/>'
              : cell.vMerge === 'continue'
              ? '<w:vMerge/>'
              : '';
          const jc = cell.align === 'center' || rowIdx === 0 ? '<w:jc w:val="center"/>' : '';
          const cellLines = String(cell.text || '').split('\n');
          const cellParas = cellLines
            .map((line) => {
              const trimmed = line.trim();
              const imgM = /^\[\[IMG:([^\]]+)\]\]$/.exec(trimmed);
              if (imgM && imgCtx && imgCtx.byId.has(imgM[1])) {
                const idNum = ++imgCtx.docPrSeq;
                return `<w:p><w:pPr>${jc}<w:spacing w:after="40"/></w:pPr>${buildDrawingRunXml(imgCtx.byId.get(imgM[1]), idNum)}</w:p>`;
              }
              return `<w:p><w:pPr>${jc}<w:spacing w:after="40"/></w:pPr><w:r>${rPr}<w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r></w:p>`;
            })
            .join('');
          return `<w:tc><w:tcPr>${spanXml}${vMergeXml}<w:vAlign w:val="center"/></w:tcPr>${cellParas}</w:tc>`;
        })
        .join('');
      return `<w:tr>${cellsXml}</w:tr>`;
    })
    .join('\n      ');

  const borderVal = tableObj.borderless ? 'none' : 'single';
  const borderColor = tableObj.borderless ? 'auto' : '000000';
  const borderSz = tableObj.borderless ? '0' : '4';

  return `<w:tbl>
      <w:tblPr>
        <w:tblW w:w="5000" w:type="pct"/>
        <w:tblBorders>
          <w:top w:val="${borderVal}" w:sz="${borderSz}" w:space="0" w:color="${borderColor}"/>
          <w:left w:val="${borderVal}" w:sz="${borderSz}" w:space="0" w:color="${borderColor}"/>
          <w:bottom w:val="${borderVal}" w:sz="${borderSz}" w:space="0" w:color="${borderColor}"/>
          <w:right w:val="${borderVal}" w:sz="${borderSz}" w:space="0" w:color="${borderColor}"/>
          <w:insideH w:val="${borderVal}" w:sz="${borderSz}" w:space="0" w:color="${borderColor}"/>
          <w:insideV w:val="${borderVal}" w:sz="${borderSz}" w:space="0" w:color="${borderColor}"/>
        </w:tblBorders>
        <w:tblCellMar>
          <w:top w:w="60" w:type="dxa"/><w:left w:w="80" w:type="dxa"/>
          <w:bottom w:w="60" w:type="dxa"/><w:right w:w="80" w:type="dxa"/>
        </w:tblCellMar>
      </w:tblPr>
      ${rowsXml}
    </w:tbl>`;
}

/**
 * แปลงข้อความหนึ่งย่อหน้า (รองรับ Tab, ตาราง [[TBL:id]], สูตร $...$/$$...$$ และรูปภาพ [[IMG:id]]) เป็น XML ของ Word
 */
function buildParagraphXml(rawLine, opts = {}, imgCtx = null, tblMap = null) {
  const font = opts.fontName || 'TH SarabunPSK';
  const trimmed = rawLine.trim();

  // ตาราง Word: [[TBL:tbl1]]
  const soloTbl = /^\[\[TBL:([^\]]+)\]\]$/.exec(trimmed);
  if (soloTbl) {
    const tblObj = tblMap && tblMap.get(soloTbl[1]);
    return tblObj ? buildTableXml(tblObj, opts, imgCtx) : '';
  }

  // รูปภาพเดี่ยวในย่อหน้า: [[IMG:img1]]
  const soloImg = /^\[\[IMG:([^\]]+)\]\]$/.exec(trimmed);
  if (soloImg) {
    const imgEntry = imgCtx && imgCtx.byId.get(soloImg[1]);
    if (imgEntry) {
      const idNum = ++imgCtx.docPrSeq;
      return `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="120" w:after="120"/></w:pPr>${buildDrawingRunXml(imgEntry, idNum)}</w:p>`;
    }
    const fallbackOcr = imgCtx && imgCtx.ocrFallback.get(soloImg[1]);
    if (!fallbackOcr) return '';
    rawLine = fallbackOcr;
  }

  const isHeading1 = /^#\s+/.test(rawLine) || (!rawLine.startsWith('\t') && /^\d+\.\s+[^\n]{1,70}$/.test(rawLine.trim()));
  const isHeading2 = /^##\s+/.test(rawLine);

  let cleanLine = rawLine;
  let styleXml = '';
  let sizeHalfPt = 32;
  let boldXml = '';
  let spaceAfter = 120;

  if (isHeading1) {
    cleanLine = rawLine.replace(/^#\s+/, '');
    styleXml = '<w:pStyle w:val="Heading1"/>';
    sizeHalfPt = 36;
    boldXml = '<w:b/><w:bCs/>';
    spaceAfter = 160;
  } else if (isHeading2) {
    cleanLine = rawLine.replace(/^##\s+/, '');
    styleXml = '<w:pStyle w:val="Heading2"/>';
    sizeHalfPt = 34;
    boldXml = '<w:b/><w:bCs/>';
    spaceAfter = 120;
  }

  const rPr = `<w:rPr><w:rFonts w:ascii="${escapeXml(font)}" w:hAnsi="${escapeXml(font)}" w:cs="${escapeXml(font)}"/>${boldXml}<w:sz w:val="${sizeHalfPt}"/><w:szCs w:val="${sizeHalfPt}"/></w:rPr>`;
  const pPr = `<w:pPr>${styleXml}<w:spacing w:after="${spaceAfter}" w:line="276" w:lineRule="auto"/></w:pPr>`;

  const displayMatch = /^\s*\$\$([\s\S]+?)\$\$\s*$/.exec(cleanLine);
  if (displayMatch) {
    return `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="120" w:after="120"/></w:pPr><m:oMathPara>${latexToOmml(displayMatch[1])}</m:oMathPara></w:p>`;
  }

  const parts = [];
  const segRe = /(\[\[(?:IMG|TBL):[^\]]+\]\]|\$\$[^$\n]+?\$\$|\$[^$\n]+?\$|\t)/g;
  let last = 0;
  let m;
  while ((m = segRe.exec(cleanLine))) {
    if (m.index > last) {
      parts.push(`<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(cleanLine.slice(last, m.index))}</w:t></w:r>`);
    }
    const tok = m[0];
    if (tok === '\t') {
      parts.push(`<w:r>${rPr}<w:tab/></w:r>`);
    } else if (tok.startsWith('[[IMG:')) {
      const imgId = tok.slice(6, -2);
      const imgEntry = imgCtx && imgCtx.byId.get(imgId);
      if (imgEntry) {
        const idNum = ++imgCtx.docPrSeq;
        parts.push(buildDrawingRunXml(imgEntry, idNum));
      } else if (imgCtx && imgCtx.ocrFallback.get(imgId)) {
        parts.push(`<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(imgCtx.ocrFallback.get(imgId))}</w:t></w:r>`);
      }
    } else if (tok.startsWith('[[TBL:')) {
      // inline table marker ignored inside paragraph
    } else if (tok.startsWith('$$')) {
      parts.push(latexToOmml(tok.slice(2, -2)));
    } else {
      parts.push(latexToOmml(tok.slice(1, -1)));
    }
    last = m.index + tok.length;
  }
  if (last < cleanLine.length) {
    parts.push(`<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(cleanLine.slice(last))}</w:t></w:r>`);
  }

  return `<w:p>${pPr}${parts.join('')}</w:p>`;
}

/**
 * สร้างไฟล์ .docx มาตรฐานขนาดกระดาษ A4 พร้อมรองรับภาษาไทย, Tab, ตาราง Word, สูตร OMML และรูปภาพจริง
 */
function buildDocx({ text = '', images = [], tables = [], fontName = 'TH SarabunPSK', marginPreset = 'standard' }) {
  const imgCtx = { byId: new Map(), ocrFallback: new Map(), docPrSeq: 0 };
  const mediaZipEntries = [];
  const imageRels = [];
  const usedExts = new Map();

  let imgIdx = 0;
  for (const img of Array.isArray(images) ? images : []) {
    if (!img || !img.id) continue;
    if (img.ocrText) imgCtx.ocrFallback.set(img.id, String(img.ocrText));
    if (!img.base64) continue;
    const buf = Buffer.from(img.base64, 'base64');
    if (buf.length === 0) continue;

    imgIdx++;
    const ext = extFromMime(img.mimeType, img.filename);
    const mime = img.mimeType || guessMime(`a.${ext}`);
    const mediaRelTarget = `media/image${imgIdx}.${ext}`;
    const rId = `rIdImg${imgIdx}`;
    const dims = (img.width && img.height) ? { width: img.width, height: img.height } : getImageDimensions(buf);

    imgCtx.byId.set(img.id, {
      id: img.id,
      rId,
      filename: img.filename || `image${imgIdx}.${ext}`,
      width: dims.width,
      height: dims.height,
    });
    mediaZipEntries.push({ name: `word/${mediaRelTarget}`, data: buf });
    imageRels.push(
      `  <Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${mediaRelTarget}"/>`
    );
    usedExts.set(ext, mime);
  }

  const tblMap = new Map();
  for (const tbl of Array.isArray(tables) ? tables : []) {
    if (tbl && tbl.id) tblMap.set(tbl.id, tbl);
  }

  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const bodyParas = lines
    .map((line) => buildParagraphXml(line, { fontName }, imgCtx, tblMap))
    .filter(Boolean)
    .join('\n    ');

  const margins = marginPreset === 'thai-academic'
    ? { top: 2160, right: 1440, bottom: 1440, left: 2160 }
    : { top: 1440, right: 1440, bottom: 1440, left: 1440 };

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
            xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"
            xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
            xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
            xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
            xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
  <w:body>
    ${bodyParas}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="${margins.top}" w:right="${margins.right}" w:bottom="${margins.bottom}" w:left="${margins.left}" w:header="720" w:footer="720" w:gutter="0"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:rPr>
      <w:rFonts w:ascii="${escapeXml(fontName)}" w:hAnsi="${escapeXml(fontName)}" w:cs="${escapeXml(fontName)}"/>
      <w:sz w:val="32"/><w:szCs w:val="32"/>
    </w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:basedOn w:val="Normal"/>
    <w:rPr><w:b/><w:bCs/><w:sz w:val="36"/><w:szCs w:val="36"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
    <w:basedOn w:val="Normal"/>
    <w:rPr><w:b/><w:bCs/><w:sz w:val="34"/><w:szCs w:val="34"/></w:rPr>
  </w:style>
</w:styles>`;

  const extraImageTypes = [...usedExts.entries()]
    .map(([ext, mime]) => `  <Default Extension="${ext}" ContentType="${mime}"/>`)
    .join('\n');

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
${extraImageTypes ? extraImageTypes + '\n' : ''}  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
${imageRels.length ? imageRels.join('\n') + '\n' : ''}</Relationships>`;

  return writeZip([
    { name: '[Content_Types].xml', data: contentTypesXml },
    { name: '_rels/.rels', data: rootRelsXml },
    { name: 'word/document.xml', data: documentXml },
    { name: 'word/styles.xml', data: stylesXml },
    { name: 'word/_rels/document.xml.rels', data: docRelsXml },
    ...mediaZipEntries,
  ]);
}

module.exports = {
  validateUpload,
  parseDocx,
  buildDocx,
  cleanDocxInPlace,
  detectDocxProfile,
  getImageDimensions,
  MAX_FILE_BYTES,
};
