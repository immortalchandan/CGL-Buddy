/**
 * Converts Unicode math, LaTeX ($...$), and currency symbols to crisp printable
 * ASCII equivalents so jsPDF's built-in Helvetica font never prints raw markup
 * or blank holes.
 */
function expandLatexFracs(input: string): string {
  let out = input;
  for (let pass = 0; pass < 4; pass++) {
    const next = out.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '($1)/($2)');
    if (next === out) break;
    out = next;
  }
  return out;
}

function expandLatexSqrts(input: string): string {
  let out = input;
  for (let pass = 0; pass < 3; pass++) {
    const next = out
      .replace(/\\sqrt\[3\]\{([^{}]+)\}/g, 'cbrt($1)')
      .replace(/\\sqrt\[([^\]]+)\]\{([^{}]+)\}/g, 'root_$1($2)')
      .replace(/\\sqrt\{([^{}]+)\}/g, 'sqrt($1)');
    if (next === out) break;
    out = next;
  }
  return out;
}

export function pdfSafe(raw: string): string {
  let s = String(raw ?? '');
  // Strip paired $...$ math delimiters while preserving quoted '$', spaced operator ' $ ', and currency prose ($5000 ... $18)
  s = s.replace(/(?<!['"])\$(?!['"\s])([^$\n]+?)(?<!['"\s])\$(?!['"])/g, (full, inner: string) => {
    const isCurrency =
      /^\d/.test(inner) &&
      /\b(?:each|the|and|for|sold|sells|price|prices|article|articles|profit|loss|was|were|is|are|between|cost|what|had|increased|by|discount|face|value)\b/i.test(
        inner
      );
    return isCurrency ? full : inner;
  });
  // Replace operators that may abut \text{...} before stripping \text{}
  s = s
    .replace(/\\cdot(?![A-Za-z])/g, ' * ')
    .replace(/\\times(?![A-Za-z])/g, 'x')
    .replace(/\\div(?![A-Za-z])/g, '/')
    .replace(/\\pm(?![A-Za-z])/g, '+/-')
    .replace(/\\text\{([^{}]*)\}/g, '$1')
    .replace(/\\mathrm\{([^{}]*)\}/g, '$1')
    .replace(/\\mathbf\{([^{}]*)\}/g, '$1')
    .replace(/\\triangle(?![A-Za-z])/g, 'tri ');
  // Iteratively expand nested \sqrt and \frac so \frac{1}{\sqrt{3}} and \frac{\text{Area}(\triangle ADE)}{...} resolve cleanly
  for (let pass = 0; pass < 5; pass++) {
    const next = expandLatexFracs(expandLatexSqrts(s));
    if (next === s) break;
    s = next;
  }
  return s
    .replace(/\\%/g, '%')
    .replace(/\\leftrightarrow(?![A-Za-z])/g, '<->')
    .replace(/\\implies(?![A-Za-z])/g, '=>')
    .replace(/\\iff(?![A-Za-z])/g, '<=>')
    .replace(/\\to(?![A-Za-z])|\\rightarrow(?![A-Za-z])/g, '->')
    .replace(/\\leftarrow(?![A-Za-z])/g, '<-')
    .replace(/\\(cosec|csc|sec|cot|tan|cos|sin)(?![A-Za-z])\s*/g, '$1 ')
    .replace(/\\mathbb\{([^{}]*)\}/g, '$1')
    .replace(/\\setminus(?![A-Za-z])/g, ' \\ ')
    .replace(/\\aleph(?![A-Za-z])/g, 'aleph')
    .replace(/\\binom\{([^{}]+)\}\{([^{}]+)\}/g, 'C($1, $2)')
    .replace(/\\lfloor(?![A-Za-z])/g, 'floor(')
    .replace(/\\rfloor(?![A-Za-z])/g, ')')
    .replace(/\\mu(?![A-Za-z])/g, 'mu')
    .replace(/\\lceil(?![A-Za-z])/g, 'ceil(')
    .replace(/\\rceil(?![A-Za-z])/g, ')')
    .replace(/\\Sigma(?![A-Za-z])/g, 'sum ')
    .replace(/\\left(?![A-Za-z])\s*/g, '')
    .replace(/\\right(?![A-Za-z])\s*/g, '')
    .replace(/\\pmod\{([^{}]*)\}/g, ' (mod $1)')
    .replace(/\\pmod\s+([0-9a-zA-Z]+)/g, ' (mod $1)')
    .replace(/\\bmod(?![A-Za-z])/g, ' mod ')
    .replace(/\\ge(?![A-Za-z])|\\geq(?![A-Za-z])/g, '>=')
    .replace(/\\le(?![A-Za-z])|\\leq(?![A-Za-z])/g, '<=')
    .replace(/\\neq(?![A-Za-z])|\\ne(?![A-Za-z])/g, '!=')
    .replace(/\\approx(?![A-Za-z])/g, '~')
    .replace(/\\equiv(?![A-Za-z])/g, '=')
    .replace(/\\propto(?![A-Za-z])/g, ' prop to ')
    .replace(/\\parallel(?![A-Za-z])/g, '||')
    .replace(/\\perp(?![A-Za-z])/g, ' perp ')
    .replace(/\\sim(?![A-Za-z])/g, '~')
    .replace(/\\cong(?![A-Za-z])/g, '~=')
    .replace(/\\Delta(?![A-Za-z])/g, 'Delta ')
    .replace(/\\delta(?![A-Za-z])/g, 'delta ')
    .replace(/\\angle(?![A-Za-z])/g, 'angle ')
    .replace(/\\degree(?![A-Za-z])|\^\s*\\circ|\^\{\\circ\}|\\circ(?![A-Za-z])/g, ' deg')
    .replace(/\\cap(?![A-Za-z])/g, ' n ')
    .replace(/\\cup(?![A-Za-z])/g, ' U ')
    .replace(/\\in(?![A-Za-z])/g, ' in ')
    .replace(/\\subset(?![A-Za-z])/g, ' subset ')
    .replace(/\\pi(?![A-Za-z])/g, 'pi')
    .replace(/\\theta(?![A-Za-z])/g, 'theta')
    .replace(/\\alpha(?![A-Za-z])/g, 'alpha')
    .replace(/\\beta(?![A-Za-z])/g, 'beta')
    .replace(/\\gamma(?![A-Za-z])/g, 'gamma')
    .replace(/\\phi(?![A-Za-z])/g, 'phi')
    .replace(/\\varepsilon(?![A-Za-z])|\\epsilon(?![A-Za-z])/g, 'eps')
    .replace(/\\star(?![A-Za-z])/g, '*')
    .replace(/\\sin\b/g, 'sin')
    .replace(/\\cos\b/g, 'cos')
    .replace(/\\tan\b/g, 'tan')
    .replace(/\\cot\b/g, 'cot')
    .replace(/\\sec\b/g, 'sec')
    .replace(/\\csc\b/g, 'cosec')
    .replace(/\\gcd\b/g, 'gcd')
    .replace(/\\min\b/g, 'min')
    .replace(/\\log\b/g, 'log')
    .replace(/\\,/g, ' ')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/₹/g, 'Rs. ')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/…/g, '...')
    .replace(/•/g, '-')
    .replace(/×/g, 'x')
    .replace(/÷/g, '/')
    .replace(/−|–|—/g, '-')
    .replace(/·/g, ' * ')
    .replace(/→|⇒/g, '->')
    .replace(/↔/g, '<->')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/≠/g, '!=')
    .replace(/≡/g, '=')
    .replace(/≈/g, '~')
    .replace(/∝/g, ' prop to ')
    .replace(/∥/g, '||')
    .replace(/∼/g, '~')
    .replace(/√/g, 'sqrt')
    .replace(/∛/g, 'cbrt')
    .replace(/∜/g, '4thrt')
    .replace(/⊥/g, ' perp ')
    .replace(/≅/g, '~=')
    .replace(/∞/g, 'inf')
    .replace(/π/g, 'pi')
    .replace(/θ/g, 'theta')
    .replace(/α/g, 'alpha')
    .replace(/β/g, 'beta')
    .replace(/φ/g, 'phi')
    .replace(/∠/g, 'angle ')
    .replace(/△|Δ/g, 'tri ')
    .replace(/Σ/g, 'sum ')
    .replace(/∪/g, ' U ')
    .replace(/∩/g, ' n ')
    .replace(/∈/g, ' in ')
    .replace(/∅/g, 'empty')
    .replace(/⊂/g, ' subset ')
    .replace(/±/g, '+/-')
    .replace(/°/g, ' deg')
    .replace(/⁰/g, '^0')
    .replace(/¹/g, '^1')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/⁴/g, '^4')
    .replace(/⁵/g, '^5')
    .replace(/⁶/g, '^6')
    .replace(/⁷/g, '^7')
    .replace(/⁸/g, '^8')
    .replace(/⁹/g, '^9')
    .replace(/ⁿ/g, '^n')
    .replace(/₀/g, '0')
    .replace(/₁/g, '1')
    .replace(/₂/g, '2')
    .replace(/₃/g, '3')
    .replace(/₄/g, '4')
    .replace(/₅/g, '5')
    .replace(/₆/g, '6')
    .replace(/₇/g, '7')
    .replace(/₈/g, '8')
    .replace(/₉/g, '9')
    .replace(/½/g, '1/2')
    .replace(/⅓/g, '1/3')
    .replace(/⅔/g, '2/3')
    .replace(/¼/g, '1/4')
    .replace(/¾/g, '3/4')
    .replace(/⅕/g, '1/5')
    .replace(/⅙/g, '1/6')
    .replace(/⅛/g, '1/8')
    .replace(/⅔/g, '2/3')
    .replace(/¼/g, '1/4')
    .replace(/¾/g, '3/4')
    .replace(/⌊/g, 'floor(')
    .replace(/⌋/g, ')')
    .replace(/[^\x09\x0A\x0D\x20-\x7E]/g, ' ');
}
