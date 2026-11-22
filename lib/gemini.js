'use strict';

/**
 * gemini.js — ตัวกลางฝั่ง Backend เรียกใช้ Gemini Interactions API อย่างปลอดภัย
 * ใช้โมเดลปัจจุบัน: gemini-3.5-flash-lite (ค่าเริ่มต้น ประหยัดและเร็ว) หรือ gemini-4-hydrogen / gemini-4-argon
 */

const INTERACTIONS_ENDPOINT = 'https://generativelanguage.googleapis.com/v1/interactions';
const ALLOWED_MODELS = new Set([
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
  'gemini-4-argon',
  'gemini-3.1-flash-lite',
]);

function extractOutputText(interaction) {
  if (!interaction) return '';
  if (typeof interaction.output_text === 'string' && interaction.output_text) {
    return interaction.output_text;
  }
  const steps = Array.isArray(interaction.steps) ? interaction.steps : [];
  const texts = [];
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i];
    if (step && step.type === 'model_output' && Array.isArray(step.content)) {
      const chunk = step.content
        .filter((c) => c && c.type === 'text' && typeof c.text === 'string')
        .map((c) => c.text)
        .join('');
      if (chunk) texts.unshift(chunk);
      break;
    }
  }
  return texts.join('');
}

function parseJsonResponse(rawText) {
  const trimmed = String(rawText || '').trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  return JSON.parse(candidate);
}

/**
 * เรียก Gemini Interactions API สำหรับ OCR รูปภาพ, แปลงสูตรเป็น LaTeX และจัดรูปแบบหน้ากระดาษ A4
 */
async function processWithGemini({
  apiKey,
  model = 'gemini-3.5-flash-lite',
  text = '',
  images = [],
  options = {},
}) {
  if (!apiKey) {
    throw new Error('ยังไม่ได้ตั้งค่า GEMINI_API_KEY ในไฟล์ .env ของฝั่งเซิร์ฟเวอร์');
  }
  const chosenModel = ALLOWED_MODELS.has(model) ? model : 'gemini-3.5-flash-lite';
  const doOcr = options.ocr !== false && images.length > 0;
  const doFormula = options.formula !== false;
  const doFormatA4 = options.formatA4 !== false;

  const systemInstruction = [
    'คุณคือผู้ช่วยจัดรูปแบบเอกสารภาษาไทยระดับวิชาการ (Thai Doc & Formatting Assistant)',
    'ตอบกลับเป็น JSON เท่านั้น ห้ามใส่ข้อความอื่นนอก JSON โดยใช้โครงสร้าง:',
    '{',
    '  "formattedText": "ข้อความเอกสารที่จัดระเบียบหัวข้อ (# หัวข้อหลัก, ## หัวข้อย่อย) ย่อหน้า (ขึ้นต้นด้วย \\t) และแทรกสูตร $$LaTeX$$ หรือ $LaTeX$ เรียบร้อยแล้ว",',
    '  "ocrResults": [ { "imageId": "img1", "filename": "...", "extractedText": "ข้อความที่อ่านได้จากรูปภาพ", "containsFormula": true/false } ],',
    '  "formulas": [ { "latex": "LaTeX ที่ถูกต้องไม่มี $ ครอบ", "description": "คำอธิบายสั้นๆ ภาษาไทย", "source": "image-ocr หรือ text-formula" } ],',
    '  "layoutNotes": ["สรุปสิ่งที่จัดหน้ากระดาษให้สั้นๆ 2-3 ข้อ"]',
    '}',
    'กฎสำคัญ:',
    '1. ห้ามแต่งเนื้อหาใหม่หรือลบสาระสำคัญของเอกสารต้นฉบับ',
    '2. ทุกสูตรคณิตศาสตร์/วิทยาศาสตร์ที่อ่านจากรูปภาพหรือข้อความ ให้แปลงเป็น LaTeX ที่ถูกต้อง 100%',
    '3. ใช้ \\t ที่ต้นย่อหน้าเนื้อหา และไม่ใส่ Spacebar ซ้ำหรือเว้นวรรคท้ายบรรทัด',
  ].join('\n');

  const tasks = [];
  if (doFormatA4) tasks.push('- วิเคราะห์โครงสร้างเอกสารภาษาไทย จัดหัวข้อหลัก (# ) หัวข้อย่อย (## ) และย่อหน้ามาตรฐาน (\\t) ให้พร้อมพิมพ์บนกระดาษ A4');
  else tasks.push('- คงข้อความต้นฉบับไว้ใน formattedText โดยไม่ต้องปรับโครงสร้างย่อหน้าใหม่');
  if (doOcr) tasks.push(`- ทำ OCR อ่านข้อความภาษาไทย/อังกฤษและตารางจากรูปภาพที่แนบทั้ง ${images.length} รูปอย่างแม่นยำ`);
  if (doFormula) tasks.push('- ตรวจจับและแปลงสูตรคณิตศาสตร์/วิทยาศาสตร์จากข้อความและรูปภาพให้อยู่ในรูปแบบมาตรฐาน LaTeX');

  const input = [
    {
      type: 'text',
      text: `คำสั่งงาน:\n${tasks.join('\n')}\n\nข้อความเอกสารต้นฉบับ:\n"""\n${text}\n"""`,
    },
  ];

  if (doOcr || (doFormula && images.length > 0)) {
    for (const img of images.slice(0, 6)) {
      if (!img.base64 || !img.mimeType) continue;
      input.push({
        type: 'text',
        text: `[รูปภาพรหัส: ${img.id || 'img'} ชื่อไฟล์: ${img.filename || 'image.png'}]`,
      });
      input.push({
        type: 'image',
        data: img.base64,
        mime_type: img.mimeType,
      });
    }
  }

  const res = await fetch(INTERACTIONS_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      model: chosenModel,
      system_instruction: systemInstruction,
      input,
      store: false,
      response_format: {
        type: 'object',
        properties: {
          formattedText: { type: 'string' },
          ocrResults: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                imageId: { type: 'string' },
                filename: { type: 'string' },
                extractedText: { type: 'string' },
                containsFormula: { type: 'boolean' },
              },
              required: ['imageId', 'extractedText'],
            },
          },
          formulas: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                latex: { type: 'string' },
                description: { type: 'string' },
                source: { type: 'string' },
              },
              required: ['latex'],
            },
          },
          layoutNotes: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        required: ['formattedText', 'ocrResults', 'formulas', 'layoutNotes'],
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    let message = `Gemini API error (${res.status})`;
    try {
      const parsed = JSON.parse(errText);
      message = parsed.error?.message || message;
    } catch (_) {}
    const err = new Error(message);
    err.statusCode = res.status;
    throw err;
  }

  const data = await res.json();
  const rawOutput = extractOutputText(data);
  const parsed = parseJsonResponse(rawOutput);

  return {
    model: chosenModel,
    formattedText: typeof parsed.formattedText === 'string' ? parsed.formattedText : text,
    ocrResults: Array.isArray(parsed.ocrResults) ? parsed.ocrResults : [],
    formulas: Array.isArray(parsed.formulas) ? parsed.formulas : [],
    layoutNotes: Array.isArray(parsed.layoutNotes) ? parsed.layoutNotes : [],
    usage: data.usage || null,
  };
}

module.exports = { processWithGemini, ALLOWED_MODELS };
