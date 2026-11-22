/*
 * math-render.js — แสดงผลสูตรคณิตศาสตร์/วิทยาศาสตร์ (LaTeX) บนหน้าเว็บ
 * ใช้ KaTeX เมื่อโหลดจาก CDN สำเร็จ และมีตัวเรนเดอร์ HTML สำรองกรณีออฟไลน์
 */
(function (root) {
  'use strict';

  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
  const esc = (s) => String(s || '').replace(/[&<>"]/g, (m) => ESC[m]);

  const SYMBOLS = {
    '\\pm': '±',
    '\\mp': '∓',
    '\\times': '×',
    '\\div': '÷',
    '\\cdot': '·',
    '\\le': '≤',
    '\\leq': '≤',
    '\\ge': '≥',
    '\\geq': '≥',
    '\\ne': '≠',
    '\\neq': '≠',
    '\\approx': '≈',
    '\\equiv': '≡',
    '\\infty': '∞',
    '\\to': '→',
    '\\rightarrow': '→',
    '\\Rightarrow': '⇒',
    '\\sum': '∑',
    '\\prod': '∏',
    '\\int': '∫',
    '\\partial': '∂',
    '\\alpha': 'α',
    '\\beta': 'β',
    '\\gamma': 'γ',
    '\\delta': 'δ',
    '\\theta': 'θ',
    '\\lambda': 'λ',
    '\\mu': 'μ',
    '\\pi': 'π',
    '\\sigma': 'σ',
    '\\omega': 'ω',
    '\\Delta': 'Δ',
    '\\Sigma': 'Σ',
    '\\Omega': 'Ω',
    '\\,': ' ',
  };

  function readGroup(str, idx) {
    let i = idx;
    while (i < str.length && str[i] === ' ') i++;
    if (str[i] !== '{') {
      return { val: str[i] || '', next: Math.min(str.length, i + 1) };
    }
    let depth = 0;
    for (let j = i; j < str.length; j++) {
      if (str[j] === '{') depth++;
      else if (str[j] === '}') {
        depth--;
        if (depth === 0) return { val: str.slice(i + 1, j), next: j + 1 };
      }
    }
    return { val: str.slice(i + 1), next: str.length };
  }

  function fallbackRender(src) {
    let out = '';
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (ch === '\\') {
        const m = /^\\([A-Za-z]+|,|\{|\})/.exec(src.slice(i));
        if (!m) {
          out += esc(ch);
          i++;
          continue;
        }
        const cmd = m[0];
        i += cmd.length;
        if (cmd === '\\frac') {
          const num = readGroup(src, i);
          const den = readGroup(src, num.next);
          i = den.next;
          out += `<span class="fb-frac"><span class="fb-num">${fallbackRender(num.val)}</span><span class="fb-den">${fallbackRender(den.val)}</span></span>`;
        } else if (cmd === '\\sqrt') {
          const body = readGroup(src, i);
          i = body.next;
          out += `<span class="fb-sqrt">√<span class="fb-radicand">${fallbackRender(body.val)}</span></span>`;
        } else if (cmd === '\\bar' || cmd === '\\overline') {
          const body = readGroup(src, i);
          i = body.next;
          out += `<span style="text-decoration:overline">${fallbackRender(body.val)}</span>`;
        } else if (cmd === '\\left' || cmd === '\\right') {
          // ignore sizing command
        } else if (SYMBOLS[cmd]) {
          out += SYMBOLS[cmd];
        } else if (cmd === '\\{' || cmd === '\\}') {
          out += cmd[1];
        } else {
          out += esc(cmd.slice(1));
        }
      } else if (ch === '^') {
        const arg = readGroup(src, i + 1);
        i = arg.next;
        out += `<sup>${fallbackRender(arg.val)}</sup>`;
      } else if (ch === '_') {
        const arg = readGroup(src, i + 1);
        i = arg.next;
        out += `<sub>${fallbackRender(arg.val)}</sub>`;
      } else if (ch === '{' || ch === '}') {
        i++;
      } else {
        out += esc(ch);
        i++;
      }
    }
    return out;
  }

  function renderLatexToHtml(latex, displayMode) {
    const clean = String(latex || '').trim();
    if (!clean) return '';
    if (root.katex && typeof root.katex.renderToString === 'function') {
      try {
        return root.katex.renderToString(clean, {
          displayMode: Boolean(displayMode),
          throwOnError: false,
          strict: 'ignore',
        });
      } catch (_) {}
    }
    return fallbackRender(clean);
  }

  root.MathRenderer = { renderLatexToHtml };
})(window);
