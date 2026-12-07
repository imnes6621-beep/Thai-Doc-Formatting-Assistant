'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const { handleRequest } = require('../server');
const { buildDocx, parseDocx } = require('../lib/docx');
const { processWithGemini } = require('../lib/gemini');
const { processWithTyphoon } = require('../lib/typhoon');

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

test('Gemini Interactions v1 payload ใช้ user_input step และ response_format แบบ v1 ถูกต้อง', async () => {
  const originalFetch = global.fetch;
  let capturedBody = null;
  global.fetch = async (_url, opts) => {
    capturedBody = JSON.parse(opts.body);
    return {
      ok: true,
      async json() {
        return {
          steps: [
            {
              type: 'model_output',
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    formattedText: '# 1. บทคัดย่อ\n\tทดสอบสำเร็จ',
                    ocrResults: [],
                    formulas: [{ latex: 'E=mc^2', description: 'พลังงาน', source: 'text-formula' }],
                    layoutNotes: ['จัดหัวข้อและย่อหน้าเรียบร้อย'],
                  }),
                },
              ],
            },
          ],
          usage: { total_input_tokens: 120, total_output_tokens: 45, total_tokens: 165 },
        };
      },
    };
  };

  try {
    const res = await processWithGemini({
      apiKey: 'test-key',
      model: 'gemini-3.5-flash-lite',
      text: '1. บทคัดย่อ ทดสอบ',
      images: [{ id: 'img1', filename: 'eq.png', mimeType: 'image/png', base64: 'AAAA' }],
    });
    assert.equal(capturedBody.input[0].type, 'user_input');
    assert.equal(capturedBody.input[0].content[0].type, 'text');
    assert.equal(capturedBody.input[0].content[2].type, 'image');
    assert.equal(capturedBody.response_format.type, 'text');
    assert.equal(capturedBody.response_format.mime_type, 'application/json');
    assert.equal(capturedBody.response_format.schema.type, 'object');
    assert.equal(res.formattedText, '# 1. บทคัดย่อ\n\tทดสอบสำเร็จ');
    assert.equal(res.usage.total_tokens, 165);
  } finally {
    global.fetch = originalFetch;
  }
});

test('Typhoon API (typhoon-ocr + typhoon-v2.5-30b-a3b-instruct) ส่ง OpenAI-compatible payload และอ่านผลลัพธ์ถูกต้อง', async () => {
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async (url, opts) => {
    const body = JSON.parse(opts.body);
    calls.push({ url, auth: opts.headers.Authorization, body });
    const isVision = Array.isArray(body.messages[0].content);
    return {
      ok: true,
      async json() {
        return {
          choices: [
            {
              message: {
                content: isVision
                  ? 'ตารางผลทดสอบ $$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$'
                  : JSON.stringify({
                      formattedText: '# 1. บทคัดย่อ\n\tจัดรูปแบบด้วย Typhoon สำเร็จ',
                      formulas: [],
                      layoutNotes: ['คงโครงสร้างต้นฉบับด้วย Typhoon'],
                    }),
              },
            },
          ],
          usage: { prompt_tokens: 100, completion_tokens: 40, total_tokens: 140 },
        };
      },
    };
  };

  try {
    const res = await processWithTyphoon({
      apiKey: 'sk-typhoon-test',
      model: 'typhoon-ocr',
      text: '1. บทคัดย่อ ทดสอบ',
      images: [{ id: 'img1', filename: 'eq.png', mimeType: 'image/png', base64: 'AAAA' }],
    });
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, 'https://api.opentyphoon.ai/v1/chat/completions');
    assert.equal(calls[0].auth, 'Bearer sk-typhoon-test');
    assert.equal(calls[0].body.model, 'typhoon-ocr');
    assert.equal(calls[1].body.model, 'typhoon-v2.5-30b-a3b-instruct');
    assert.equal(res.provider, 'typhoon');
    assert.equal(res.ocrResults.length, 1);
    assert.equal(res.formulas.length, 1);
    assert.ok(res.formulas[0].latex.includes('\\frac'));
    assert.equal(res.usage.total_tokens, 280);
  } finally {
    global.fetch = originalFetch;
  }
});
