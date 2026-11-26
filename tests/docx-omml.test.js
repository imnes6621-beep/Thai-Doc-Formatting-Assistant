'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readZip, writeZip } = require('../lib/zip');
const { ommlToLatex, latexToOmml } = require('../lib/omml');
const { validateUpload, parseDocx, buildDocx, cleanDocxInPlace } = require('../lib/docx');

test('ZIP read/write round-trip', () => {
  const buf = writeZip([
    { name: 'hello.txt', data: 'สวัสดีภาษาไทย 123' },
    { name: 'dir/data.xml', data: '<root>ok</root>' },
  ]);
  const map = readZip(buf);
  assert.equal(map.get('hello.txt').toString('utf8'), 'สวัสดีภาษาไทย 123');
  assert.equal(map.get('dir/data.xml').toString('utf8'), '<root>ok</root>');
});

test('OMML -> LaTeX แปลงสูตรกำลังสอง (Quadratic Formula)', () => {
  const omml = `
    <m:oMath>
      <m:r><m:t>x=</m:t></m:r>
      <m:f>
        <m:num>
          <m:r><m:t>-b±</m:t></m:r>
          <m:rad>
            <m:radPr><m:degHide m:val="1"/></m:radPr>
            <m:e>
              <m:sSup><m:e><m:r><m:t>b</m:t></m:r></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup>
              <m:r><m:t>-4ac</m:t></m:r>
            </m:e>
          </m:rad>
        </m:num>
        <m:den><m:r><m:t>2a</m:t></m:r></m:den>
      </m:f>
    </m:oMath>`;
  const latex = ommlToLatex(omml);
  assert.equal(latex, 'x=\\frac{-b\\pm \\sqrt{b^{2}-4ac}}{2a}');
});

test('LaTeX -> OMML -> LaTeX round-trip สำหรับเศษส่วนและรากที่สอง', () => {
  const omml = latexToOmml('x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}');
  assert.ok(omml.includes('<m:f>'));
  assert.ok(omml.includes('<m:rad>'));
  assert.ok(omml.includes('<m:sSup>'));
  const back = ommlToLatex(omml);
  assert.ok(back.includes('\\frac'));
  assert.ok(back.includes('\\sqrt'));
  assert.ok(back.includes('b^{2}'));
});

test('DOCX build -> validate -> parse round-trip พร้อม Tab และสูตรคณิตศาสตร์', () => {
  const input = [
    '# 1. บทคัดย่อ',
    '\tการศึกษาและพัฒนาเว็บแอปพลิเคชันภาษาไทย',
    '$$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$',
  ].join('\n');

  const docxBuf = buildDocx({ text: input, fontName: 'TH SarabunPSK', marginPreset: 'thai-academic' });
  const check = validateUpload('report.docx', docxBuf);
  assert.equal(check.valid, true);

  const parsed = parseDocx(docxBuf);
  assert.ok(parsed.text.includes('1. บทคัดย่อ'));
  assert.ok(parsed.text.includes('\tการศึกษาและพัฒนาเว็บแอปพลิเคชันภาษาไทย'));
  assert.equal(parsed.formulas.length, 1);
  assert.equal(parsed.formulas[0].source, 'word-equation');
  assert.ok(parsed.formulas[0].latex.includes('\\frac'));
});

test('validateUpload ปฏิเสธไฟล์ไม่ถูกต้องก่อนเรียก API (0 Token)', () => {
  assert.equal(validateUpload('virus.exe', Buffer.from('abc')).valid, false);
  assert.equal(validateUpload('empty.txt', Buffer.from('   ')).valid, false);
  assert.equal(validateUpload('corrupt.docx', Buffer.from('not a zip')).valid, false);
  assert.equal(validateUpload('ok.txt', Buffer.from('ข้อความทดสอบ')).valid, true);
});

test('DOCX build ฝังรูปภาพจริงแทน [[IMG:img1]] ไม่ปล่อยแท็กข้อความหลุดออก', () => {
  // 1x1 valid PNG binary
  const png1x1 = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
  );
  const docxBuf = buildDocx({
    text: 'แบบ คง.01\n[[IMG:img1]]\nแบบฟอร์มการเขียนโครงงาน',
    images: [{ id: 'img1', filename: 'logo.png', mimeType: 'image/png', base64: png1x1.toString('base64') }],
  });

  const zip = readZip(docxBuf);
  const xml = zip.get('word/document.xml').toString('utf8');
  assert.ok(!xml.includes('[[IMG:img1]]'), 'ต้องไม่มีข้อความ [[IMG:img1]] หลุดอยู่ใน word/document.xml');
  assert.ok(xml.includes('<w:drawing>'), 'ต้องฝัง <w:drawing> รูปภาพจริงใน .docx');
  assert.ok(zip.has('word/media/image1.png'), 'ต้องมีไฟล์รูปจริงใน word/media/image1.png');

  const parsed = parseDocx(docxBuf);
  assert.equal(parsed.images.length, 1);
  assert.equal(parsed.images[0].mimeType, 'image/png');
  assert.equal(parsed.images[0].width, 1);
  assert.equal(parsed.images[0].height, 1);
});

test('DOCX parse/build คงโครงสร้างตาราง Word (<w:tbl>) พร้อมผสานเซลล์ (colspan/rowspan) แบบ คง.01', () => {
  const sampleTables = [
    {
      id: 'tbl1',
      rows: [
        [
          { text: 'ขั้นตอน\nการดำเนินงาน', colspan: 1, rowspan: 2, vMerge: 'restart', align: 'center', hidden: false },
          { text: 'ตุลาคม', colspan: 4, rowspan: 1, vMerge: null, align: 'center', hidden: false },
          { text: 'พฤศจิกายน', colspan: 4, rowspan: 1, vMerge: null, align: 'center', hidden: false },
        ],
        [
          { text: '', colspan: 1, rowspan: 1, vMerge: 'continue', align: 'center', hidden: true },
          { text: '1', colspan: 1, rowspan: 1, vMerge: null, align: 'center', hidden: false },
          { text: '2', colspan: 1, rowspan: 1, vMerge: null, align: 'center', hidden: false },
          { text: '3', colspan: 1, rowspan: 1, vMerge: null, align: 'center', hidden: false },
          { text: '4', colspan: 1, rowspan: 1, vMerge: null, align: 'center', hidden: false },
          { text: '1', colspan: 1, rowspan: 1, vMerge: null, align: 'center', hidden: false },
          { text: '2', colspan: 1, rowspan: 1, vMerge: null, align: 'center', hidden: false },
          { text: '3', colspan: 1, rowspan: 1, vMerge: null, align: 'center', hidden: false },
          { text: '4', colspan: 1, rowspan: 1, vMerge: null, align: 'center', hidden: false },
        ],
        [
          { text: '1. ศึกษา', colspan: 1, rowspan: 1, vMerge: null, align: 'left', hidden: false },
          ...Array.from({ length: 8 }, () => ({ text: '', colspan: 1, rowspan: 1, vMerge: null, align: 'center', hidden: false })),
        ],
      ],
    },
  ];

  const docxBuf = buildDocx({
    text: '12. แผนการดำเนินงาน\n[[TBL:tbl1]]\n13. งบประมาณ',
    tables: sampleTables,
  });

  const parsed = parseDocx(docxBuf);
  assert.ok(parsed.text.includes('[[TBL:tbl1]]'));
  assert.equal(parsed.tables.length, 1);
  assert.equal(parsed.tables[0].rows.length, 3);
  assert.equal(parsed.tables[0].rows[0][0].rowspan, 2);
  assert.equal(parsed.tables[0].rows[0][1].colspan, 4);
  assert.equal(parsed.tables[0].rows[1][0].hidden, true);
  assert.equal(parsed.tables[0].rows[2][0].text, '1. ศึกษา');
});

test('cleanDocxInPlace คงฟอนต์มากกว่า 1 แบบและคงโครงสร้างตารางต้นฉบับ 100% พร้อมแก้เฉพาะช่องว่าง', () => {
  // สร้าง .docx ต้นฉบับที่มี 2 ฟอนต์ (TH SarabunPSK + Times New Roman) และช่องว่างซ้ำ
  const multiFontDocXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p>
      <w:r>
        <w:rPr><w:rFonts w:ascii="TH SarabunPSK" w:hAnsi="TH SarabunPSK" w:cs="TH SarabunPSK"/><w:b/></w:rPr>
        <w:t xml:space="preserve">    แบบ   คง.01   </w:t>
      </w:r>
      <w:r>
        <w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/></w:rPr>
        <w:t xml:space="preserve">  Project   Form   </w:t>
      </w:r>
    </w:p>
    <w:tbl>
      <w:tr><w:tc><w:p><w:r><w:rPr><w:rFonts w:cs="Angsana New"/></w:rPr><w:t>  แผน   งาน  </w:t></w:r></w:p></w:tc></w:tr>
    </w:tbl>
  </w:body>
</w:document>`;

  const origBuf = writeZip([
    { name: '[Content_Types].xml', data: '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>' },
    { name: 'word/document.xml', data: multiFontDocXml },
  ]);

  // 1. ตรวจจับได้ว่ามีหลายฟอนต์และมีโครงสร้างตารางอยู่แล้ว
  const parsedOrig = parseDocx(origBuf);
  assert.equal(parsedOrig.profile.hasMultipleFonts, true);
  assert.equal(parsedOrig.profile.hasGoodStructure, true);
  assert.ok(parsedOrig.profile.detectedFonts.includes('TH SarabunPSK'));
  assert.ok(parsedOrig.profile.detectedFonts.includes('Times New Roman'));
  assert.ok(parsedOrig.profile.detectedFonts.includes('Angsana New'));

  // 2. ทำความสะอาดแบบ In-Place: ช่องว่างซ้ำหายไป แต่ฟอนต์ทั้ง 3 แบบและตารางต้องอยู่ครบ 100%
  const cleanedBuf = cleanDocxInPlace(origBuf, { double: true, leading: true, trailing: true, thai: true });
  const cleanedXml = readZip(cleanedBuf).get('word/document.xml').toString('utf8');
  assert.ok(cleanedXml.includes('TH SarabunPSK'), 'ต้องคงฟอนต์ TH SarabunPSK ไว้');
  assert.ok(cleanedXml.includes('Times New Roman'), 'ต้องคงฟอนต์ Times New Roman ไว้');
  assert.ok(cleanedXml.includes('Angsana New'), 'ต้องคงฟอนต์ Angsana New ไว้');
  assert.ok(cleanedXml.includes('<w:tab/>'), 'ต้องแปลง Spacebar ต้นบรรทัดเป็น <w:tab/>');
  assert.ok(cleanedXml.includes('<w:tbl>'), 'ต้องคงตารางต้นฉบับไว้ 100%');

  const parsedClean = parseDocx(cleanedBuf);
  assert.ok(parsedClean.text.includes('\tแบบ คง.01 Project Form'));
  assert.equal(parsedClean.tables[0].rows[0][0].text, 'แผน งาน');
});

test('DOCX ตรวจจับตารางไร้เส้นขอบ (borderless) เช่น หัวกระดาษใส่โลโก้', () => {
  const docxBuf = buildDocx({
    text: '[[TBL:tbl1]]',
    tables: [
      {
        id: 'tbl1',
        borderless: true,
        rows: [[{ text: 'ตรา', colspan: 1, rowspan: 1, vMerge: null, align: 'center', hidden: false }, { text: 'แบบฟอร์มโครงงาน', colspan: 1, rowspan: 1, vMerge: null, align: 'left', hidden: false }]],
      },
    ],
  });
  const parsed = parseDocx(docxBuf);
  assert.equal(parsed.tables.length, 1);
  assert.equal(parsed.tables[0].borderless, true);
});
