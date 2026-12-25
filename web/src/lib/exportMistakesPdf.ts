import { getIstDateStr, type ShadowEntry } from '@/lib/types';

function pdfSafe(raw: string): string {
  return String(raw ?? '')
    .replace(/₹/g, 'Rs. ')
    .replace(/×/g, 'x')
    .replace(/÷/g, '/')
    .replace(/−|–|—/g, '-')
    .replace(/→|⇒/g, '->')
    .replace(/↔/g, '<->')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/≠/g, '!=')
    .replace(/√/g, 'sqrt')
    .replace(/π/g, 'pi')
    .replace(/θ/g, 'theta')
    .replace(/∠/g, 'angle ')
    .replace(/△/g, 'tri ')
    .replace(/°/g, ' deg')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/[^\x09\x0A\x0D\x20-\x7E]/g, ' ');
}

export async function exportMistakesRevisionPdf(
  shadows: ShadowEntry[],
  notes: Record<string, string>,
  candidateName: string
): Promise<string> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 40;
  const maxW = pageW - margin * 2;
  let y = margin;

  const dateStr = getIstDateStr();
  const filename = `CGL_Buddy_Mistake_Revision_Sheet_${dateStr}.pdf`;

  const ensureSpace = (need: number) => {
    if (y + need > pageH - margin) {
      doc.addPage();
      y = margin;
    }
  };

  doc.setFillColor(17, 24, 39);
  doc.roundedRect(margin, y, maxW, 56, 8, 8, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('CGL-Buddy · Mistake Revision Sheet', margin + 16, y + 24);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  doc.text(pdfSafe(`Candidate: ${candidateName || 'Aspirant'}  |  Date: ${dateStr}  |  Total Saved: ${shadows.length}`), margin + 16, y + 42);
  y += 74;

  const groups: ReadonlyArray<[string, ShadowEntry[]]> = [
    ['Formula', shadows.filter((s) => s.mistakeTag === 'Formula')],
    ['Concept', shadows.filter((s) => s.mistakeTag === 'Concept')],
    ['Silly', shadows.filter((s) => s.mistakeTag === 'Silly')],
    ['Time', shadows.filter((s) => s.mistakeTag === 'Time')],
    ['General / Untagged', shadows.filter((s) => !s.mistakeTag)],
  ];

  for (const [label, list] of groups) {
    if (!list.length) continue;
    ensureSpace(32);
    doc.setFillColor(238, 242, 255);
    doc.rect(margin, y, maxW, 20, 'F');
    doc.setTextColor(67, 56, 202);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text(`${label} (${list.length})`, margin + 8, y + 13);
    y += 28;

    list.forEach((s, i) => {
      const qLines = doc.splitTextToSize(pdfSafe(`${i + 1}. [${s.subject || 'Quant'} - ${s.pattern || 'Practice'}] ${s.q || ''}`), maxW - 8);
      const ansTxt = Array.isArray(s.opts) && s.ans !== undefined ? s.opts[s.ans] ?? '' : '';
      const ansLines = doc.splitTextToSize(pdfSafe(`Answer: ${ansTxt}  (${s.fixStreak ?? 0}/2 cleared)`), maxW - 8);
      const note = notes[s.id];
      const noteLines = note ? doc.splitTextToSize(pdfSafe(`My Note: ${note}`), maxW - 8) : [];
      const solLines = s.sol ? doc.splitTextToSize(pdfSafe(s.sol), maxW - 8) : [];

      ensureSpace(Math.min(120, 20 + qLines.length * 10.5 + ansLines.length * 10));
      doc.setTextColor(17, 24, 39);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.8);
      doc.text(qLines, margin + 4, y);
      y += qLines.length * 10.5 + 2;

      doc.setTextColor(5, 150, 105);
      doc.setFontSize(8.2);
      doc.text(ansLines, margin + 4, y);
      y += ansLines.length * 10 + 2;

      if (noteLines.length) {
        doc.setTextColor(79, 70, 229);
        doc.setFont('helvetica', 'bold');
        doc.text(noteLines, margin + 4, y);
        y += noteLines.length * 10 + 2;
      }

      if (solLines.length) {
        doc.setTextColor(71, 85, 105);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.8);
        for (const sl of solLines) {
          ensureSpace(11);
          doc.text(sl, margin + 4, y);
          y += 9.5;
        }
      }
      y += 6;
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, y, margin + maxW, y);
      y += 10;
    });
  }

  doc.save(filename);
  return filename;
}
