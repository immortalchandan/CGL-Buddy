import type { BuiltMockPaper } from '@/lib/mockBuilder';
import { pdfSafe } from '@/lib/pdfSafe';
import { getIstDateStr } from '@/lib/types';

const OPT_LABELS = ['A', 'B', 'C', 'D', 'E'];

/**
 * Exports today's Daily Cumulative Challenge as a print-safe, zero-cropping A4 PDF:
 * - Page 1..N: Clean question paper (no spoilers, numbered Q1..Q25, 2-col or 1-col options)
 * - Final section (fresh page): Compact Answer Key grid + detailed solutions
 * - Footers with Page X of Y on every page
 */
export async function exportArenaChallengePdf(
  paper: BuiltMockPaper & { canonicalChapters?: string[]; weekId?: string },
  dateStr = getIstDateStr()
): Promise<string> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth(); // 595.28
  const pageH = doc.internal.pageSize.getHeight(); // 841.89
  const margin = 34;
  const bottomLimit = pageH - 44;
  const maxW = pageW - margin * 2; // 527.28
  let y = margin;

  const questions = paper.sections.flatMap((s) => s.questions);
  const mins = paper.sections.reduce((s, x) => s + (Number(x.mins) || 0), 0) || 18;
  const chaptersText =
    paper.canonicalChapters && paper.canonicalChapters.length > 0
      ? paper.canonicalChapters.join(', ')
      : 'Completed Quant Chapters';
  const chCount = paper.canonicalChapters?.length ?? 0;
  const filename = `CGL_Buddy_Daily_Challenge_${dateStr}_${chCount || questions.length}CH.pdf`;

  const ensureSpace = (need: number) => {
    if (y + need > bottomLimit) {
      doc.addPage();
      y = margin;
    }
  };

  // --- Header Banner (dynamic height) ---
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  const titleLines = doc.splitTextToSize(
    pdfSafe(`CGL-Buddy Daily Challenge (${dateStr})`),
    maxW - 28
  ) as string[];
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const subLines = doc.splitTextToSize(
    pdfSafe(
      `Chapters: ${chaptersText}  |  ${questions.length} Qs  |  ${mins} min  |  +${paper.pos} / -${paper.neg}  |  Max ${paper.maxScore}`
    ),
    maxW - 28
  ) as string[];
  const bannerH = 20 + titleLines.length * 17 + 4 + subLines.length * 11 + 10;

  doc.setFillColor(17, 24, 39);
  doc.roundedRect(margin, y, maxW, bannerH, 8, 8, 'F');
  let hy = y + 22;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(255, 255, 255);
  for (const tl of titleLines) {
    doc.text(tl, margin + 14, hy);
    hy += 17;
  }
  hy += 2;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  for (const sl of subLines) {
    doc.text(sl, margin + 14, hy);
    hy += 11;
  }
  y += bannerH + 14;

  // Instructions bar
  doc.setFillColor(241, 245, 249);
  doc.roundedRect(margin, y, maxW, 20, 4, 4, 'F');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(71, 85, 105);
  doc.text(
    pdfSafe('Same shared questions for all aspirants with these completed chapters. Answer Key & Solutions start at the end.'),
    margin + 10,
    y + 13
  );
  y += 30;

  // --- Questions Section (no spoilers!) ---
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    const tagText = pdfSafe(
      `${q.topic || 'Quant'}${q.subTopic ? ` | ${q.subTopic}` : ''}`
    );

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.2);
    const stemLines = doc.splitTextToSize(pdfSafe(`Q${i + 1}. ${q.q}`), maxW - 14) as string[];

    // Choose 2-col options if every option fits cleanly in half-width, else 1-col
    doc.setFontSize(8.6);
    const halfW = (maxW - 24) / 2;
    const fitsTwoCol = q.opts.every(
      (opt, oi) => doc.getTextWidth(pdfSafe(`(${OPT_LABELS[oi] ?? oi + 1}) ${opt}`)) <= halfW - 6
    );
    const optWrapped = q.opts.map((opt, oi) => {
      const text = pdfSafe(`(${OPT_LABELS[oi] ?? oi + 1}) ${opt}`);
      return doc.splitTextToSize(text, fitsTwoCol ? halfW - 4 : maxW - 18) as string[];
    });

    const optBlockH = fitsTwoCol
      ? Math.ceil(q.opts.length / 2) * 13
      : optWrapped.reduce((s, lines) => s + lines.length * 12, 0);

    const cardNeed = 12 + stemLines.length * 12.5 + 5 + optBlockH + 10;
    ensureSpace(Math.min(cardNeed, bottomLimit - margin));

    // Tiny topic eyebrow
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(79, 70, 229);
    const tagLines = doc.splitTextToSize(tagText, maxW - 12) as string[];
    ensureSpace(10);
    doc.text(tagLines[0], margin + 2, y);
    y += 11;

    // Stem lines
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.2);
    doc.setTextColor(15, 23, 42);
    for (const ln of stemLines) {
      ensureSpace(12.5);
      doc.text(ln, margin + 2, y);
      y += 12.5;
    }
    y += 3;

    // Options
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.6);
    doc.setTextColor(51, 65, 85);
    if (fitsTwoCol) {
      for (let r = 0; r < q.opts.length; r += 2) {
        ensureSpace(13);
        doc.text(optWrapped[r][0], margin + 12, y);
        if (optWrapped[r + 1]) {
          doc.text(optWrapped[r + 1][0], margin + 12 + halfW + 6, y);
        }
        y += 13;
      }
    } else {
      for (const lines of optWrapped) {
        for (const ln of lines) {
          ensureSpace(12);
          doc.text(ln, margin + 12, y);
          y += 12;
        }
      }
    }

    // Divider line
    y += 4;
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y, margin + maxW, y);
    y += 10;
  }

  // --- Fresh Page: Answer Key Grid + Detailed Solutions ---
  doc.addPage();
  y = margin;

  doc.setFillColor(17, 24, 39);
  doc.roundedRect(margin, y, maxW, 30, 6, 6, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(255, 255, 255);
  doc.text(pdfSafe(`Answer Key & Solutions - Daily Challenge (${dateStr})`), margin + 12, y + 19);
  y += 42;

  // Compact 5-column Answer Key grid
  const cols = 5;
  const cellW = maxW / cols;
  const keyRows = Math.ceil(questions.length / cols);
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, maxW, keyRows * 18 + 8, 4, 4, 'FD');
  doc.setFontSize(8.2);
  for (let i = 0; i < questions.length; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const cx = margin + col * cellW + 10;
    const cy = y + 16 + row * 18;
    const ansChar = OPT_LABELS[questions[i].ans] ?? String(questions[i].ans + 1);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(`Q${i + 1}:`, cx, cy);
    doc.setTextColor(5, 150, 105);
    doc.text(ansChar, cx + 26, cy);
  }
  y += keyRows * 18 + 20;

  // Detailed Solutions (tight balanced spacing so 25 Qs fit cleanly across 2 pages)
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    const ansChar = OPT_LABELS[q.ans] ?? String(q.ans + 1);
    const ansText = pdfSafe(q.opts[q.ans] ?? '');
    const solText = pdfSafe(q.sol || q.shortcut || 'Check standard method.');
    const scText = q.shortcut ? pdfSafe(`Shortcut: ${q.shortcut}`) : '';

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    const headerLines = doc.splitTextToSize(
      pdfSafe(`Q${i + 1}. Ans (${ansChar}): ${ansText}`),
      maxW - 8
    ) as string[];
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.7);
    const solLines = doc.splitTextToSize(solText, maxW - 14) as string[];
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    const scLines = scText ? (doc.splitTextToSize(scText, maxW - 14) as string[]) : [];

    ensureSpace(headerLines.length * 10 + solLines.length * 9.6 + scLines.length * 9.4 + 8);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(5, 150, 105);
    for (const hl of headerLines) {
      ensureSpace(10);
      doc.text(hl, margin + 2, y);
      y += 10;
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.7);
    doc.setTextColor(51, 65, 85);
    for (const ln of solLines) {
      ensureSpace(9.6);
      doc.text(ln, margin + 8, y);
      y += 9.6;
    }
    if (scLines.length > 0) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(79, 70, 229);
      for (const ln of scLines) {
        ensureSpace(9.4);
        doc.text(ln, margin + 8, y);
        y += 9.4;
      }
    }
    y += 3;
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y, margin + maxW, y);
    y += 6;
  }

  // Page X of Y footers
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      pdfSafe(`CGL-Buddy | Daily Cumulative Challenge | ${dateStr}`),
      margin,
      pageH - 18
    );
    doc.text(`Page ${p} of ${totalPages}`, pageW - margin, pageH - 18, { align: 'right' });
  }

  doc.save(filename);
  return filename;
}
