'use strict';
const path = require('node:path');
const { readZip, writeZip } = require('./zip');
const { ommlToLatex, latexToOmml } = require('./omml');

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
  return 'application/octet-stream';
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
 * อ่านไฟล์ .docx และดึงข้อความ, Tab, สูตร Word Equation (OMML -> LaTeX) และรูปภาพที่แทรกอยู่ในเอกสาร
 */
function parseDocx(buffer) {
  const zip = readZip(buffer);
  const docXmlBuf = zip.get('word/document.xml');
  if (!docXmlBuf) throw new Error('ไม่พบ word/document.xml');
  const docXml = docXmlBuf.toString('utf8');

  // อ่าน relationships เพื่อจับคู่ rId -> word/media/...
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

  const formulas = [];
  const images = [];
  const seenImgByTarget = new Map();
  const paragraphs = [];

  // แยกทีละย่อหน้า <w:p ...>...</w:p>
  const pRe = /<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g;
  let pm;
  while ((pm = pRe.exec(docXml))) {
    const pXml = pm[1];
    let line = '';

    // สแกนโทเคนตามลำดับ: สมการ OMML, รูปภาพ blip/imagedata, แท็บ, ขึ้นบรรทัดใหม่, ข้อความ
    const tokenRe =
      /<m:oMathPara\b[^>]*>([\s\S]*?)<\/m:oMathPara>|<m:oMath\b[^>]*>([\s\S]*?)<\/m:oMath>|<a:blip\b[^>]*r:embed="([^"]+)"[^>]*\/?>|<v:imagedata\b[^>]*r:id="([^"]+)"[^>]*\/?>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>|<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g;
    let tm;
    while ((tm = tokenRe.exec(pXml))) {
      if (tm[1] !== undefined || tm[2] !== undefined) {
        const isDisplay = tm[1] !== undefined;
        const inner = isDisplay ? tm[1] : tm[2];
        const latex = ommlToLatex(inner);
        if (latex) {
          const id = `eq${formulas.length + 1}`;
          formulas.push({
            id,
            latex,
            display: isDisplay,
            source: 'word-equation',
            label: `สูตรจาก Word Equation #${formulas.length + 1}`,
          });
          line += isDisplay ? `$$${latex}$$` : `$${latex}$`;
        }
      } else if (tm[3] !== undefined || tm[4] !== undefined) {
        const rId = tm[3] || tm[4];
        const target = relsMap.get(rId);
        if (target && zip.has(target)) {
          let imgRecord = seenImgByTarget.get(target);
          if (!imgRecord) {
            const imgBuf = zip.get(target);
            const filename = path.basename(target);
            const mimeType = guessMime(filename);
            if (mimeType.startsWith('image/')) {
              const id = `img${images.length + 1}`;
              imgRecord = {
                id,
                filename,
                mimeType,
                sizeBytes: imgBuf.length,
                base64: imgBuf.toString('base64'),
                dataUrl: `data:${mimeType};base64,${imgBuf.toString('base64')}`,
                source: 'docx-embedded',
              };
              images.push(imgRecord);
              seenImgByTarget.set(target, imgRecord);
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

    paragraphs.push(line);
  }

  return {
    text: paragraphs.join('\n'),
    formulas,
    images,
  };
}

/**
 * แปลงข้อความหนึ่งย่อหน้า (รองรับ Tab และสูตร $...$ / $$...$$) เป็น XML ย่อหน้าของ Word
 */
function buildParagraphXml(rawLine, opts = {}) {
  const font = opts.fontName || 'TH SarabunPSK';
  const isHeading1 = /^#\s+/.test(rawLine) || (!rawLine.startsWith('\t') && /^\d+\.\s+[^\n]{1,70}$/.test(rawLine.trim()));
  const isHeading2 = /^##\s+/.test(rawLine);

  let cleanLine = rawLine;
  let styleXml = '';
  let sizeHalfPt = 32; // 16pt (TH SarabunPSK standard for Thai academic/official docs)
  let boldXml = '';
  let spaceAfter = 120;

  if (isHeading1) {
    cleanLine = rawLine.replace(/^#\s+/, '');
    styleXml = '<w:pStyle w:val="Heading1"/>';
    sizeHalfPt = 36; // 18pt bold
    boldXml = '<w:b/><w:bCs/>';
    spaceAfter = 160;
  } else if (isHeading2) {
    cleanLine = rawLine.replace(/^##\s+/, '');
    styleXml = '<w:pStyle w:val="Heading2"/>';
    sizeHalfPt = 34; // 17pt bold
    boldXml = '<w:b/><w:bCs/>';
    spaceAfter = 120;
  }

  const rPr = `<w:rPr><w:rFonts w:ascii="${escapeXml(font)}" w:hAnsi="${escapeXml(font)}" w:cs="${escapeXml(font)}"/>${boldXml}<w:sz w:val="${sizeHalfPt}"/><w:szCs w:val="${sizeHalfPt}"/></w:rPr>`;
  const pPr = `<w:pPr>${styleXml}<w:spacing w:after="${spaceAfter}" w:line="276" w:lineRule="auto"/></w:pPr>`;

  // Display math paragraph: $$...$$
  const displayMatch = /^\s*\$\$([\s\S]+?)\$\$\s*$/.exec(cleanLine);
  if (displayMatch) {
    return `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="120" w:after="120"/></w:pPr><m:oMathPara>${latexToOmml(displayMatch[1])}</m:oMathPara></w:p>`;
  }

  // Split inline math $...$ and tabs
  const parts = [];
  const segRe = /(\$\$[^$\n]+?\$\$|\$[^$\n]+?\$|\t)/g;
  let last = 0;
  let m;
  while ((m = segRe.exec(cleanLine))) {
    if (m.index > last) {
      parts.push(`<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(cleanLine.slice(last, m.index))}</w:t></w:r>`);
    }
    const tok = m[0];
    if (tok === '\t') {
      parts.push(`<w:r>${rPr}<w:tab/></w:r>`);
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
 * สร้างไฟล์ .docx มาตรฐานขนาดกระดาษ A4 พร้อมรองรับภาษาไทย, Tab และสูตร Word Equation (OMML)
 */
function buildDocx({ text = '', fontName = 'TH SarabunPSK', marginPreset = 'standard' }) {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const bodyParas = lines.map((line) => buildParagraphXml(line, { fontName })).join('\n    ');

  // ระยะขอบกระดาษ A4 (หน่วย twips: 1 นิ้ว = 1440 twips)
  const margins = marginPreset === 'thai-academic'
    ? { top: 2160, right: 1440, bottom: 1440, left: 2160 } // บน/ซ้าย 1.5", ขวา/ล่าง 1" (มาตรฐานรายงานไทย)
    : { top: 1440, right: 1440, bottom: 1440, left: 1440 }; // 1" ทุกด้าน

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
            xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"
            xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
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

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  return writeZip([
    { name: '[Content_Types].xml', data: contentTypesXml },
    { name: '_rels/.rels', data: rootRelsXml },
    { name: 'word/document.xml', data: documentXml },
    { name: 'word/styles.xml', data: stylesXml },
    { name: 'word/_rels/document.xml.rels', data: docRelsXml },
  ]);
}

module.exports = { validateUpload, parseDocx, buildDocx, MAX_FILE_BYTES };
