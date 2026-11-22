'use strict';

/**
 * omml.js — แปลงสูตรคณิตศาสตร์ Word Equation (OMML <m:oMath>) <-> LaTeX
 * รองรับตามขอบเขตข้อ 3.7
 */

const XML_UNESCAPE = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" };
const unescapeXml = (s) => String(s || '').replace(/&(amp|lt|gt|quot|apos);/g, (m) => XML_UNESCAPE[m]);
const escapeXml = (s) =>
  String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const UNICODE_TO_LATEX = {
  '±': '\\pm ',
  '∓': '\\mp ',
  '×': '\\times ',
  '÷': '\\div ',
  '·': '\\cdot ',
  '≤': '\\le ',
  '≥': '\\ge ',
  '≠': '\\ne ',
  '≈': '\\approx ',
  '≡': '\\equiv ',
  '∞': '\\infty ',
  '−': '-',
  '→': '\\to ',
  '←': '\\leftarrow ',
  '⇒': '\\Rightarrow ',
  '⇔': '\\Leftrightarrow ',
  '∈': '\\in ',
  '∉': '\\notin ',
  '⊂': '\\subset ',
  '∪': '\\cup ',
  '∩': '\\cap ',
  '∀': '\\forall ',
  '∃': '\\exists ',
  '∂': '\\partial ',
  '∇': '\\nabla ',
  '∑': '\\sum',
  '∏': '\\prod',
  '∫': '\\int',
  'α': '\\alpha ',
  'β': '\\beta ',
  'γ': '\\gamma ',
  'δ': '\\delta ',
  'ε': '\\epsilon ',
  'θ': '\\theta ',
  'λ': '\\lambda ',
  'μ': '\\mu ',
  'π': '\\pi ',
  'ρ': '\\rho ',
  'σ': '\\sigma ',
  'τ': '\\tau ',
  'φ': '\\phi ',
  'ω': '\\omega ',
  'Δ': '\\Delta ',
  'Σ': '\\Sigma ',
  'Ω': '\\Omega ',
  'Θ': '\\Theta ',
  'Π': '\\Pi ',
};

/**
 * ตัวแยกโครงสร้าง XML แบบเบาสำหรับ OMML
 */
function parseXmlTree(xml) {
  const root = { tag: '#root', attrs: {}, children: [] };
  const stack = [root];
  const tokenRe = /<(\/?)([A-Za-z0-9:_-]+)([^>]*?)(\/?)>|([^<]+)/g;
  let m;
  while ((m = tokenRe.exec(xml))) {
    const parent = stack[stack.length - 1];
    if (m[5] !== undefined) {
      parent.children.push({ tag: '#text', text: unescapeXml(m[5]) });
      continue;
    }
    const isClose = m[1] === '/';
    const tag = m[2];
    const attrStr = m[3] || '';
    const isSelfClose = m[4] === '/';

    if (isClose) {
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].tag === tag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    const attrs = {};
    const attrRe = /([A-Za-z0-9:_-]+)\s*=\s*"([^"]*)"/g;
    let am;
    while ((am = attrRe.exec(attrStr))) {
      attrs[am[1]] = unescapeXml(am[2]);
    }
    const node = { tag, attrs, children: [] };
    parent.children.push(node);
    if (!isSelfClose) stack.push(node);
  }
  return root;
}

const localName = (tag) => (tag.includes(':') ? tag.split(':')[1] : tag);
const childByName = (node, name) => node.children.find((c) => localName(c.tag) === name);
const childrenByName = (node, name) => node.children.filter((c) => localName(c.tag) === name);

function getPropVal(prNode, propName) {
  if (!prNode) return null;
  const child = childByName(prNode, propName);
  return child ? (child.attrs['m:val'] || child.attrs.val || null) : null;
}

function mapMathText(str) {
  let out = '';
  for (const ch of str) {
    out += UNICODE_TO_LATEX[ch] !== undefined ? UNICODE_TO_LATEX[ch] : ch;
  }
  return out;
}

function nodeToLatex(node) {
  if (!node) return '';
  if (node.tag === '#text') return '';

  const name = localName(node.tag);
  switch (name) {
    case 't':
      return mapMathText(node.children.filter((c) => c.tag === '#text').map((c) => c.text).join(''));
    case 'f': {
      const num = nodeToLatex(childByName(node, 'num')).trim();
      const den = nodeToLatex(childByName(node, 'den')).trim();
      return `\\frac{${num}}{${den}}`;
    }
    case 'rad': {
      const deg = nodeToLatex(childByName(node, 'deg')).trim();
      const e = nodeToLatex(childByName(node, 'e')).trim();
      return deg ? `\\sqrt[${deg}]{${e}}` : `\\sqrt{${e}}`;
    }
    case 'sSup': {
      const e = nodeToLatex(childByName(node, 'e')).trim();
      const sup = nodeToLatex(childByName(node, 'sup')).trim();
      return `${wrapBase(e)}^{${sup}}`;
    }
    case 'sSub': {
      const e = nodeToLatex(childByName(node, 'e')).trim();
      const sub = nodeToLatex(childByName(node, 'sub')).trim();
      return `${wrapBase(e)}_{${sub}}`;
    }
    case 'sSubSup': {
      const e = nodeToLatex(childByName(node, 'e')).trim();
      const sub = nodeToLatex(childByName(node, 'sub')).trim();
      const sup = nodeToLatex(childByName(node, 'sup')).trim();
      return `${wrapBase(e)}_{${sub}}^{${sup}}`;
    }
    case 'nary': {
      const pr = childByName(node, 'naryPr');
      const chr = getPropVal(pr, 'chr') || '∫';
      const op = UNICODE_TO_LATEX[chr] || '\\sum';
      const sub = nodeToLatex(childByName(node, 'sub')).trim();
      const sup = nodeToLatex(childByName(node, 'sup')).trim();
      const e = nodeToLatex(childByName(node, 'e')).trim();
      return `${op}${sub ? `_{${sub}}` : ''}${sup ? `^{${sup}}` : ''} ${e}`;
    }
    case 'd': {
      const pr = childByName(node, 'dPr');
      const beg = getPropVal(pr, 'begChr') ?? '(';
      const end = getPropVal(pr, 'endChr') ?? ')';
      const sep = getPropVal(pr, 'sepChr') ?? ',';
      const parts = childrenByName(node, 'e').map((e) => nodeToLatex(e).trim());
      const lDelim = beg === '{' ? '\\{' : (beg || '.');
      const rDelim = end === '}' ? '\\}' : (end || '.');
      return `\\left${lDelim}${parts.join(sep + ' ')}\\right${rDelim}`;
    }
    case 'func': {
      const fn = nodeToLatex(childByName(node, 'fName')).trim();
      const e = nodeToLatex(childByName(node, 'e')).trim();
      const known = new Set(['sin', 'cos', 'tan', 'log', 'ln', 'lim', 'exp', 'max', 'min']);
      return `${known.has(fn) ? '\\' + fn : fn} ${e}`;
    }
    case 'm': {
      const rows = childrenByName(node, 'mr').map((mr) =>
        childrenByName(mr, 'e').map((e) => nodeToLatex(e).trim()).join(' & ')
      );
      return `\\begin{matrix} ${rows.join(' \\\\ ')} \\end{matrix}`;
    }
    case 'acc': {
      const pr = childByName(node, 'accPr');
      const chr = getPropVal(pr, 'chr') || '^';
      const e = nodeToLatex(childByName(node, 'e')).trim();
      if (chr === '\u0304' || chr === '¯') return `\\bar{${e}}`;
      if (chr === '\u20D7' || chr === '→') return `\\vec{${e}}`;
      return `\\hat{${e}}`;
    }
    case 'bar': {
      const e = nodeToLatex(childByName(node, 'e')).trim();
      return `\\overline{${e}}`;
    }
    case 'limLow': {
      const e = nodeToLatex(childByName(node, 'e')).trim();
      const lim = nodeToLatex(childByName(node, 'lim')).trim();
      return `\\${e === 'lim' ? 'lim' : e}_{${lim}}`;
    }
    case 'rPr':
    case 'fPr':
    case 'radPr':
    case 'dPr':
    case 'naryPr':
    case 'sSupPr':
    case 'sSubPr':
    case 'sSubSupPr':
    case 'ctrlPr':
      return '';
    default:
      return node.children.map(nodeToLatex).join('');
  }
}

function wrapBase(base) {
  if (!base) return '{}';
  if (base.length === 1 || /^\\[A-Za-z]+$/.test(base)) return base;
  return `{${base}}`;
}

/**
 * แปลง XML ของ Word Equation (<m:oMath>...</m:oMath>) เป็นสตริง LaTeX
 */
function ommlToLatex(ommlXml) {
  const tree = parseXmlTree(ommlXml);
  return nodeToLatex(tree).replace(/\s+/g, ' ').trim();
}

/* ==================== LaTeX -> OMML (สำหรับส่งออก .docx) ==================== */

const LATEX_SYMBOLS = {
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
  '\\alpha': 'α',
  '\\beta': 'β',
  '\\gamma': 'γ',
  '\\delta': 'δ',
  '\\epsilon': 'ε',
  '\\theta': 'θ',
  '\\lambda': 'λ',
  '\\mu': 'μ',
  '\\pi': 'π',
  '\\rho': 'ρ',
  '\\sigma': 'σ',
  '\\tau': 'τ',
  '\\phi': 'φ',
  '\\omega': 'ω',
  '\\Delta': 'Δ',
  '\\Sigma': 'Σ',
  '\\Omega': 'Ω',
  '\\sum': '∑',
  '\\prod': '∏',
  '\\int': '∫',
  '\\partial': '∂',
};

function readBraced(str, start) {
  let i = start;
  while (i < str.length && str[i] === ' ') i++;
  if (str[i] !== '{') {
    if (str[i] === '\\') {
      const m = /^\\[A-Za-z]+/.exec(str.slice(i));
      if (m) return { value: m[0], next: i + m[0].length };
    }
    return { value: str[i] || '', next: Math.min(str.length, i + 1) };
  }
  let depth = 0;
  let j = i;
  for (; j < str.length; j++) {
    if (str[j] === '{') depth++;
    else if (str[j] === '}') {
      depth--;
      if (depth === 0) return { value: str.slice(i + 1, j), next: j + 1 };
    }
  }
  return { value: str.slice(i + 1), next: str.length };
}

function ommlRun(text) {
  if (!text) return '';
  return `<m:r><m:t xml:space="preserve">${escapeXml(text)}</m:t></m:r>`;
}

function convertLatexFragment(src) {
  let out = '';
  let textBuf = '';
  const flush = () => {
    if (textBuf) {
      out += ommlRun(textBuf);
      textBuf = '';
    }
  };

  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\\') {
      const cmdMatch = /^\\([A-Za-z]+|[{}\[\]|\\,])/.exec(src.slice(i));
      if (!cmdMatch) {
        textBuf += ch;
        i++;
        continue;
      }
      const cmd = cmdMatch[0];
      i += cmd.length;

      if (cmd === '\\frac') {
        flush();
        const num = readBraced(src, i);
        const den = readBraced(src, num.next);
        i = den.next;
        out += `<m:f><m:num>${convertLatexFragment(num.value)}</m:num><m:den>${convertLatexFragment(den.value)}</m:den></m:f>`;
      } else if (cmd === '\\sqrt') {
        flush();
        let degXml = '<m:degHide m:val="1"/>';
        let degNode = '';
        let k = i;
        while (k < src.length && src[k] === ' ') k++;
        if (src[k] === '[') {
          const closeBracket = src.indexOf(']', k + 1);
          if (closeBracket !== -1) {
            const deg = src.slice(k + 1, closeBracket);
            degXml = '';
            degNode = `<m:deg>${convertLatexFragment(deg)}</m:deg>`;
            i = closeBracket + 1;
          }
        }
        const body = readBraced(src, i);
        i = body.next;
        out += `<m:rad><m:radPr>${degXml}</m:radPr>${degNode}<m:e>${convertLatexFragment(body.value)}</m:e></m:rad>`;
      } else if (cmd === '\\left' || cmd === '\\right') {
        // skip sizing modifier, next char renders as normal bracket
      } else if (LATEX_SYMBOLS[cmd]) {
        textBuf += LATEX_SYMBOLS[cmd];
      } else if (cmd === '\\{' || cmd === '\\}') {
        textBuf += cmd[1];
      } else if (cmd === '\\,') {
        textBuf += ' ';
      } else {
        textBuf += cmd.slice(1);
      }
    } else if (ch === '^' || ch === '_') {
      // Attach to previous character in textBuf if available
      const prevChar = textBuf.length > 0 ? textBuf.slice(-1) : '';
      if (prevChar) textBuf = textBuf.slice(0, -1);
      flush();
      const baseXml = prevChar ? ommlRun(prevChar) : ommlRun(' ');
      const arg = readBraced(src, i + 1);
      i = arg.next;
      if (ch === '^') {
        out += `<m:sSup><m:e>${baseXml}</m:e><m:sup>${convertLatexFragment(arg.value)}</m:sup></m:sSup>`;
      } else {
        out += `<m:sSub><m:e>${baseXml}</m:e><m:sub>${convertLatexFragment(arg.value)}</m:sub></m:sSub>`;
      }
    } else if (ch === '{' || ch === '}') {
      i++;
    } else {
      textBuf += ch;
      i++;
    }
  }
  flush();
  return out || ommlRun(src);
}

/**
 * แปลง LaTeX เป็น Word OMML (<m:oMath>...</m:oMath>) เพื่อฝังในไฟล์ .docx
 */
function latexToOmml(latex) {
  const clean = String(latex || '').trim();
  return `<m:oMath>${convertLatexFragment(clean)}</m:oMath>`;
}

module.exports = { ommlToLatex, latexToOmml };
