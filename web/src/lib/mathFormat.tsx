import { type ReactNode } from 'react';

const SUB_VARS = new Set([
  'CP', 'SP', 'MP',
  'x', 'y', 't', 'S', 'D', 'L', 'P', 'R', 'M', 'W', 'd', 'n', 'a', 'b', 'c', 'r', 'h', 'm', 's', 'v', 'k', 'A', 'B', 'C',
]);

const SUB_WORD_VARS = new Set([
  'R', 'T', 'S', 'V', 'P', 'Q', 'A', 'B', 'C', 'D', 'L', 'M', 'N', 'W', 'H', 'ℵ',
  'x', 'y', 'z', 'a', 'b', 'c', 'd', 'h', 'k', 'l', 'm', 'n', 'r', 's', 't', 'u', 'v',
  'CP', 'SP', 'MP', 'SI', 'CI', 'Speed', 'Rate', 'Time', 'Sum', 'Area', 'Vol', 'Avg', 'Dist', 'Eff',
]);

const NON_MATH_SUB_PREFIX_RE =
  /\b(?:vitamin|vit\.?|cell|layer|module|section|tier|option|part|stage|phase|group|series|type|sheet|column|row|form|class|grade|level|formula)\s+$/i;

// Two-letter uppercase commerce/exam ratios that genuinely read better as stacked fractions
const MATH_RATIO_WORDS = new Set(['CP', 'SP', 'MP', 'SI', 'CI', 'LCM', 'HCF', 'AB', 'BC', 'CD', 'AD', 'PQ', 'QR', 'RS', 'OA', 'OB', 'OC']);

// Inline units/prose slashes that must NEVER become stacked fractions
const UNIT_PROSE_SLASH_RE =
  /^(?:km\/(?:h|hr|hrs)|m\/s|cm\/s|ft\/s|rs\.?\/kg|₹\/kg|s\/q|ms\/q|per\/unit|and\/or|yes\/no|true\/false|pass\/fail|odd\/even|sin\/cos|cos\/sin)$/i;

// Single-token inline math primitives (radicals √/∛/∜ over EXACT number/decimal OR single variable, superscripts, subscripts, var+digit, var_label)
// NOTE: parenthesized radicals √(...), ∛(...), ∜(...) are handled at arbitrary nesting depth by findNextNestedRadical() BEFORE this regex runs.
const ATOM_TOKEN_RE =
  /([√∛∜]\d+(?:\.\d+)?|[√∛∜][a-zA-Zπθ]|\^\{[^{}]+\}|\^\(\((?:[^()]*|\([^()]*\))*\)\)|\^\([^()]+\)|\^[0-9a-zA-Zφ°+-]+|_\{[^{}]+\}|\b[A-Za-z]{1,6}_[A-Za-z0-9]{1,4}\b|ℵ_[0-9a-zA-Z]+|[₀₁₂₃₄₅₆₇₈₉]+|\b(?:CP|SP|MP|[xytSDLPRMWdnabcrhmsvkABC])(?=[1-9]\b)[1-9]\b)/g;

/** Finds matching closing brace `}` for `{` at `openIdx`. */
function findMatchingBrace(text: string, openIdx: number): number {
  if (text[openIdx] !== '{') return -1;
  let depth = 0;
  for (let i = openIdx; i < text.length; i++) {
    const ch = text[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** Converts LaTeX commands inside a math segment to clean Unicode + structural markers. */
function normalizeLatexSymbols(raw: string, inLatex = false): string {
  const out = raw
    .replace(/\\%/g, '%')
    // Replace multi-letter arrows/relations BEFORE \left / \right so \leftrightarrow is never mangled!
    .replace(/\\leftrightarrow\b/g, '↔')
    .replace(/\\Rightarrow\b/g, '⇒')
    .replace(/\\implies\b/g, '⇒')
    .replace(/\\iff\b/g, '⇔')
    .replace(/\\to\b/g, '→')
    .replace(/\\rightarrow\b/g, '→')
    .replace(/\\leftarrow\b/g, '←')
    .replace(/\\cdots\b/g, '⋯')
    .replace(/\\ldots\b|\\dots\b/g, '…')
    .replace(/\\therefore\b/g, '∴')
    .replace(/\\because\b/g, '∵')
    // Replace operators/symbols BEFORE stripping \text{...} so \text{J}\cdot\text{K}^{-1} yields J·K⁻¹ cleanly
    .replace(/\\cdot\b/g, '·')
    .replace(/\\times\b/g, '×')
    .replace(/\\div\b/g, '÷')
    .replace(/\\pm\b/g, '±')
    .replace(/\\mp\b/g, '∓')
    .replace(/\\mathbb\{R\}/g, 'ℝ')
    .replace(/\\mathbb\{Q\}/g, 'ℚ')
    .replace(/\\mathbb\{N\}/g, 'ℕ')
    .replace(/\\mathbb\{Z\}/g, 'ℤ')
    .replace(/\\mathbb\{C\}/g, 'ℂ')
    .replace(/\\mathbb\{([^{}]*)\}/g, '$1')
    .replace(/\\setminus\b/g, ' ∖ ')
    .replace(/\\aleph(?![A-Za-z])/g, 'ℵ')
    .replace(/\\binom\{([^{}]+)\}\{([^{}]+)\}/g, 'C($1, $2)')
    .replace(/\\lfloor(?![A-Za-z])/g, '⌊')
    .replace(/\\rfloor(?![A-Za-z])/g, '⌋')
    .replace(/\\mu(?![A-Za-z])/g, 'μ')
    .replace(/\\lceil(?![A-Za-z])/g, '⌈')
    .replace(/\\rceil(?![A-Za-z])/g, '⌉')
    .replace(/\\Sigma(?![A-Za-z])/g, 'Σ')
    .replace(/\\Delta(?![A-Za-z])/g, 'Δ')
    .replace(/\\delta(?![A-Za-z])/g, 'δ')
    .replace(/\\pi(?![A-Za-z])/g, 'π')
    .replace(/\\theta(?![A-Za-z])/g, 'θ')
    .replace(/\\alpha(?![A-Za-z])/g, 'α')
    .replace(/\\beta(?![A-Za-z])/g, 'β')
    .replace(/\\gamma(?![A-Za-z])/g, 'γ')
    .replace(/\\phi(?![A-Za-z])/g, 'φ')
    .replace(/\\varepsilon(?![A-Za-z])/g, 'ε')
    .replace(/\\epsilon(?![A-Za-z])/g, 'ε')
    .replace(/\\star(?![A-Za-z])/g, '★')
    .replace(/\\text\{([^{}]*)\}/g, '$1')
    .replace(/\\mathrm\{([^{}]*)\}/g, '$1')
    // Normalize Rs. / Rs / Rs./unit to ₹ safely at render time
    .replace(/\bRs\.\s*(?=\$|\d)/g, '₹')
    .replace(/\bRs\s+(?=\$?\d)/g, '₹')
    .replace(/\bRs\.?\s*\/(?=[a-zA-Z])/g, '₹/')
    .replace(/\\mathbf\{([^{}]*)\}/g, '$1')
    .replace(/\\textbf\{([^{}]*)\}/g, '$1')
    .replace(/\\mathcal\{([^{}]*)\}/g, '$1')
    .replace(/\\left(?![A-Za-z])\s*/g, '')
    .replace(/\\right(?![A-Za-z])\s*/g, '')
    .replace(/\\pmod\{([^{}]*)\}/g, ' (mod $1)')
    .replace(/\\pmod\s+([0-9a-zA-Z]+)/g, ' (mod $1)')
    .replace(/\\bmod\b/g, ' mod ')
    .replace(/\\ge\b|\\geq\b/g, '≥')
    .replace(/\\le\b|\\leq\b/g, '≤')
    .replace(/\\neq\b|\\ne\b/g, '≠')
    .replace(/\\approx\b/g, '≈')
    .replace(/\\equiv\b/g, '≡')
    .replace(/\\propto\b/g, '∝')
    .replace(/\\parallel\b/g, '∥')
    .replace(/\\perp\b/g, '⊥')
    .replace(/\\sim\b/g, '∼')
    .replace(/\\cong\b/g, '≅')
    .replace(/\\triangle\b/g, '△')
    .replace(/\\angle\b/g, '∠')
    .replace(/\\degree\b|\^\s*\\circ|\^\{\\circ\}|\\circ\b/g, '°')
    .replace(/\\cap\b/g, '∩')
    .replace(/\\cup\b/g, '∪')
    .replace(/\\notin\b/g, '∉')
    .replace(/\\in\b/g, '∈')
    .replace(/\\subseteq\b/g, '⊆')
    .replace(/\\subset\b/g, '⊂')
    .replace(/\\exists\b/g, '∃')
    .replace(/\\sum(?![A-Za-z])/g, 'Σ')
    .replace(/ℵ_\{?0\}?/g, 'ℵ₀')
    .replace(/ℵ_\{?1\}?/g, 'ℵ₁')
    .replace(/\\infty(?![A-Za-z])/g, '∞')
    .replace(/\\\$/g, '$')
    .replace(/([0-9a-zA-Z])\\(sin|cos|tan|cot|sec|csc)\b/g, '$1 \\$2')
    .replace(/\\sin\b/g, 'sin')
    .replace(/\\cos\b/g, 'cos')
    .replace(/\\tan\b/g, 'tan')
    .replace(/\\cot\b/g, 'cot')
    .replace(/\\sec\b/g, 'sec')
    .replace(/\\csc\b/g, 'cosec')
    .replace(/\\gcd\b/g, 'gcd')
    .replace(/\\min\b/g, 'min')
    .replace(/\\log\b/g, 'log')
    .replace(/\\,|\\;|\\!/g, ' ')
    .replace(/\\quad\b/g, '  ')
    .replace(/\\\{/g, '{')
    .replace(/\\\}/g, '}')
    .replace(/\{:\}/g, ':');
  if (!inLatex) return out;
  // Preserve minus as true Unicode minus ONLY inside $...$ LaTeX expressions (keeps English hyphens intact!)
  return out
    .replace(/([0-9a-zA-Zπθ°%²³⁴⁵⁶⁷⁸⁹\)\]}])\s*-\s*(?=[0-9a-zA-Zπθ√\(\[\\])/g, '$1 − ')
    .replace(/(^|[=,(:\[{])\s*-\s*(?=[0-9a-zA-Zπθ√\(\[\\])/g, '$1−');
}

/**
 * Normalizes plain-text ASCII math notations into crisp Unicode exam symbols
 * without mutating prose words, hyphenated terms, or URLs.
 */
function normalizeMathSymbols(raw: string): string {
  return normalizeLatexSymbols(raw, false)
    .replace(/\bpi\b/g, 'π')
    .replace(/\btheta\b/g, 'θ')
    .replace(/\balpha\b/g, 'α')
    .replace(/\bbeta\b/g, 'β')
    .replace(/<->/g, '↔')
    .replace(/<=/g, '≤')
    .replace(/>=/g, '≥')
    .replace(/!=/g, '≠')
    .replace(/=>/g, '⇒')
    .replace(/->/g, '→')
    .replace(/\+-/g, '±')
    .replace(/\bsqrt\(/gi, '√(')
    .replace(/\bcbrt\(/gi, '∛(')
    // Ensure tight division and multiplication operators read clearly (e.g. "30÷5" -> "30 ÷ 5", "2×3" -> "2 × 3")
    .replace(/([0-9a-zA-Zπθ\)])÷(?=[0-9a-zA-Zπθ√∛∜\(])/g, '$1 ÷ ')
    .replace(/([0-9a-zA-Zπθ\)])\s+÷(?=[0-9a-zA-Zπθ√∛∜\(])/g, '$1 ÷ ')
    .replace(/÷(?=[0-9a-zA-Zπθ√∛∜\(])/g, '÷ ')
    .replace(/([0-9πθ°²³⁴⁵⁶⁷⁸⁹\)])×(?=[0-9πθ√∛∜\(])/g, '$1 × ')
    .replace(/([0-9πθ°²³⁴⁵⁶⁷⁸⁹\)])\s+×(?=[0-9πθ√∛∜\(])/g, '$1 × ')
    // Convert spaced math subtraction hyphens (e.g. "100 - 10", "5 - x") to true minus sign (−)
    .replace(/([0-9a-zA-Zπθ°%²³⁴⁵⁶⁷⁸⁹\)\]])\s-\s(?=[0-9a-zA-Zπθ√\(\[])/g, '$1 − ')
    // Normalize tight subtraction immediately after '=' (e.g. "CP = 4-1")
    .replace(/(=\s*\d+)-(\d+)/g, '$1 − $2')
    // Normalize space before closing paren inside fractions like "(− 3/4 )"
    .replace(/\(\s*([−+\-])\s+/g, '($1')
    .replace(/\s+\)/g, ')');
}

function findMatchingOpen(text: string, closeIdx: number): number {
  const closeCh = text[closeIdx];
  const openCh = closeCh === ')' ? '(' : closeCh === ']' ? '[' : '';
  if (!openCh) return -1;
  let depth = 0;
  for (let i = closeIdx; i >= 0; i--) {
    const ch = text[i];
    if (ch === closeCh) depth++;
    else if (ch === openCh) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function findMatchingClose(text: string, openIdx: number): number {
  const openCh = text[openIdx];
  const closeCh = openCh === '(' ? ')' : openCh === '[' ? ']' : '';
  if (!closeCh) return -1;
  let depth = 0;
  for (let i = openIdx; i < text.length; i++) {
    const ch = text[i];
    if (ch === openCh) depth++;
    else if (ch === closeCh) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function isSimpleMathAtom(tok: string): boolean {
  if (!tok) return false;
  if (/^\d+(?:\.\d+)?%?$/.test(tok)) return true;
  if (/^\d+(?:\.\d+)?°$/.test(tok)) return true;
  if (/^[+\-−]?\d*[√∛∜](?:\d+(?:\.\d+)?|[a-zA-Zπθαβγδφεμ])$/.test(tok)) return true;
  if (/^[+\-−]?Σ?[a-zA-Zπθαβγδφεμ](?:[1-9]|_[a-zA-Z0-9]+)?[⁰¹²³⁴⁵⁶⁷⁸⁹]*(?:\^[0-9a-zA-Zφ]+)?%?$/.test(tok)) return true;
  if (/^[+\-−]?\d*[a-zA-Zπθαβγδφεμ]{1,3}[⁰¹²³⁴⁵⁶⁷⁸⁹]*(?:[1-9])?$/.test(tok)) {
    const bare = tok.replace(/^[+\-−]?\d+/, '').replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹1-9]/g, '');
    if (bare.length <= 1) return true;
    if (MATH_RATIO_WORDS.has(bare)) return true;
    if (bare.length <= 3 && /^[a-z]+$/.test(bare) && !/^(?:or|of|to|in|is|at|by|on|as|no|an|am|pm|vs|eg|ie|sin|cos|tan|cot|sec|log|min|max|hrs|day|yrs|per|for|the|and|not|odd)$/.test(bare)) {
      return true;
    }
    return false;
  }
  return false;
}

function isSlashInsideUrlOrDate(text: string, slashIdx: number): boolean {
  const before = text.slice(Math.max(0, slashIdx - 40), slashIdx);
  if (/https?:\/\/\S*$|www\.\S*$/.test(before)) return true;
  if (text[slashIdx + 1] === '/' || text[slashIdx - 1] === '/') return true;
  const surround = text.slice(Math.max(0, slashIdx - 4), Math.min(text.length, slashIdx + 7));
  if (/^\d{1,2}\/\d{1,2}\/\d{2,4}/.test(surround.replace(/^[^\d]+/, '')) && (text[slashIdx + 3] === '/' || text[slashIdx - 3] === '/' || text[slashIdx + 2] === '/' || text[slashIdx - 2] === '/')) {
    return true;
  }
  return false;
}

interface FractionSpan {
  start: number;
  end: number;
  num: string;
  den: string;
}

/** Finds next balanced LaTeX \frac{...}{...}, \sqrt{...}, OR \overline{...} command starting at or after fromIdx. */
function findNextLatexStruct(
  text: string,
  fromIdx = 0
):
  | { kind: 'frac'; start: number; end: number; num: string; den: string }
  | { kind: 'sqrt'; start: number; end: number; inner: string; index?: string }
  | { kind: 'overline'; start: number; end: number; inner: string }
  | null {
  for (let i = fromIdx; i < text.length; i++) {
    if (text[i] !== '\\') continue;
    if (text.startsWith('\\overline', i)) {
      let j = i + 9;
      while (j < text.length && text[j] === ' ') j++;
      if (text[j] !== '{') continue;
      const close = findMatchingBrace(text, j);
      if (close === -1) continue;
      return {
        kind: 'overline',
        start: i,
        end: close + 1,
        inner: text.slice(j + 1, close).trim(),
      };
    }
    if (text.startsWith('\\frac', i)) {
      let j = i + 5;
      while (j < text.length && text[j] === ' ') j++;
      if (text[j] !== '{') continue;
      const numClose = findMatchingBrace(text, j);
      if (numClose === -1) continue;
      let k = numClose + 1;
      while (k < text.length && text[k] === ' ') k++;
      if (text[k] !== '{') continue;
      const denClose = findMatchingBrace(text, k);
      if (denClose === -1) continue;
      return {
        kind: 'frac',
        start: i,
        end: denClose + 1,
        num: text.slice(j + 1, numClose).trim(),
        den: text.slice(k + 1, denClose).trim(),
      };
    }
    if (text.startsWith('\\sqrt', i)) {
      let j = i + 5;
      while (j < text.length && text[j] === ' ') j++;
      let rootIndex: string | undefined;
      if (text[j] === '[') {
        const idxClose = text.indexOf(']', j + 1);
        if (idxClose !== -1 && idxClose - j <= 10) {
          rootIndex = text.slice(j + 1, idxClose).trim();
          j = idxClose + 1;
          while (j < text.length && text[j] === ' ') j++;
        }
      }
      if (text[j] !== '{') continue;
      const close = findMatchingBrace(text, j);
      if (close === -1) continue;
      return {
        kind: 'sqrt',
        start: i,
        end: close + 1,
        inner: text.slice(j + 1, close).trim(),
        index: rootIndex,
      };
    }
  }
  return null;
}

function extractLeftOperand(text: string, endExclusive: number): { start: number; raw: string; stripped: string; wasGrouped: boolean } | null {
  let e = endExclusive;
  while (e > 0 && text[e - 1] === ' ') e--;
  if (e === 0) return null;

  const last = text[e - 1];
  if (last === ')' || last === ']') {
    const open = findMatchingOpen(text, e - 1);
    if (open === -1) return null;
    let start = open;
    if (start > 0 && (text[start - 1] === '−' || text[start - 1] === '+' || text[start - 1] === '-') && (start - 1 === 0 || /[\s=,(:\[]/.test(text[start - 2]))) {
      start--;
      return { start, raw: text.slice(start, e), stripped: text.slice(start, e), wasGrouped: false };
    }
    if (open > 0 && /[a-zA-Z0-9·√]/.test(text[open - 1])) {
      let fs = open - 1;
      while (fs > 0 && /[a-zA-Z0-9·√^⁰¹²³⁴⁵⁶⁷⁸⁹_−]/.test(text[fs - 1])) fs--;
      return { start: fs, raw: text.slice(fs, e), stripped: text.slice(fs, e), wasGrouped: false };
    }
    return { start: open, raw: text.slice(open, e), stripped: text.slice(open + 1, e - 1).trim(), wasGrouped: true };
  }

  let s = e;
  while (s > 0 && /[0-9a-zA-Zπθαβγδφεμ°%⁰¹²³⁴⁵⁶⁷⁸⁹√∛∜^Σ_.]/.test(text[s - 1])) s--;
  if (s === e) return null;
  let tok = text.slice(s, e);
  if (s > 0 && (text[s - 1] === '−' || text[s - 1] === '+') && (s - 1 === 0 || /[\s=,(:\[]/.test(text[s - 2]))) {
    tok = text[s - 1] + tok;
    s--;
  }
  return { start: s, raw: tok, stripped: tok, wasGrouped: false };
}

function extractRightOperand(text: string, startInclusive: number): { end: number; raw: string; stripped: string; wasGrouped: boolean } | null {
  let s = startInclusive;
  while (s < text.length && text[s] === ' ') s++;
  if (s >= text.length) return null;

  const first = text[s];
  if (first === '(' || first === '[') {
    const close = findMatchingClose(text, s);
    if (close === -1) return null;
    let end = close + 1;
    let extraPower = '';
    while (end < text.length && /[⁰¹²³⁴⁵⁶⁷⁸⁹]/.test(text[end])) {
      extraPower += text[end];
      end++;
    }
    if (extraPower) {
      return { end, raw: text.slice(s, end), stripped: text.slice(s, end), wasGrouped: false };
    }
    return { end: close + 1, raw: text.slice(s, close + 1), stripped: text.slice(s + 1, close).trim(), wasGrouped: true };
  }

  let e = s;
  while (e < text.length && /[0-9a-zA-Zπθαβγδφεμ°%⁰¹²³⁴⁵⁶⁷⁸⁹√∛∜^Σ_.]/.test(text[e])) e++;
  while (e > s && text[e - 1] === '.') e--;
  if (e === s) return null;
  const tok = text.slice(s, e);
  return { end: e, raw: tok, stripped: tok, wasGrouped: false };
}

function isInsideRadicalOrLatexBrace(text: string, idx: number): boolean {
  let depth = 0;
  for (let i = idx - 1; i >= 0; i--) {
    const ch = text[i];
    if (ch === ')') depth++;
    else if (ch === '(') {
      if (depth === 0) {
        if (i > 0 && (text[i - 1] === '√' || text[i - 1] === '∛' || text[i - 1] === '∜' || text[i - 1] === '^')) {
          return true;
        }
      } else {
        depth--;
      }
    }
  }
  let braceDepth = 0;
  for (let i = idx - 1; i >= 0; i--) {
    const ch = text[i];
    if (ch === '}') braceDepth++;
    else if (ch === '{') {
      if (braceDepth === 0) return true;
      braceDepth--;
    }
  }
  return false;
}

/** Finds next outer parenthesized fraction `(...)/(...)` so nested inner slashes like `√3/2` stay INSIDE numerator/denominator instead of duplicating text. */
function findNextFraction(text: string, fromIdx = 0): FractionSpan | null {
  for (let i = fromIdx; i < text.length; i++) {
    if (text[i] !== '/') continue;
    if (isSlashInsideUrlOrDate(text, i)) continue;
    if (isInsideRadicalOrLatexBrace(text, i)) continue;
    // Prefer outer grouped fraction `(A)/(B)` over inner slash inside `A`
    let inParens = false;
    let d = 0;
    for (let p = fromIdx; p < i; p++) {
      if (text[p] === '(') d++;
      else if (text[p] === ')' && d > 0) d--;
    }
    if (d > 0) inParens = true;
    if (inParens) {
      // Only skip if this enclosing paren group itself is followed by `/` (i.e. it IS the numerator of an outer fraction)
      let openPos = -1;
      let dp = 0;
      for (let p = i - 1; p >= fromIdx; p--) {
        if (text[p] === ')') dp++;
        else if (text[p] === '(') {
          if (dp === 0) {
            openPos = p;
            break;
          }
          dp--;
        }
      }
      if (openPos >= fromIdx) {
        const closePos = findMatchingClose(text, openPos);
        if (closePos > i && text[closePos + 1] === '/') continue;
        if (closePos > i && text.slice(closePos + 1).startsWith(' / ')) continue;
      }
    }

    const spacedLeft = i > 0 && text[i - 1] === ' ';
    const spacedRight = i + 1 < text.length && text[i + 1] === ' ';
    if (spacedLeft !== spacedRight) continue;

    const left = extractLeftOperand(text, i);
    const right = extractRightOperand(text, i + 1);
    if (!left || !right) continue;
    // Prevent fraction numerator from overlapping already-emitted text before cursor (fixes "(1+√3/2-0.5)/(...)")
    if (left.start < fromIdx) continue;

    const combinedRaw = `${left.raw}/${right.raw}`.replace(/\s+/g, '');
    if (UNIT_PROSE_SLASH_RE.test(combinedRaw)) continue;
    if (!left.wasGrouped && /\d(?:km|cm|mm|m|ft|rs|hr|hrs|min|sec)$/i.test(left.stripped) && /^(?:h|hr|hrs|s|sec|min|kg|g|l|q|day|yr)$/i.test(right.stripped)) {
      continue;
    }
    if (text[right.end] === '/' || (left.start > 0 && text[left.start - 1] === '/')) continue;

    const leftOk = left.wasGrouped || /[=+\-−×·√]/.test(left.stripped) || isSimpleMathAtom(left.stripped);
    const rightOk = right.wasGrouped || /[=+\-−×·√]/.test(right.stripped) || isSimpleMathAtom(right.stripped);
    if (!leftOk || !rightOk) continue;

    if (!left.wasGrouped && !right.wasGrouped) {
      const lWord = left.stripped.replace(/[+\-−]/g, '');
      const rWord = right.stripped.replace(/[+\-−]/g, '');
      const bothPlainAlpha = /^[A-Za-z]+$/.test(lWord) && /^[A-Za-z]+$/.test(rWord);
      if (bothPlainAlpha && (lWord.length > 2 || rWord.length > 2)) {
        if (!MATH_RATIO_WORDS.has(lWord) && !MATH_RATIO_WORDS.has(rWord)) continue;
      }
      if (spacedLeft && !/\d|[+\-−×·√²³]/.test(left.stripped + right.stripped)) {
        if (!(MATH_RATIO_WORDS.has(lWord) && MATH_RATIO_WORDS.has(rWord))) continue;
      }
    }

    if (!left.wasGrouped && /^[₹$]/.test(left.stripped)) continue;
    // Skip cricket scorelines like 150/4 or 153/3 in overs/wicket prose
    if (/^\d{2,3}$/.test(left.stripped) && /^(?:10|[0-9])$/.test(right.stripped)) {
      const ctx = text.slice(Math.max(0, left.start - 36), Math.min(text.length, right.end + 36));
      if (/\b(?:overs?|wickets?|chased|innings|all out|runs)\b/i.test(ctx)) continue;
    }
    if (/\n/.test(left.stripped) || /\n/.test(right.stripped)) continue;
    if (left.stripped.length > 48 || right.stripped.length > 48) continue;

    return {
      start: left.start,
      end: right.end,
      num: left.stripped,
      den: right.stripped,
    };
  }
  return null;
}

function renderRadical(
  key: string | number,
  content: ReactNode,
  rootIdx?: string | null
): ReactNode {
  return (
    <span key={key} className={rootIdx ? 'math-radical math-radical-has-index' : 'math-radical'}>
      {rootIdx && <span className="math-radical-index">{rootIdx}</span>}
      <svg
        className="math-radical-svg"
        viewBox="0 0 12 24"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path
          d="M 0.8 14.2 L 3.4 12.6 L 6.4 22.8 L 11.4 0.7"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.35"
          vectorEffect="non-scaling-stroke"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span className="math-radical-body">{content}</span>
    </span>
  );
}

function renderAtomTokens(text: string, depth: number): ReactNode {
  if (!text || depth > 6) return text;
  const parts = text.split(ATOM_TOKEN_RE);
  if (parts.length === 1) return text;

  return parts.map((part, idx) => {
    if (!part) return null;

    if (part.startsWith('√') || part.startsWith('∛') || part.startsWith('∜')) {
      const sign = part[0];
      const body = part.slice(1);
      const inner = body.startsWith('(') && body.endsWith(')') ? body.slice(1, -1) : body;
      const rootIdx = sign === '∛' ? '3' : sign === '∜' ? '4' : null;
      return renderRadical(idx, renderInlineNodes(inner, depth + 1), rootIdx);
    }

    if (part.startsWith('^')) {
      let exp = part.slice(1);
      if (exp.startsWith('{') && exp.endsWith('}')) exp = exp.slice(1, -1);
      else if (exp.startsWith('((') && exp.endsWith('))')) exp = exp.slice(1, -1);
      else if (exp.startsWith('(') && exp.endsWith(')')) exp = exp.slice(1, -1);
      return (
        <sup key={idx} className="math-sup">
          {renderInlineNodes(exp, depth + 1)}
        </sup>
      );
    }

    if (part.startsWith('_{') && part.endsWith('}')) {
      return (
        <sub key={idx} className="math-sub">
          {renderInlineNodes(part.slice(2, -1), depth + 1)}
        </sub>
      );
    }

    const underMatch = part.match(/^([A-Za-zℵ]{1,6})_([A-Za-z0-9]{1,4})$/);
    if (underMatch && SUB_WORD_VARS.has(underMatch[1])) {
      return (
        <span key={idx} className="math-var-sub">
          {underMatch[1]}
          <sub className="math-sub">{underMatch[2]}</sub>
        </span>
      );
    }

    if (/^[₀₁₂₃₄₅₆₇₈₉]+$/.test(part)) {
      const digits = part.replace(/[₀₁₂₃₄₅₆₇₈₉]/g, (ch) => String('₀₁₂₃₄₅₆₇₈₉'.indexOf(ch)));
      return (
        <sub key={idx} className="math-sub">
          {digits}
        </sub>
      );
    }

    const subMatch = part.match(/^([A-Za-z]+)([1-9])$/);
    if (subMatch && SUB_VARS.has(subMatch[1])) {
      const prevChunk = idx > 0 ? parts[idx - 1] ?? '' : '';
      if (NON_MATH_SUB_PREFIX_RE.test(prevChunk)) return part;
      return (
        <span key={idx} className="math-var-sub">
          {subMatch[1]}
          <sub className="math-sub">{subMatch[2]}</sub>
        </span>
      );
    }

    return part;
  });
}

function findNextNestedRadical(text: string, fromIdx = 0): { start: number; end: number; inner: string; index?: string } | null {
  for (let i = fromIdx; i < text.length - 1; i++) {
    const ch = text[i];
    if ((ch === '√' || ch === '∛' || ch === '∜') && text[i + 1] === '(') {
      const close = findMatchingClose(text, i + 1);
      if (close !== -1) {
        return {
          start: i,
          end: close + 1,
          inner: text.slice(i + 2, close),
          index: ch === '∛' ? '3' : ch === '∜' ? '4' : undefined,
        };
      }
    }
  }
  return null;
}

function renderInlineNodes(text: string, depth = 0): ReactNode {
  if (!text || depth > 8) return text;

  const nodes: ReactNode[] = [];
  let cursor = 0;
  let keyCounter = 0;

  while (cursor < text.length) {
    const ltx = findNextLatexStruct(text, cursor);
    const rad = findNextNestedRadical(text, cursor);
    const span = findNextFraction(text, cursor);

    // Pick whichever structural construct appears earliest
    const candidates: Array<{ kind: 'ltx' | 'rad' | 'frac'; start: number }> = [];
    if (ltx) candidates.push({ kind: 'ltx', start: ltx.start });
    if (rad) candidates.push({ kind: 'rad', start: rad.start });
    if (span) candidates.push({ kind: 'frac', start: span.start });
    if (candidates.length === 0) {
      nodes.push(<span key={`t-${keyCounter++}`}>{renderAtomTokens(text.slice(cursor), depth + 1)}</span>);
      break;
    }
    candidates.sort((a, b) => a.start - b.start);
    const pick = candidates[0].kind;

    if (pick === 'ltx' && ltx) {
      if (ltx.start > cursor) {
        nodes.push(<span key={`t-${keyCounter++}`}>{renderAtomTokens(text.slice(cursor, ltx.start), depth + 1)}</span>);
      }
      if (ltx.kind === 'frac') {
        nodes.push(
          <span key={`lf-${keyCounter++}`} className="math-frac">
            <span className="math-frac-num">{renderInlineNodes(ltx.num, depth + 1)}</span>
            <span className="math-frac-den">{renderInlineNodes(ltx.den, depth + 1)}</span>
          </span>
        );
      } else if (ltx.kind === 'overline') {
        nodes.push(
          <span key={`lo-${keyCounter++}`} className="math-overline">
            {renderInlineNodes(ltx.inner, depth + 1)}
          </span>
        );
      } else {
        nodes.push(renderRadical(`ls-${keyCounter++}`, renderInlineNodes(ltx.inner, depth + 1), ltx.index));
      }
      cursor = ltx.end;
      continue;
    }

    if (pick === 'rad' && rad) {
      if (rad.start > cursor) {
        nodes.push(<span key={`t-${keyCounter++}`}>{renderAtomTokens(text.slice(cursor, rad.start), depth + 1)}</span>);
      }
      nodes.push(renderRadical(`r-${keyCounter++}`, renderInlineNodes(rad.inner, depth + 1), rad.index));
      cursor = rad.end;
      continue;
    }

    if (span) {
      if (span.start > cursor) {
        nodes.push(<span key={`t-${keyCounter++}`}>{renderAtomTokens(text.slice(cursor, span.start), depth + 1)}</span>);
      }
      nodes.push(
        <span key={`f-${keyCounter++}`} className="math-frac">
          <span className="math-frac-num">{renderInlineNodes(span.num, depth + 1)}</span>
          <span className="math-frac-den">{renderInlineNodes(span.den, depth + 1)}</span>
        </span>
      );
      cursor = span.end;
    }
  }

  return nodes.length === 1 ? nodes[0] : nodes;
}

/** Splits inline backticks (`code`) and renders subtle monospace chips cleanly. */
function renderInlineCodeAndMath(segment: string, baseKey: string): ReactNode {
  const parts = segment.split(/(`[^`\n]{1,40}`)/g);
  if (parts.length === 1) return renderInlineNodes(normalizeMathSymbols(segment), 0);
  return parts.map((p, i) => {
    if (p.length >= 2 && p.startsWith('`') && p.endsWith('`')) {
      return (
        <code
          key={`${baseKey}-c-${i}`}
          className="rounded border px-1 py-0.5 font-mono text-[0.9em]"
          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
        >
          {p.slice(1, -1)}
        </code>
      );
    }
    if (!p) return null;
    return <span key={`${baseKey}-t-${i}`}>{renderInlineNodes(normalizeMathSymbols(p), 0)}</span>;
  });
}

/**
 * Splits paired $...$ LaTeX math spans while leaving literal quoted '$' tokens
 * (such as "'$' means ×") untouched as plain text.
 */
function splitDollarMath(input: string): Array<{ isMath: boolean; text: string }> {
  const out: Array<{ isMath: boolean; text: string }> = [];
  let buf = '';
  let i = 0;

  while (i < input.length) {
    const ch = input[i];
    if (ch === '$' && input[i - 1] !== '\\') {
      // Treat literal quoted symbol '$' or spaced binary operator ' $ ' as plain character
      const prev = input[i - 1];
      const next = input[i + 1];
      if ((prev === "'" && next === "'") || (prev === '"' && next === '"') || (prev === ' ' && next === ' ')) {
        buf += ch;
        i++;
        continue;
      }
      // Find matching unescaped closing '$' on same paragraph (not quoted, not spaced operator)
      let close = -1;
      for (let j = i + 1; j < input.length; j++) {
        if (input[j] === '\n') break;
        if (input[j] === '$' && input[j - 1] !== '\\') {
          const cp = input[j - 1];
          const cn = input[j + 1];
          if ((cp === "'" && cn === "'") || (cp === '"' && cn === '"') || (cp === ' ' && cn === ' ')) continue;
          close = j;
          break;
        }
      }
      if (close > i + 1) {
        const candidate = input.slice(i + 1, close);
        // Never treat currency pairs like "$5000 each... selling price is $18" or "$84 in $4.2$" as LaTeX math.
        // Only treat as currency prose when there are NO LaTeX commands, exponents, or math operators inside.
        const hasRealMath = /[\\^_=+×÷→⇒≤≥<>]/.test(candidate);
        const looksLikeCurrencyProse =
          !hasRealMath &&
          /^\d/.test(candidate) &&
          /\b(?:each|the|and|for|sold|sells|price|prices|article|articles|profit|loss|was|were|is|are|between|cost|what|had|increased|by|discount|face|value|in|at|of|on|from|to|after|before|more|less|gives|give|earn|earns|earned|paid|spent|saved|invested|borrowed|hours?|days?|years?|months?|minutes?|rupees?|dollars?|per|corresponds|so|then|than|if|total|income|salary)\b/i.test(
            candidate
          );
        if (!looksLikeCurrencyProse) {
          if (buf) {
            out.push({ isMath: false, text: buf });
            buf = '';
          }
          out.push({ isMath: true, text: candidate });
          i = close + 1;
          continue;
        }
      }
    }
    buf += ch;
    i++;
  }
  if (buf) out.push({ isMath: false, text: buf });
  return out;
}

/**
 * Safe React renderer for SSC CGL math equations, $...$ LaTeX, stacked textbook fractions,
 * radicals with vinculum bar, powers, subscripts, and inline backtick tokens.
 * Zero dangerouslySetInnerHTML — readable across Dark, Paper, and Sepia themes.
 */
export function renderMathText(input?: string | null): ReactNode {
  if (!input) return null;
  // Strip PDF zero-width spaces / BOM that break fraction/radical token boundaries,
  // and convert escaped literal "\n" sequences without breaking LaTeX commands (\neq, \nu, \nabla, \notin)
  const raw = String(input)
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/\\n(?!(?:eq|e\b|u\b|abla|otin|atural|eg\b|less|gtr|mid|parallel|sim|cong|subset|supset|exists|ewline|oindent|ormalsize)\b)/g, '\n');
  const segs = splitDollarMath(raw);
  if (segs.length === 1 && !segs[0].isMath) {
    return renderInlineCodeAndMath(raw, 'm0');
  }
  return segs.map((seg, idx) => {
    if (seg.isMath) {
      return (
        <span key={`lm-${idx}`} className="math-inline-latex">
          {renderInlineNodes(normalizeLatexSymbols(seg.text, true), 0)}
        </span>
      );
    }
    return <span key={`tx-${idx}`}>{renderInlineCodeAndMath(seg.text, `tx-${idx}`)}</span>;
  });
}
