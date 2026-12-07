'use strict';

/**
 * typhoon.js — ตัวกลางฝั่ง Backend เรียกใช้ OpenTyphoon API (SCB 10X) อย่างปลอดภัย
 * ใช้ OpenAI-compatible Chat Completions Endpoint: https://api.opentyphoon.ai/v1/chat/completions
 * รองรับทั้ง Typhoon OCR (typhoon-ocr / typhoon-ocr-v2) และโมเดลภาษาไทย (typhoon-v2.5-30b-a3b-instruct)
 */

const TYPHOON_ENDPOINT = 'https://api.opentyphoon.ai/v1/chat/completions';

const ALLOWED_TYPHOON_MODELS = new Set([
  'typhoon-ocr',
  'typhoon-ocr-v2',
  'typhoon-v2.5-30b-a3b-instruct',
]);

const OCR_MODELS = new Set(['typhoon-ocr', 'typhoon-ocr-v2']);

function parseJsonSafely(rawText) {
  const trimmed = String(rawText || '').trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch (_) {
    // หาบล็อก JSON ก้อนแรกหากมีข้อความนำ/ตาม
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch (_) {}
    }
    return null;
  }
}

function extractLatexFromText(text) {
  const found = [];
  const seen = new Set();
  const re = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g;
  let m;
  while ((m = re.exec(String(text || '')))) {
    const latex = (m[1] !== undefined ? m[1] : m[2]).trim();
    if (latex && !seen.has(latex)) {
      seen.add(latex);
      found.push({ latex, description: 'สูตรจาก Typhoon OCR', source: 'typhoon-ocr' });
    }
  }
  return found;
}

async function callTyphoonChat({ apiKey, model, messages, maxTokens = 4096, temperature = 0.1 }) {
  const res = await fetch(TYPHOON_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages,
      max_tokens: maxTokens,
      temperature,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    let message = `Typhoon API error (${res.status})`;
    try {
      const parsed = JSON.parse(errText);
      message = parsed.error?.message || parsed.detail || message;
    } catch (_) {}
    const err = new Error(message);
    err.statusCode = res.status;
    throw err;
  }

  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content || '';
  const usage = data?.usage || {};
  return {
    content: typeof content === 'string' ? content : '',
    usage: {
      total_input_tokens: usage.prompt_tokens || 0,
      total_output_tokens: usage.completion_tokens || 0,
      total_tokens: usage.total_tokens || (usage.prompt_tokens || 0) + (usage.completion_tokens || 0),
    },
  };
}

/**
 * ประมวลผลเอกสารและ/หรือรูปภาพด้วย Typhoon API (รองรับทั้ง Typhoon OCR และ Typhoon 2.5 Instruct)
 */
async function processWithTyphoon({
  apiKey,
  model = 'typhoon-ocr',
  text = '',
  images = [],
  options = {},
}) {
  if (!apiKey) {
    throw new Error('ยังไม่ได้ตั้งค่า TYPHOON_API_KEY ในไฟล์ .env (หรือระบุคีย์ทดสอบในหน้าตั้งค่า API)');
  }

  const chosenModel = ALLOWED_TYPHOON_MODELS.has(model) ? model : 'typhoon-ocr';
  const doOcr = options.ocr !== false && images.length > 0;
  const doFormula = options.formula !== false;
  const doFormatA4 = options.formatA4 !== false;
  const preserveOriginalStructure = options.preserveOriginalStructure !== false;

  const ocrResults = [];
  const formulas = [];
  const layoutNotes = [];
  const totalUsage = { total_input_tokens: 0, total_output_tokens: 0, total_tokens: 0 };

  const addUsage = (u) => {
    if (!u) return;
    totalUsage.total_input_tokens += u.total_input_tokens || 0;
    totalUsage.total_output_tokens += u.total_output_tokens || 0;
    totalUsage.total_tokens += u.total_tokens || 0;
  };

  // ขั้นที่ 1: หากมีรูปภาพ ให้ใช้ Typhoon OCR อ่านข้อความภาษาไทย-อังกฤษ ตาราง และสูตรคณิตศาสตร์
  if (doOcr || (doFormula && images.length > 0)) {
    const ocrModel = OCR_MODELS.has(chosenModel) ? chosenModel : 'typhoon-ocr';
    for (const img of images.slice(0, 6)) {
      if (!img.base64 || !img.mimeType) continue;
      const ocrPrompt = doFormula
        ? 'กรุณาอ่านข้อความภาษาไทยและอังกฤษทั้งหมดจากรูปภาพนี้ให้แม่นยำ รักษาโครงสร้างและตาราง หากพบสูตรคณิตศาสตร์หรือวิทยาศาสตร์ให้เขียนเป็น LaTeX ครอบด้วย $$...$$ หรือ $...$ ตอบเฉพาะเนื้อหาที่อ่านได้'
        : 'กรุณาอ่านข้อความภาษาไทยและอังกฤษทั้งหมดจากรูปภาพนี้ให้แม่นยำ รักษาโครงสร้างและตาราง ตอบเฉพาะเนื้อหาที่อ่านได้';

      const res = await callTyphoonChat({
        apiKey,
        model: ocrModel,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: ocrPrompt },
              {
                type: 'image_url',
                image_url: { url: `data:${img.mimeType};base64,${img.base64}` },
              },
            ],
          },
        ],
        maxTokens: 4096,
        temperature: 0.1,
      });

      addUsage(res.usage);
      const extracted = res.content.trim();
      const detectedFormulas = extractLatexFromText(extracted);
      for (const f of detectedFormulas) formulas.push(f);
      ocrResults.push({
        imageId: img.id || 'img',
        filename: img.filename || 'image.png',
        extractedText: extracted,
        containsFormula: detectedFormulas.length > 0,
      });
    }
    if (ocrResults.length > 0) {
      layoutNotes.push(`อ่านข้อความจากรูปภาพด้วย ${OCR_MODELS.has(chosenModel) ? chosenModel : 'typhoon-ocr'} สำเร็จ ${ocrResults.length} รูป`);
    }
  }

  // ขั้นที่ 2: จัดโครงสร้าง/วิเคราะห์ข้อความเอกสารภาษาไทยด้วย Typhoon Instruct
  let formattedText = text;
  const shouldRunTextPass =
    Boolean(text.trim()) &&
    (doFormatA4 || (!OCR_MODELS.has(chosenModel)) || (doFormula && images.length === 0));

  if (shouldRunTextPass) {
    const textModel = OCR_MODELS.has(chosenModel) ? 'typhoon-v2.5-30b-a3b-instruct' : chosenModel;
    const systemPrompt = [
      'คุณคือผู้ช่วยจัดรูปแบบเอกสารภาษาไทยระดับวิชาการ (Thai Doc & Formatting Assistant)',
      'ตอบกลับเป็น JSON เท่านั้น ห้ามมีข้อความอื่นนอก JSON โดยใช้โครงสร้าง:',
      '{',
      '  "formattedText": "ข้อความเอกสารที่จัดระเบียบแล้ว",',
      '  "formulas": [ { "latex": "LaTeX ไม่มี $ ครอบ", "description": "คำอธิบายสั้นๆ ภาษาไทย", "source": "typhoon-text" } ],',
      '  "layoutNotes": ["สรุปสิ่งที่ตรวจสอบ/จัดหน้า 2-3 ข้อ"]',
      '}',
      'กฎสำคัญ:',
      '1. ห้ามแต่งเนื้อหาใหม่หรือลบสาระสำคัญของเอกสารต้นฉบับ',
      '2. คงแท็ก [[IMG:...]] และ [[TBL:...]] ไว้ในตำแหน่งเดิมเสมอ',
      '3. หากต้นฉบับจัดโครงสร้าง/หัวข้อ/แบบฟอร์มมาดีอยู่แล้ว ห้ามรื้อโครงสร้างเดิม ให้คงโครงสร้างต้นฉบับไว้เพื่อป้องกันไฟล์เพี้ยน',
    ].join('\n');

    const userPrompt = [
      preserveOriginalStructure
        ? 'โหมดคงโครงสร้างต้นฉบับ: ตรวจสอบและคงโครงสร้างหัวข้อ/เลขข้อ/ย่อหน้าเดิมไว้ทั้งหมด แก้เฉพาะจุดที่ผิดจริงหรือแปลงสูตรคณิตศาสตร์เป็น LaTeX'
        : 'จัดโครงสร้างหัวข้อ (# หัวข้อหลัก, ## หัวข้อย่อย) และย่อหน้ามาตรฐาน (\\t) ให้พร้อมพิมพ์บนกระดาษ A4',
      '',
      'ข้อความเอกสารต้นฉบับ:',
      '"""',
      text,
      '"""',
    ].join('\n');

    const res = await callTyphoonChat({
      apiKey,
      model: textModel,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      maxTokens: 4096,
      temperature: 0.1,
    });

    addUsage(res.usage);
    const parsed = parseJsonSafely(res.content);
    if (parsed) {
      if (typeof parsed.formattedText === 'string' && parsed.formattedText.trim()) {
        formattedText = parsed.formattedText;
      }
      if (Array.isArray(parsed.formulas)) {
        const seen = new Set(formulas.map((f) => f.latex));
        for (const f of parsed.formulas) {
          if (f && f.latex && !seen.has(f.latex)) {
            formulas.push({
              latex: String(f.latex),
              description: f.description || '',
              source: f.source || 'typhoon-text',
            });
            seen.add(f.latex);
          }
        }
      }
      if (Array.isArray(parsed.layoutNotes)) {
        for (const n of parsed.layoutNotes) layoutNotes.push(String(n));
      }
    } else if (res.content.trim()) {
      formattedText = res.content.trim();
      layoutNotes.push(`จัดรูปแบบข้อความด้วย ${textModel} เรียบร้อยแล้ว`);
    }
  }

  return {
    provider: 'typhoon',
    model: chosenModel,
    formattedText,
    ocrResults,
    formulas,
    layoutNotes: layoutNotes.length ? layoutNotes : [`ประมวลผลด้วย Typhoon (${chosenModel}) สำเร็จ`],
    usage: totalUsage,
  };
}

module.exports = { processWithTyphoon, ALLOWED_TYPHOON_MODELS };
