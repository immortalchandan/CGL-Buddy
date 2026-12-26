import { type ReactNode } from 'react';

const SUB_VARS = new Set([
  'CP', 'SP', 'MP',
  'x', 'y', 't', 'S', 'D', 'L', 'P', 'R', 'M', 'W', 'd', 'n', 'a', 'b', 'c', 'r', 'h', 'm', 's', 'v', 'k', 'A', 'B', 'C',
]);

const SUB_WORD_VARS = new Set([
  'R', 'T', 'S', 'V', 'P', 'Q', 'A', 'B', 'C', 'D', 'L', 'M', 'N', 'W', 'H',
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

// Single-token inline math primitives (radicals, superscripts, subscripts, var+digit, var_label)
const ATOM_TOKEN_RE =
  /(\\frac\{[^{}]+\}\{[^{}]+\}|√\((?:[^()]*|\([^()]*\))+\)|√[0-9a-zA-Zπθ]+|\^\{[^{}]+\}|\^\(\((?:[^()]*|\([^()]*\))*\)\)|\^\([^()]+\)|\^[0-9a-zA-Zφ+-]+|_\{[^{}]+\}|\b[A-Za-z]{1,6}_[A-Za-z0-9]{1,4}\b|[₀₁₂₃₄₅₆₇₈₉]+|\b(?:CP|SP|MP|[xytSDLPRMWdnabcrhmsvkABC])(?=[1-9]\b)[1-9]\b)/g;

/**
 * Normalizes plain-text ASCII math notations into crisp Unicode exam symbols
 * without mutating prose words, hyphenated terms, or URLs.
 */
function normalizeMathSymbols(raw: string): string {
  return raw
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
    .replace(/\bsqrt\(([^)]+)\)/gi, '√($1)')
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
  // Single math variable (optional sign/Σ prefix, optional digit/unicode power/subscript, optional ^exp)
  if (/^[+\-−]?Σ?[a-zA-Zπθ](?:[1-9]|_[a-zA-Z0-9]+)?[⁰¹²³⁴⁵⁶⁷⁸⁹]*(?:\^[0-9a-zA-Zφ]+)?%?$/.test(tok)) return true;
  // Product of up to 3 single letters or number+var (e.g. 2xy, bc, ab, 100t, 2πr, CP, SP, MP, Time?)
  if (/^[+\-−]?\d*[a-zA-Zπθ]{1,3}[⁰¹²³⁴⁵⁶⁷⁸⁹]*(?:[1-9])?$/.test(tok)) {
    const bare = tok.replace(/^[+\-−]?\d+/, '').replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹1-9]/g, '');
    if (bare.length <= 1) return true;
    if (MATH_RATIO_WORDS.has(bare)) return true;
    // Allow lowercase algebraic products like ab, bc, xy, rh, lbh
    if (bare.length <= 3 && /^[a-z]+$/.test(bare) && !/^(?:or|of|to|in|is|at|by|on|as|no|an|am|pm|vs|eg|ie|sin|cos|tan|cot|sec|log|min|max|hrs|day|yrs|per|for|the|and|not|odd)$/.test(bare)) {
      return true;
    }
    return false;
  }
  return false;
}

function isSlashInsideUrlOrDate(text: string, slashIdx: number): boolean {
  // Skip URLs (http://, https://, www.)
  const before = text.slice(Math.max(0, slashIdx - 40), slashIdx);
  if (/https?:\/\/\S*$|www\.\S*$/.test(before)) return true;
  if (text[slashIdx + 1] === '/' || text[slashIdx - 1] === '/') return true;
  // Skip dates like 26/12/2026 or 12/05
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
  keepOuterParens?: boolean;
}

function extractLeftOperand(text: string, endExclusive: number): { start: number; raw: string; stripped: string; wasGrouped: boolean } | null {
  let e = endExclusive;
  // Trim trailing spaces before '/'
  while (e > 0 && text[e - 1] === ' ') e--;
  if (e === 0) return null;

  // Case 1: grouped (...) or [...]
  const last = text[e - 1];
  if (last === ')' || last === ']') {
    const open = findMatchingOpen(text, e - 1);
    if (open === -1) return null;
    // Allow optional preceding unary sign (+ / - / −) directly attached
    let start = open;
    if (start > 0 && (text[start - 1] === '−' || text[start - 1] === '+' || text[start - 1] === '-') && (start - 1 === 0 || /[\s=,(:\[]/.test(text[start - 2]))) {
      start--;
      return { start, raw: text.slice(start, e), stripped: text.slice(start, e), wasGrouped: false };
    }
    // Check if it's a function call like n(n−3) or R·t(t−1) or √(...)
    if (open > 0 && /[a-zA-Z0-9·√]/.test(text[open - 1])) {
      let fs = open - 1;
      while (fs > 0 && /[a-zA-Z0-9·√^⁰¹²³⁴⁵⁶⁷⁸⁹_−]/.test(text[fs - 1])) fs--;
      return { start: fs, raw: text.slice(fs, e), stripped: text.slice(fs, e), wasGrouped: false };
    }
    return { start: open, raw: text.slice(open, e), stripped: text.slice(open + 1, e - 1).trim(), wasGrouped: true };
  }

  // Case 2: simple atom (digits, var, CP, x², L, 360°, Σx, etc.)
  let s = e;
  while (s > 0 && /[0-9a-zA-Zπθ°%²³⁴⁵⁶⁷⁸⁹⁰¹⁴⁵⁶⁷⁸⁹\^Σ_.]/.test(text[s - 1])) s--;
  if (s === e) return null;
  let tok = text.slice(s, e);
  // Keep unary minus/plus attached if preceded by delimiter
  if (s > 0 && (text[s - 1] === '−' || text[s - 1] === '+') && (s - 1 === 0 || /[\s=,(:\[]/.test(text[s - 2]))) {
    tok = text[s - 1] + tok;
    s--;
  }
  return { start: s, raw: tok, stripped: tok, wasGrouped: false };
}

function extractRightOperand(text: string, startInclusive: number): { end: number; raw: string; stripped: string; wasGrouped: boolean } | null {
  let s = startInclusive;
  // Trim leading spaces after '/'
  while (s < text.length && text[s] === ' ') s++;
  if (s >= text.length) return null;

  // Case 1: grouped (...) or [...]
  const first = text[s];
  if (first === '(' || first === '[') {
    const close = findMatchingClose(text, s);
    if (close === -1) return null;
    // Allow trailing power directly attached to denominator e.g. (x+1)²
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

  // Case 2: simple atom
  let e = s;
  while (e < text.length && /[0-9a-zA-Zπθ°%²³⁴⁵⁶⁷⁸⁹⁰¹⁴⁵⁶⁷⁸⁹\^Σ_.]/.test(text[e])) e++;
  // Trim trailing sentence dot like "18/5."
  while (e > s && text[e - 1] === '.') e--;
  if (e === s) return null;
  const tok = text.slice(s, e);
  return { end: e, raw: tok, stripped: tok, wasGrouped: false };
}

function isInsideRadicalOrLatexFrac(text: string, idx: number): boolean {
  // Check if idx is inside √(...)
  let depth = 0;
  for (let i = idx - 1; i >= 0; i--) {
    const ch = text[i];
    if (ch === ')') depth++;
    else if (ch === '(') {
      if (depth === 0) {
        if (i > 0 && text[i - 1] === '√') return true;
      } else {
        depth--;
      }
    }
  }
  // Check if idx is inside \frac{...}{...}
  const before = text.slice(Math.max(0, idx - 60), idx);
  if (/\\frac\{[^{}]*(?:\{[^{}]*\}[^{}]*)?$/.test(before)) return true;
  if (/\\frac\{[^{}]+\}\{[^{}]*$/.test(before)) return true;
  return false;
}

function findNextFraction(text: string, fromIdx = 0): FractionSpan | null {
  for (let i = fromIdx; i < text.length; i++) {
    if (text[i] !== '/') continue;
    if (isSlashInsideUrlOrDate(text, i)) continue;
    if (isInsideRadicalOrLatexFrac(text, i)) continue;

    // Require consistent spacing around '/': avoid matching accidental prose like "foo / bar"
    const spacedLeft = i > 0 && text[i - 1] === ' ';
    const spacedRight = i + 1 < text.length && text[i + 1] === ' ';
    if (spacedLeft !== spacedRight) continue;

    const left = extractLeftOperand(text, i);
    const right = extractRightOperand(text, i + 1);
    if (!left || !right) continue;

    // Reject prose/unit slashes like "km/h", "54km/h", "Profit/Loss", "and/or"
    const combinedRaw = `${left.raw}/${right.raw}`.replace(/\s+/g, '');
    if (UNIT_PROSE_SLASH_RE.test(combinedRaw)) continue;
    if (!left.wasGrouped && /\d(?:km|cm|mm|m|ft|rs|hr|hrs|min|sec)$/i.test(left.stripped) && /^(?:h|hr|hrs|s|sec|min|kg|g|l|q|day|yr)$/i.test(right.stripped)) {
      continue;
    }
    // Reject a/b/c chains (like dates)
    if (text[right.end] === '/' || (left.start > 0 && text[left.start - 1] === '/')) continue;

    // Decide whether this slash is genuinely mathematical
    const leftOk = left.wasGrouped || /[=+\-−×·√]/.test(left.stripped) || isSimpleMathAtom(left.stripped);
    const rightOk = right.wasGrouped || /[=+\-−×·√]/.test(right.stripped) || isSimpleMathAtom(right.stripped);
    if (!leftOk || !rightOk) continue;

    // Reject ungrouped word/word pairs like "Profit/Loss", "Pole/Man", "Cube/Sphere", "sin/cos"
    if (!left.wasGrouped && !right.wasGrouped) {
      const lWord = left.stripped.replace(/[+\-−]/g, '');
      const rWord = right.stripped.replace(/[+\-−]/g, '');
      const bothPlainAlpha = /^[A-Za-z]+$/.test(lWord) && /^[A-Za-z]+$/.test(rWord);
      if (bothPlainAlpha && (lWord.length > 2 || rWord.length > 2)) {
        if (!MATH_RATIO_WORDS.has(lWord) && !MATH_RATIO_WORDS.has(rWord)) continue;
      }
      // If spaced (" / "), only accept when at least one side is grouped or contains digits/math operators
      if (spacedLeft && !/\d|[+\-−×·√²³]/.test(left.stripped + right.stripped)) {
        if (!(MATH_RATIO_WORDS.has(lWord) && MATH_RATIO_WORDS.has(rWord))) continue;
      }
    }

    // Never turn tiny currency units like "₹/L" into fractions
    if (!left.wasGrouped && /^[₹$]/.test(left.stripped)) continue;

    // Guard against matching across a bare unbalanced paren/comma/semicolon/newline
    if (/\n/.test(left.stripped) || /\n/.test(right.stripped)) continue;
    // Avoid ultra-long English sentences accidentally wrapped in parens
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

function renderAtomTokens(text: string, depth: number): ReactNode {
  if (!text || depth > 5) return text;
  const parts = text.split(ATOM_TOKEN_RE);
  if (parts.length === 1) return text;

  return parts.map((part, idx) => {
    if (!part) return null;

    // \frac{num}{den}
    if (part.startsWith('\\frac{')) {
      const m = part.match(/^\\frac\{([^{}]+)\}\{([^{}]+)\}$/);
      if (m) {
        return (
          <span key={idx} className="math-frac">
            <span className="math-frac-num">{renderInlineNodes(m[1], depth + 1)}</span>
            <span className="math-frac-den">{renderInlineNodes(m[2], depth + 1)}</span>
          </span>
        );
      }
    }

    // √(...) or √term with crisp textbook overline vinculum
    if (part.startsWith('√')) {
      const body = part.slice(1);
      const inner = body.startsWith('(') && body.endsWith(')') ? body.slice(1, -1) : body;
      return (
        <span key={idx} className="math-radical">
          <span className="math-radical-sign" aria-hidden="true">√</span>
          <span className="math-radical-body">{renderInlineNodes(inner, depth + 1)}</span>
        </span>
      );
    }

    // Superscript ^...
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

    // Explicit subscript _{...}
    if (part.startsWith('_{') && part.endsWith('}')) {
      return (
        <sub key={idx} className="math-sub">
          {renderInlineNodes(part.slice(2, -1), depth + 1)}
        </sub>
      );
    }

    // Label subscript like R_avg, Speed_B, T_1
    const underMatch = part.match(/^([A-Za-z]{1,6})_([A-Za-z0-9]{1,4})$/);
    if (underMatch && SUB_WORD_VARS.has(underMatch[1])) {
      return (
        <span key={idx} className="math-var-sub">
          {underMatch[1]}
          <sub className="math-sub">{underMatch[2]}</sub>
        </span>
      );
    }

    // Unicode subscripts ₀–₉ rendered with consistent baseline math styling
    if (/^[₀₁₂₃₄₅₆₇₈₉]+$/.test(part)) {
      const digits = part.replace(/[₀₁₂₃₄₅₆₇₈₉]/g, (ch) => String('₀₁₂₃₄₅₆₇₈₉'.indexOf(ch)));
      return (
        <sub key={idx} className="math-sub">
          {digits}
        </sub>
      );
    }

    // Math variable + single digit subscript (e.g. x1 -> x₁, CP1 -> CP₁)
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

function findNextNestedRadical(text: string, fromIdx = 0): { start: number; end: number; inner: string } | null {
  for (let i = fromIdx; i < text.length - 1; i++) {
    if (text[i] === '√' && text[i + 1] === '(') {
      const close = findMatchingClose(text, i + 1);
      if (close !== -1) {
        return { start: i, end: close + 1, inner: text.slice(i + 2, close) };
      }
    }
  }
  return null;
}

function renderInlineNodes(text: string, depth = 0): ReactNode {
  if (!text || depth > 7) return text;

  const nodes: ReactNode[] = [];
  let cursor = 0;
  let keyCounter = 0;

  while (cursor < text.length) {
    const span = findNextFraction(text, cursor);
    const rad = findNextNestedRadical(text, cursor);

    // Handle whichever comes first: balanced nested √(...) OR stacked fraction
    if (rad && (!span || rad.start < span.start)) {
      if (rad.start > cursor) {
        nodes.push(<span key={`t-${keyCounter++}`}>{renderAtomTokens(text.slice(cursor, rad.start), depth + 1)}</span>);
      }
      nodes.push(
        <span key={`r-${keyCounter++}`} className="math-radical">
          <span className="math-radical-sign" aria-hidden="true">√</span>
          <span className="math-radical-body">{renderInlineNodes(rad.inner, depth + 1)}</span>
        </span>
      );
      cursor = rad.end;
      continue;
    }

    if (!span) {
      nodes.push(<span key={`t-${keyCounter++}`}>{renderAtomTokens(text.slice(cursor), depth + 1)}</span>);
      break;
    }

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

  return nodes.length === 1 ? nodes[0] : nodes;
}

/**
 * Safe React renderer for SSC CGL math equations, stacked textbook fractions,
 * radicals with vinculum bar, powers, and subscripts.
 * Zero dangerouslySetInnerHTML — readable across Dark, Paper, and Sepia themes.
 */
export function renderMathText(input?: string | null): ReactNode {
  if (!input) return null;
  const text = normalizeMathSymbols(String(input));
  return renderInlineNodes(text, 0);
}
