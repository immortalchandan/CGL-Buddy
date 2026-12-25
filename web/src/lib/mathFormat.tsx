import { type ReactNode } from 'react';

const SUP_TOKEN_RE = /(\^\{[^}]+\}|\^\([+-]?\d+\)|\^\d+|[₀₁₂₃₄₅₆₇₈₉])/g;

/**
 * Safe React renderer for light inline math notation in SSC PYQs (no dangerouslySetInnerHTML).
 * Converts `x^2`, `10^3`, `a^(n+1)`, `x^{2}` into crisp <sup> tags and keeps `√`, `π`, `θ`, `×`, `÷`, `≤`, `≥` intact.
 */
export function renderMathText(input?: string | null): ReactNode {
  if (!input) return null;
  // Normalize common plain-text math tokens cleanly before rendering superscripts
  const text = String(input)
    .replace(/\bpi\b/g, 'π')
    .replace(/<=/g, '≤')
    .replace(/>=/g, '≥')
    .replace(/!=/g, '≠')
    .replace(/\bsqrt\(([^)]+)\)/gi, '√($1)');

  if (!text.includes('^')) return text;

  const parts = text.split(SUP_TOKEN_RE);
  return parts.map((part, idx) => {
    if (!part) return null;
    if (part.startsWith('^')) {
      let exp = part.slice(1);
      if (exp.startsWith('{') && exp.endsWith('}')) exp = exp.slice(1, -1);
      else if (exp.startsWith('(') && exp.endsWith(')')) exp = exp.slice(1, -1);
      return (
        <sup key={idx} className="text-[0.72em] leading-none">
          {exp}
        </sup>
      );
    }
    return part;
  });
}
