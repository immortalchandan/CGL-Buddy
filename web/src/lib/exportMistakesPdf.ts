import { getIstDateStr, type ShadowEntry } from '@/lib/types';
import { pdfSafe } from '@/lib/pdfSafe';

export async function exportMistakesRevisionPdf(
  shadows: ShadowEntry[],
  notes: Record<string, string>,
  candidateName: string
): Promise<string> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 36;
  const bottomLimit = pageH - 46;
  const maxW = pageW - margin * 2;
  let y = margin;

  const dateStr = getIstDateStr();
  const filename = `CGL_Buddy_Mistake_Revision_Sheet_${dateStr}.pdf`;

  const ensureSpace = (need: number) => {
    if (y + need > bottomLimit) {
      doc.addPage();
      y = margin;
    }
  };

  const drawLines = (
    lines: string[],
    x: number,
    lineH: number,
    opts: { font: 'normal' | 'bold'; size: number; color: [number, number, number] }
  ) => {
    doc.setFont('helvetica', opts.font);
    doc.setFontSize(opts.size);
    doc.setTextColor(opts.color[0], opts.color[1], opts.color[2]);
    for (const ln of lines) {
      ensureSpace(lineH);
      doc.text(ln, x, y);
      y += lineH;
    }
  };

  doc.setFillColor(17, 24, 39);
  doc.roundedRect(margin, y, maxW, 56, 8, 8, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('CGL-Buddy  |  Mistake Revision Sheet', margin + 16, y + 24);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(203, 213, 225);
  doc.text(
    pdfSafe(`Candidate: ${candidateName || 'Aspirant'}  |  Date: ${dateStr}  |  Total Saved: ${shadows.length}`),
    margin + 16,
    y + 42
  );
  y += 72;

  const groups: ReadonlyArray<[string, ShadowEntry[]]> = [
    ['Formula', shadows.filter((s) => s.mistakeTag === 'Formula')],
    ['Concept', shadows.filter((s) => s.mistakeTag === 'Concept')],
    ['Silly', shadows.filter((s) => s.mistakeTag === 'Silly')],
    ['Time', shadows.filter((s) => s.mistakeTag === 'Time')],
    ['General / Untagged', shadows.filter((s) => !s.mistakeTag)],
  ];

  const contentX = margin + 6;
  const contentW = maxW - 12;

  for (const [label, list] of groups) {
    if (!list.length) continue;
    ensureSpace(34);
    doc.setFillColor(238, 242, 255);
    doc.rect(margin, y, maxW, 20, 'F');
    doc.setTextColor(67, 56, 202);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text(`${label} (${list.length})`, margin + 8, y + 13);
    y += 28;

    list.forEach((s, i) => {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.6);
      const sub = s.subTopic ? ` - ${s.subTopic}` : '';
      const qLines = doc.splitTextToSize(
        pdfSafe(`${i + 1}. [${s.subject || 'Quant'} - ${s.pattern || 'Practice'}${sub}] ${s.q || ''}`),
        contentW
      ) as string[];

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      const ansTxt = Array.isArray(s.opts) && s.ans !== undefined ? s.opts[s.ans] ?? '' : '';
      const ansLines = doc.splitTextToSize(
        pdfSafe(`Answer: ${ansTxt}  (${s.fixStreak ?? 0}/2 cleared)`),
        contentW
      ) as string[];

      const note = notes[s.id];
      const noteLines = note
        ? (doc.splitTextToSize(pdfSafe(`My Note: ${note}`), contentW) as string[])
        : [];

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.9);
      const solLines = s.sol ? (doc.splitTextToSize(pdfSafe(s.sol), contentW) as string[]) : [];
      const shortcutLines = s.shortcut
        ? (doc.splitTextToSize(pdfSafe(`Shortcut: ${s.shortcut}`), contentW) as string[])
        : [];

      ensureSpace(16 + Math.min(qLines.length, 2) * 10.5 + 10);
      drawLines(qLines, contentX, 10.5, { font: 'bold', size: 8.6, color: [17, 24, 39] });
      y += 1.5;
      drawLines(ansLines, contentX, 10, { font: 'bold', size: 8.2, color: [5, 150, 105] });
      if (noteLines.length) {
        y += 1.5;
        drawLines(noteLines, contentX, 10, { font: 'bold', size: 8, color: [79, 70, 229] });
      }
      if (solLines.length) {
        y += 1.5;
        drawLines(solLines, contentX, 9.6, { font: 'normal', size: 7.9, color: [71, 85, 105] });
      }
      if (shortcutLines.length) {
        y += 1;
        drawLines(shortcutLines, contentX, 9.6, { font: 'bold', size: 7.8, color: [4, 120, 87] });
      }
      y += 5;
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, y, margin + maxW, y);
      y += 9;
    });
  }

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageH - 30, margin + maxW, pageH - 30);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(148, 163, 184);
    doc.text('CGL-Buddy  |  Mistake Revision Sheet', margin, pageH - 18);
    doc.text(`Page ${p} of ${totalPages}`, margin + maxW, pageH - 18, { align: 'right' });
  }

  doc.save(filename);
  return filename;
}
