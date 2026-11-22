'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const { handleRequest } = require('../server');
const { buildDocx, parseDocx } = require('../lib/docx');

function invoke(method, url, bodyObj, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const payload = bodyObj !== undefined ? Buffer.from(JSON.stringify(bodyObj), 'utf8') : Buffer.alloc(0);
    const req = Readable.from(payload.length ? [payload] : []);
    req.method = method;
    req.url = url;
    req.headers = { host: '127.0.0.1:3000', ...extraHeaders };

    const chunks = [];
    let statusCode = 200;
    let headers = {};
    const res = {
      writeHead(code, hdrs) {
        statusCode = code;
        headers = hdrs || {};
      },
      end(chunk) {
        if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'));
        const buf = Buffer.concat(chunks);
        resolve({
          status: statusCode,
          headers,
          buffer: buf,
          text: () => buf.toString('utf8'),
          json: () => JSON.parse(buf.toString('utf8')),
        });
      },
    };

    handleRequest(req, res).catch(reject);
  });
}

test('HTTP Handler Integration: Static UI, Status, Upload Validation & DOCX Export', async () => {
  // 1. หน้าเว็บหลัก + CSS + JS โหลดได้ปกติ
  const homeRes = await invoke('GET', '/');
  assert.equal(homeRes.status, 200);
  assert.ok(homeRes.text().includes('Thai Doc &amp; Formatting Assistant'));

  const cssRes = await invoke('GET', '/css/styles.css');
  assert.equal(cssRes.status, 200);
  assert.ok(cssRes.text().includes('--brand: #2563eb'));

  // 2. GET /api/status
  const statusRes = await invoke('GET', '/api/status');
  assert.equal(statusRes.status, 200);
  const statusJson = statusRes.json();
  assert.equal(statusJson.online, true);
  assert.ok(Array.isArray(statusJson.models));

  // 3. POST /api/upload ปฏิเสธไฟล์ไม่รองรับ (0 Token)
  const badRes = await invoke('POST', '/api/upload', {
    filename: 'invalid.exe',
    base64: Buffer.from('abc').toString('base64'),
  });
  assert.equal(badRes.status, 400);
  assert.equal(badRes.json().ok, false);

  // 4. POST /api/export/docx -> ส่งกลับไฟล์ .docx ที่ถูกต้อง -> อัปโหลดกลับเข้า /api/upload ได้
  const exportRes = await invoke('POST', '/api/export/docx', {
    filename: 'รายงานทดสอบ.docx',
    text: '# 1. บทนำ\n\tทดสอบระบบจัดรูปแบบเอกสารภาษาไทย\n$$E = mc^2$$',
    fontName: 'TH SarabunPSK',
    marginPreset: 'thai-academic',
  });
  assert.equal(exportRes.status, 200);
  assert.ok(exportRes.buffer.length > 200);

  const upRes = await invoke('POST', '/api/upload', {
    filename: 'รายงานทดสอบ.docx',
    base64: exportRes.buffer.toString('base64'),
  });
  assert.equal(upRes.status, 200);
  const upJson = upRes.json();
  assert.equal(upJson.ok, true);
  assert.ok(upJson.text.includes('ทดสอบระบบจัดรูปแบบเอกสารภาษาไทย'));
  assert.equal(upJson.formulas.length, 1);
  assert.equal(upJson.formulas[0].latex, 'E = mc^{2}');

  // 5. ตรวจสอบ parseDocx ตรงกับ buffer
  const direct = parseDocx(buildDocx({ text: 'ทดสอบ' }));
  assert.equal(direct.text, 'ทดสอบ');
});
