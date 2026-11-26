/*
 * cleaner.js — ตัวจัดระเบียบช่องว่างและข้อความภาษาไทยฝั่ง Client-Side (ไม่ใช้ Token)
 *
 * ความสามารถตามขอบเขตโครงงาน:
 *   3.1 ลบ Spacebar ส่วนเกินระหว่างคำ (เว้นวรรคซ้ำตั้งแต่ 2 ครั้งขึ้นไป)
 *   3.2 แปลงชุด Spacebar ที่กดซ้ำบริเวณต้นบรรทัดให้เป็นย่อหน้ามาตรฐาน (Tab)
 *   3.3 ลบเว้นวรรคส่วนเกินท้ายบรรทัด (Trailing Spaces)
 *   เสริม: แก้สระลอย / วรรณยุกต์ซ้อน / เเ → แ / ํา → ำ
 *
 * สูตร $...$ / $$...$$ และตำแหน่งรูปภาพ [[IMG:id]] จะไม่ถูกแก้ไข
 * ใช้ได้ทั้งในเบราว์เซอร์ (window.ThaiCleaner) และ Node.js (require)
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ThaiCleaner = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // สระบน/ล่าง และวรรณยุกต์ (อักขระที่ต้องเกาะกับพยัญชนะ)
  const MARK = '\u0E31\u0E34-\u0E3A\u0E47-\u0E4E';

  const TOKEN = new RegExp(
    // 1) ส่วนที่ห้ามแก้: สูตร LaTeX, ตำแหน่งรูปภาพ/ตาราง และช่องวงเล็บติ๊กถูก เช่น (     )
    '(\\$\\$[^\\n]*?\\$\\$|\\$[^$\\n]+?\\$|\\[\\[(?:IMG|TBL):[^\\]\\n]+\\]\\]|\\([ \\u00A0]{2,}\\))' +
    // 2) ช่องว่างหน้าสระ/วรรณยุกต์ (สระลอย)
    '|([ \\u00A0]+)(?=[' + MARK + '])' +
    // 3) Spacebar ซ้ำตั้งแต่ 2 ครั้งขึ้นไป
    '|([ \\u00A0]{2,})' +
    // 4) คำพิมพ์ผิดที่พบบ่อย: เเ, ํา, สระ/วรรณยุกต์ซ้ำ, วรรณยุกต์อยู่หน้าสระบน
    '|(\\u0E40\\u0E40|\\u0E4D\\u0E32|([' + MARK + '])\\5+|[\\u0E48-\\u0E4B][\\u0E31\\u0E34-\\u0E37])',
    'g'
  );

  const DEFAULTS = Object.freeze({ double: true, leading: true, trailing: true, thai: true });
  const LEAD_RE = /^[ \t\u00A0\u3000]*/;
  const TRAIL_RE = /[ \t\u00A0\u3000]*$/;

  function fixThai(s) {
    if (s === '\u0E40\u0E40') return '\u0E41'; // เเ → แ
    if (s === '\u0E4D\u0E32') return '\u0E33'; // ํา → ำ
    if (/^[\u0E48-\u0E4B][\u0E31\u0E34-\u0E37]$/.test(s)) return s[1] + s[0]; // ก่ี → กี่
    return s[0]; // สระ/วรรณยุกต์ซ้ำ → เหลือตัวเดียว
  }

  const norm = (s) => s.replace(/[\u00A0\u3000]/g, ' ');

  /**
   * วิเคราะห์และจัดระเบียบข้อความ
   * @param {string} input ข้อความต้นฉบับ
   * @param {{double?:boolean, leading?:boolean, trailing?:boolean, thai?:boolean}} [options]
   * @returns {{text:string, stats:{double:number, leading:number, trailing:number, thai:number, total:number},
   *            issues:Array<{start:number,end:number,type:string}>}}
   *          issues = ตำแหน่งจุดผิดพลาดในข้อความต้นฉบับ (หลังแปลง CRLF เป็น LF) ใช้สำหรับไฮไลต์
   */
  function analyze(input, options) {
    const opts = Object.assign({}, DEFAULTS, options);
    const text = String(input == null ? '' : input).replace(/\r\n?/g, '\n');
    const stats = { double: 0, leading: 0, trailing: 0, thai: 0, total: 0 };
    const issues = [];
    const add = (start, end, type) => {
      stats[type]++;
      issues.push({ start, end, type });
    };

    const out = [];
    let base = 0;
    for (const line of text.split('\n')) {
      out.push(cleanLine(line, base));
      base += line.length + 1;
    }

    function cleanLine(line, base) {
      const lead = LEAD_RE.exec(line)[0];

      // บรรทัดที่มีแต่ช่องว่าง → ถือเป็นเว้นวรรคท้ายบรรทัด
      if (lead.length === line.length) {
        if (line.length && opts.trailing) {
          add(base, base + line.length, 'trailing');
          return '';
        }
        return line;
      }

      const trail = TRAIL_RE.exec(line)[0];
      const L = lead.length;
      const T = line.length - trail.length;

      // 3.2 ต้นบรรทัด: Spacebar ซ้ำ → Tab ตามระดับระยะจริง (รักษาย่อหน้าหลายระดับและแนวเส้นลงชื่อฝั่งขวา)
      let head = lead;
      if (L && opts.leading && /[ \u00A0\u3000]/.test(lead)) {
        const width = lead.replace(/\t/g, '    ').length;
        if (width < 2) {
          head = '';
        } else if (width <= 10) {
          head = '\t';
        } else {
          const tabCount = Math.min(8, Math.max(2, Math.round(width / 8)));
          head = '\t'.repeat(tabCount);
        }
        add(base, base + L, 'leading');
      }

      // 3.3 ท้ายบรรทัด
      let tail = trail;
      if (trail.length && opts.trailing) {
        tail = '';
        add(base + T, base + line.length, 'trailing');
      }

      // 3.1 กลางบรรทัด + 3.2 จัดระยะคอลัมน์ด้วย Spacebar ยาว (≥ 6 เคาะ → Tab) + แก้คำไทย
      const mid = line.slice(L, T);
      const offset = base + L;
      let res = '';
      let last = 0;
      let m;
      TOKEN.lastIndex = 0;
      while ((m = TOKEN.exec(mid))) {
        res += norm(mid.slice(last, m.index));
        const s = offset + m.index;
        const e = s + m[0].length;
        if (m[1] !== undefined) {
          res += m[1];
        } else if (m[2] !== undefined) {
          if (opts.thai) add(s, e, 'thai');
          else if (m[2].length >= 2 && opts.double) { res += ' '; add(s, e, 'double'); }
          else res += norm(m[2]);
        } else if (m[3] !== undefined) {
          if (m[3].length >= 6 && opts.leading) {
            const tabCount = Math.min(6, Math.max(1, Math.round(m[3].length / 8)));
            res += '\t'.repeat(tabCount);
            add(s, e, 'leading');
          } else if (opts.double) {
            res += ' ';
            add(s, e, 'double');
          } else {
            res += norm(m[3]);
          }
        } else {
          if (opts.thai) { res += fixThai(m[0]); add(s, e, 'thai'); }
          else res += m[0];
        }
        last = m.index + m[0].length;
      }
      res += norm(mid.slice(last));
      return head + res + tail;
    }

    issues.sort((a, b) => a.start - b.start);
    stats.total = stats.double + stats.leading + stats.trailing + stats.thai;
    return { text: out.join('\n'), stats, issues };
  }

  return { analyze, DEFAULTS };
});
