'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readZip, writeZip } = require('../lib/zip');
const { ommlToLatex, latexToOmml } = require('../lib/omml');
const { validateUpload, parseDocx, buildDocx } = require('../lib/docx');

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
