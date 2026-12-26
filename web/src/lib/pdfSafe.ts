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
  // Strip paired $...$ math delimiters while preserving quoted '$' and spaced operator ' $ '
  s = s.replace(/(?<!['"])\$(?!['"\s])([^$\n]+?)(?<!['"\s])\$(?!['"])/g, '$1');
  s = expandLatexFracs(s);
  s = expandLatexSqrts(s);
  return s
    .replace(/\\%/g, '%')
    .replace(/\\leftrightarrow\b/g, '<->')
    .replace(/\\implies\b/g, '=>')
    .replace(/\\iff\b/g, '<=>')
    .replace(/\\to\b|\\rightarrow\b/g, '->')
    .replace(/\\leftarrow\b/g, '<-')
    .replace(/\\cdot\b/g, ' * ')
    .replace(/\\times\b/g, 'x')
    .replace(/\\div\b/g, '/')
    .replace(/\\pm\b/g, '+/-')
    .replace(/\\mathbb\{([^{}]*)\}/g, '$1')
    .replace(/\\setminus\b/g, ' \\ ')
    .replace(/\\aleph(?![A-Za-z])/g, 'aleph')
    .replace(/\\binom\{([^{}]+)\}\{([^{}]+)\}/g, 'C($1, $2)')
    .replace(/\\lfloor(?![A-Za-z])/g, 'floor(')
    .replace(/\\rfloor(?![A-Za-z])/g, ')')
    .replace(/\\mu(?![A-Za-z])/g, 'mu')
    .replace(/\\lceil(?![A-Za-z])/g, 'ceil(')
    .replace(/\\rceil(?![A-Za-z])/g, ')')
    .replace(/\\Sigma(?![A-Za-z])/g, 'sum ')
    .replace(/\\text\{([^{}]*)\}/g, '$1')
    .replace(/\\mathrm\{([^{}]*)\}/g, '$1')
    .replace(/\\mathbf\{([^{}]*)\}/g, '$1')
    .replace(/\\left(?![A-Za-z])\s*/g, '')
    .replace(/\\right(?![A-Za-z])\s*/g, '')
    .replace(/\\pmod\{([^{}]*)\}/g, ' (mod $1)')
    .replace(/\\pmod\s+([0-9a-zA-Z]+)/g, ' (mod $1)')
    .replace(/\\bmod\b/g, ' mod ')
    .replace(/\\ge\b|\\geq\b/g, '>=')
    .replace(/\\le\b|\\leq\b/g, '<=')
    .replace(/\\neq\b|\\ne\b/g, '!=')
    .replace(/\\approx\b/g, '~')
    .replace(/\\equiv\b/g, '=')
    .replace(/\\propto\b/g, ' prop to ')
    .replace(/\\parallel\b/g, '||')
    .replace(/\\perp\b/g, ' perp ')
    .replace(/\\sim\b/g, '~')
    .replace(/\\cong\b/g, '~=')
    .replace(/\\triangle\b/g, 'tri ')
    .replace(/\\Delta\b/g, 'Delta ')
    .replace(/\\delta\b/g, 'delta ')
    .replace(/\\angle\b/g, 'angle ')
    .replace(/\\degree\b|\^\s*\\circ|\^\{\\circ\}|\\circ\b/g, ' deg')
    .replace(/\\cap\b/g, ' n ')
    .replace(/\\cup\b/g, ' U ')
    .replace(/\\in\b/g, ' in ')
    .replace(/\\subset\b/g, ' subset ')
    .replace(/\\pi\b/g, 'pi')
    .replace(/\\theta\b/g, 'theta')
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
    .replace(/⌊/g, 'floor(')
    .replace(/⌋/g, ')')
    .replace(/[^\x09\x0A\x0D\x20-\x7E]/g, ' ');
}
