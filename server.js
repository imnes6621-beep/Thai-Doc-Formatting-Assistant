'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { validateUpload, parseDocx, buildDocx, cleanDocxInPlace, MAX_FILE_BYTES } = require('./lib/docx');
const { processWithGemini, ALLOWED_MODELS } = require('./lib/gemini');
const { processWithTyphoon, ALLOWED_TYPHOON_MODELS } = require('./lib/typhoon');

const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

// โหลดค่าจากไฟล์ .env อย่างปลอดภัยโดยไม่พึ่งไลบรารีภายนอก
function loadEnvFile() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key && !(key in process.env)) {
      process.env[key] = val;
    }
  }
}
loadEnvFile();

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const MAX_JSON_BODY = 16 * 1024 * 1024; // 16 MB สำหรับ base64 ของไฟล์ขนาดไม่เกิน 10 MB

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_JSON_BODY) {
        req.destroy();
        const err = new Error('ขนาดข้อมูลที่ส่งมามีขนาดใหญ่เกินกำหนด');
        err.statusCode = 413;
        reject(err);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (_) {
        const err = new Error('รูปแบบข้อมูล JSON ไม่ถูกต้อง');
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(req, res, urlPath) {
  const safePath = urlPath === '/' ? '/index.html' : urlPath;
  const normalized = path.normalize(safePath).replace(/^(\.\.[/\\])+/, '');
  const filePath = path.join(PUBLIC_DIR, normalized);

  if (!filePath.startsWith(PUBLIC_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const data = fs.readFileSync(filePath);
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': data.length,
    'Cache-Control': 'no-cache, no-store, must-revalidate',
  });
  res.end(data);
}

async function handleApi(req, res, urlPath) {
  // 1. สถานะเซิร์ฟเวอร์และ AI API (Gemini + Typhoon — ไม่เปิดเผย API Key)
  if (req.method === 'GET' && urlPath === '/api/status') {
    const hasGeminiKey = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim());
    const hasTyphoonKey = Boolean(process.env.TYPHOON_API_KEY && process.env.TYPHOON_API_KEY.trim());
    return sendJson(res, 200, {
      online: true,
      geminiConfigured: hasGeminiKey,
      typhoonConfigured: hasTyphoonKey,
      defaultModel: 'gemini-3.5-flash-lite',
      models: [...ALLOWED_MODELS],
      typhoonModels: [...ALLOWED_TYPHOON_MODELS],
      maxFileBytes: MAX_FILE_BYTES,
    });
  }

  // 2. อัปโหลดและตรวจสอบความถูกต้องของไฟล์ (.txt, .docx, รูปภาพ) — 0 Token
  if (req.method === 'POST' && urlPath === '/api/upload') {
    const body = await readJsonBody(req);
    const filename = String(body.filename || '');
    const base64 = String(body.base64 || '');
    if (!filename || !base64) {
      return sendJson(res, 400, { ok: false, error: 'กรุณาเลือกไฟล์ก่อนอัปโหลด' });
    }
    const buffer = Buffer.from(base64, 'base64');
    const check = validateUpload(filename, buffer);
    if (!check.valid) {
      return sendJson(res, 400, { ok: false, error: check.error });
    }

    if (check.ext === '.txt') {
      const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
      return sendJson(res, 200, {
        ok: true,
        filename,
        ext: '.txt',
        sizeBytes: buffer.length,
        text,
        formulas: [],
        images: [],
      });
    }

    if (check.ext === '.docx') {
      const parsed = parseDocx(buffer);
      return sendJson(res, 200, {
        ok: true,
        filename,
        ext: '.docx',
        sizeBytes: buffer.length,
        text: parsed.text,
        formulas: parsed.formulas,
        images: parsed.images,
        tables: parsed.tables || [],
        profile: parsed.profile || null,
      });
    }

    // รูปภาพเดี่ยวสำหรับส่ง OCR / อ่านสูตร
    const mimeMap = {
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.webp': 'image/webp',
    };
    const mimeType = mimeMap[check.ext] || 'image/png';
    const imgRecord = {
      id: 'img1',
      filename,
      mimeType,
      sizeBytes: buffer.length,
      base64: buffer.toString('base64'),
      dataUrl: `data:${mimeType};base64,${buffer.toString('base64')}`,
      source: 'uploaded-image',
    };
    return sendJson(res, 200, {
      ok: true,
      filename,
      ext: check.ext,
      sizeBytes: buffer.length,
      text: `[[IMG:img1]]`,
      formulas: [],
      images: [imgRecord],
    });
  }

  // 3. ส่งออกไฟล์ .docx ขนาดมาตรฐาน A4 (รองรับโหมดคงฟอนต์และรูปแบบต้นฉบับ 100% แบบ In-Place)
  if (req.method === 'POST' && urlPath === '/api/export/docx') {
    const body = await readJsonBody(req);
    const text = String(body.text || '');
    const rawName = String(body.filename || 'formatted-document').replace(/\.[^.]+$/, '');
    const safeDownloadName = rawName.replace(/[^A-Za-z0-9ก-๙ _-]/g, '_') || 'formatted-document';

    let docxBuf;
    if (body.preserveOriginal && typeof body.originalBase64 === 'string' && body.originalBase64.length > 0) {
      const originalBuf = Buffer.from(body.originalBase64, 'base64');
      docxBuf = cleanDocxInPlace(originalBuf, body.cleanerOptions || {});
    } else {
      docxBuf = buildDocx({
        text,
        images: Array.isArray(body.images) ? body.images : [],
        tables: Array.isArray(body.tables) ? body.tables : [],
        fontName: body.fontName || 'TH SarabunPSK',
        marginPreset: body.marginPreset || 'standard',
      });
    }

    res.writeHead(200, {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'Content-Disposition': `attachment; filename="document.docx"; filename*=UTF-8''${encodeURIComponent(safeDownloadName + '.docx')}`,
      'Content-Length': docxBuf.length,
    });
    res.end(docxBuf);
    return;
  }

  // 4. ประมวลผลด้วย AI API (รองรับทั้ง Google Gemini และ OpenTyphoon / Typhoon OCR)
  if (req.method === 'POST' && (urlPath === '/api/gemini/process' || urlPath === '/api/ai/process')) {
    const body = await readJsonBody(req);
    const model = String(body.model || 'gemini-3.5-flash-lite');
    const provider =
      body.provider === 'typhoon' || ALLOWED_TYPHOON_MODELS.has(model) ? 'typhoon' : 'gemini';
    const text = String(body.text || '');
    const images = Array.isArray(body.images) ? body.images : [];

    if (!text.trim() && images.length === 0) {
      return sendJson(res, 400, { ok: false, error: 'ไม่มีข้อความหรือรูปภาพสำหรับส่งให้ AI ประมวลผล' });
    }

    if (provider === 'typhoon') {
      const headerKey =
        typeof req.headers['x-typhoon-api-key'] === 'string' ? req.headers['x-typhoon-api-key'].trim() : '';
      const apiKey = headerKey || (process.env.TYPHOON_API_KEY || '').trim();
      if (!apiKey) {
        return sendJson(res, 400, {
          ok: false,
          provider: 'typhoon',
          code: 'MISSING_API_KEY',
          error: 'ยังไม่ได้ตั้งค่า TYPHOON_API_KEY ในไฟล์ .env (หรือระบุคีย์ Typhoon ในหน้าตั้งค่า API)',
        });
      }
      const result = await processWithTyphoon({
        apiKey,
        model,
        text,
        images,
        options: body.options || {},
      });
      return sendJson(res, 200, { ok: true, ...result });
    }

    const headerKey =
      typeof req.headers['x-gemini-api-key'] === 'string' ? req.headers['x-gemini-api-key'].trim() : '';
    const apiKey = headerKey || (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      return sendJson(res, 400, {
        ok: false,
        provider: 'gemini',
        code: 'MISSING_API_KEY',
        error: 'ยังไม่ได้ตั้งค่า GEMINI_API_KEY ในไฟล์ .env (หรือระบุคีย์ทดสอบในหน้าตั้งค่า API)',
      });
    }

    const result = await processWithGemini({
      apiKey,
      model,
      text,
      images,
      options: body.options || {},
    });
    return sendJson(res, 200, { ok: true, provider: 'gemini', ...result });
  }

  return sendJson(res, 404, { ok: false, error: 'ไม่พบ API Endpoint ที่ร้องขอ' });
}

async function handleRequest(req, res) {
  try {
    const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (parsedUrl.pathname.startsWith('/api/')) {
      await handleApi(req, res, parsedUrl.pathname);
    } else {
      serveStatic(req, res, parsedUrl.pathname);
    }
  } catch (err) {
    const status = err.statusCode || 500;
    sendJson(res, status, { ok: false, error: err.message || 'เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์' });
  }
}

function createServer() {
  return http.createServer(handleRequest);
}

if (require.main === module) {
  const server = createServer();
  server.listen(PORT, HOST, () => {
    console.log(`Thai Doc & Formatting Assistant running at http://${HOST}:${PORT}`);
  });
}

module.exports = { createServer, handleRequest };
