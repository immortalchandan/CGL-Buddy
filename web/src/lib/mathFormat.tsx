import { type ReactNode } from 'react';

const SUB_VARS = new Set([
  'CP', 'SP', 'MP',
  'x', 'y', 't', 'S', 'D', 'L', 'P', 'R', 'M', 'W', 'd', 'n', 'a', 'b', 'c', 'r', 'h', 'm', 's', 'v', 'k', 'A', 'B', 'C',
]);

const NON_MATH_SUB_PREFIX_RE =
  /\b(?:vitamin|vit\.?|cell|layer|module|section|tier|option|part|stage|phase|group|series|type|sheet|column|row|form|class|grade|level|formula)\s+$/i;

// Combined tokenizer matching:
// 1. \frac{num}{den}
// 2. √(...) with up to 1 nested paren group, or √ followed by number/single var
// 3. Explicit ^{...}, ^((...)), ^(...), or ^<exponent token>
// 4. Explicit _{...}
// 5. Math variable + single digit subscript (e.g. x1, y2, S1, CP1, SP2, M1, D1, W1, t1, r1, L2)
const MATH_TOKEN_RE =
  /(\\frac\{[^{}]+\}\{[^{}]+\}|√\((?:[^()]*|\([^()]*\))+\)|√[0-9a-zA-Zπθ]+|\^\{[^{}]+\}|\^\(\((?:[^()]*|\([^()]*\))*\)\)|\^\([^()]+\)|\^[0-9a-zA-Zφ+-]+|_\{[^{}]+\}|[₀₁₂₃₄₅₆₇₈₉]+|\b(?:CP|SP|MP|[xytSDLPRMWdnabcrhmsvkABC])(?=[1-9]\b)[1-9]\b)/g;

/**
 * Normalizes plain-text ASCII math notations into clean Unicode exam symbols
 * without mutating prose, punctuation, or URLs.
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
    .replace(/\bsqrt\(([^)]+)\)/gi, '√($1)');
}

function renderInlineNodes(text: string, depth = 0): ReactNode {
  if (!text || depth > 3) return text;
  const parts = text.split(MATH_TOKEN_RE);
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
    // Skip prose tokens like "Vitamin B1", "Cell A1", or "Layer L2".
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

/**
 * Safe React renderer for SSC CGL math equations, radicals, powers, subscripts, and fractions.
 * Zero dangerouslySetInnerHTML — returns pure React elements readable across Dark, Paper, and Sepia themes.
 */
export function renderMathText(input?: string | null): ReactNode {
  if (!input) return null;
  const text = normalizeMathSymbols(String(input));
  return renderInlineNodes(text, 0);
}
