import type { CbtFinishedPayload } from '@/components/CbtRunner';
import { computeNormalizedScore } from '@/lib/mockBuilder';
import { pdfSafe } from '@/lib/pdfSafe';
import { getIstDateStr } from '@/lib/types';

function slugName(raw: string): string {
  return raw
    .replace(/[·•:/\\|?*<>"]/g, ' ')
    .replace(/[^a-zA-Z0-9\s_-]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 64);
}

/**
 * Generates a print-safe A4 PDF report with strict per-line wrapping,
 * dynamic box/row heights, proper page-break guards, and page numbering
 * so zero text or card content is ever cropped.
 */
export async function exportMockAnalysisPdf(
  report: CbtFinishedPayload,
  candidateName: string,
  opts?: { onlyWeak?: boolean }
): Promise<string> {
  const onlyWeak = Boolean(opts?.onlyWeak);
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth(); // 595.28pt
  const pageH = doc.internal.pageSize.getHeight(); // 841.89pt
  const margin = 36;
  const bottomLimit = pageH - 46; // reserves space for footer
  const maxW = pageW - margin * 2; // 523.28pt
  let y = margin;

  const dateStr = report.paper.dailyMeta?.date || getIstDateStr();
  const safeScore = report.rawScore.toFixed(1).replace(/\.0$/, '');
  const baseSlug = slugName(report.paper.title) || 'CGL_Mock';
  const datePart = baseSlug.includes(dateStr) ? '' : `_${dateStr}`;
  const modeTag = onlyWeak ? '_WeakQs' : '';
  const filename = `${baseSlug}_${safeScore}of${report.maxScore}${datePart}${modeTag}_Analysis.pdf`;

  const ensureSpace = (needed: number) => {
    if (y + needed > bottomLimit) {
      doc.addPage();
      y = margin;
    }
  };

  const drawWrappedLines = (
    lines: string[],
    x: number,
    lineH: number,
    opts?: { color?: [number, number, number]; font?: 'normal' | 'bold'; size?: number }
  ) => {
    if (opts?.font) doc.setFont('helvetica', opts.font);
    if (opts?.size) doc.setFontSize(opts.size);
    if (opts?.color) doc.setTextColor(opts.color[0], opts.color[1], opts.color[2]);
    for (const ln of lines) {
      ensureSpace(lineH);
      doc.text(ln, x, y);
      y += lineH;
    }
  };

  // --- Header Banner (dynamic height so long titles never clip) ---
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  const titleLines = doc.splitTextToSize(pdfSafe(report.paper.title.replace(/·/g, '|')), maxW - 32) as string[];
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  const metaText = pdfSafe(
    `CGL-Buddy Mock Analysis  |  Candidate: ${candidateName || 'Aspirant'}  |  Date: ${dateStr}  |  Tier: ${report.paper.tier}`
  );
  const metaLines = doc.splitTextToSize(metaText, maxW - 32) as string[];
  const bannerH = 22 + titleLines.length * 18 + 6 + metaLines.length * 12 + 10;

  doc.setFillColor(17, 24, 39);
  doc.roundedRect(margin, y, maxW, bannerH, 8, 8, 'F');
  let hy = y + 24;
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  for (const tl of titleLines) {
    doc.text(tl, margin + 16, hy);
    hy += 18;
  }
  hy += 2;
  doc.setTextColor(203, 213, 225);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  for (const ml of metaLines) {
    doc.text(ml, margin + 16, hy);
    hy += 12;
  }
  y += bannerH + 14;

  // --- Overall KPI Strip (auto-fitted font size, never overflows card border) ---
  const pct = Math.round((Math.max(0, report.rawScore) / Math.max(1, report.maxScore)) * 100);
  const isT2Pdf = report.paper.tier === 'T2';
  const meritRawPdf = isT2Pdf
    ? report.sectionSummaries
        .filter((s) => s.subject !== 'Computer')
        .reduce((acc, s) => acc + (s.correct * report.paper.pos - s.wrong * report.paper.neg), 0)
    : report.rawScore;
  const compSecPdf = isT2Pdf ? report.sectionSummaries.find((s) => s.subject === 'Computer') : null;
  const compMarksPdf = compSecPdf ? compSecPdf.correct * report.paper.pos - compSecPdf.wrong * report.paper.neg : 0;
  const kpis: Array<[string, string]> = isT2Pdf
    ? [
        ['Total Score', `${report.rawScore.toFixed(1)}/${report.maxScore} (${pct}%)`],
        ['Paper-I Merit', `${meritRawPdf.toFixed(1)}/390`],
        ['Qual. Computer', `${compMarksPdf.toFixed(1)}/60`],
        ['Acc / Pace', `${report.accuracy}% | ${report.avgSec}s/Q`],
      ]
    : [
        ['Raw Score', `${report.rawScore.toFixed(2)}/${report.maxScore} (${pct}%)`],
        ['Accuracy', `${report.accuracy}%`],
        ['C / W / S', `${report.correct} / ${report.wrong} / ${report.skipped}`],
        ['Avg Pace', `${report.avgSec}s / Q`],
      ];
  const cardGap = 8;
  const cardW = (maxW - cardGap * 3) / 4;
  kpis.forEach(([label, val], i) => {
    const x = margin + i * (cardW + cardGap);
    doc.setFillColor(245, 246, 248);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, y, cardW, 46, 6, 6, 'FD');
    doc.setTextColor(100, 116, 139);
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'bold');
    doc.text(label.toUpperCase(), x + 10, y + 16);

    // Auto-scale value down if wider than inner card width
    let fontSize = 10.5;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(fontSize);
    while (fontSize > 7.5 && doc.getTextWidth(val) > cardW - 18) {
      fontSize -= 0.5;
      doc.setFontSize(fontSize);
    }
    doc.setTextColor(17, 24, 39);
    doc.text(val, x + 10, y + 34);
  });
  y += 64;

  // --- Section-wise Performance Table (strict column widths inside maxW) ---
  doc.setTextColor(17, 24, 39);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Section-wise Performance', margin, y);
  y += 12;

  const col = {
    nameX: margin + 8,
    nameW: 196,
    marksRight: margin + 278,
    corrRight: margin + 322,
    wrongRight: margin + 364,
    skipRight: margin + 402,
    barX: margin + 418,
    barW: 54,
    accRight: margin + maxW - 8,
  };

  doc.setFillColor(226, 232, 240);
  doc.rect(margin, y, maxW, 22, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(30, 41, 59);
  doc.text('Section', col.nameX, y + 14);
  doc.text('Marks', col.marksRight, y + 14, { align: 'right' });
  doc.text('Right', col.corrRight, y + 14, { align: 'right' });
  doc.text('Wrong', col.wrongRight, y + 14, { align: 'right' });
  doc.text('Skip', col.skipRight, y + 14, { align: 'right' });
  doc.text('Accuracy', col.accRight, y + 14, { align: 'right' });
  y += 22;

  report.sectionSummaries.forEach((s) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    const nameLines = doc.splitTextToSize(pdfSafe(s.name), col.nameW) as string[];
    const rowH = Math.max(22, nameLines.length * 11 + 10);
    ensureSpace(rowH);

    const marks = (s.correct * report.paper.pos - s.wrong * report.paper.neg).toFixed(1);
    const maxM = s.total * report.paper.pos;
    const acc = s.correct + s.wrong > 0 ? Math.round((s.correct / (s.correct + s.wrong)) * 100) : 0;
    const textMidY = y + Math.min(14, rowH / 2 + 3);

    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + rowH, margin + maxW, y + rowH);

    doc.setTextColor(30, 41, 59);
    nameLines.forEach((nl, li) => {
      doc.text(nl, col.nameX, y + 14 + li * 11);
    });
    doc.text(`${marks}/${maxM}`, col.marksRight, textMidY, { align: 'right' });
    doc.text(String(s.correct), col.corrRight, textMidY, { align: 'right' });
    doc.text(String(s.wrong), col.wrongRight, textMidY, { align: 'right' });
    doc.text(String(s.skipped), col.skipRight, textMidY, { align: 'right' });

    const barY = textMidY - 6;
    doc.setFillColor(226, 232, 240);
    doc.roundedRect(col.barX, barY, col.barW, 7, 2, 2, 'F');
    if (acc > 0) {
      if (acc >= 75) doc.setFillColor(16, 185, 129);
      else if (acc >= 50) doc.setFillColor(245, 158, 11);
      else doc.setFillColor(244, 63, 94);
      doc.roundedRect(col.barX, barY, Math.max(4, (col.barW * acc) / 100), 7, 2, 2, 'F');
    }
    doc.text(`${acc}%`, col.accRight, textMidY, { align: 'right' });
    y += rowH;
  });
  y += 18;

  // --- Pacing & Cutoff Simulator (wrapped inside bordered card, zero overflow) ---
  let fastRight = 0;
  let slowRight = 0;
  let hurryMiss = 0;
  let timeSink = 0;
  let skipSaveSec = 0;
  let pass1Miss = 0;
  let timeTraps = 0;
  for (const it of report.items) {
    const targetSec = it.question.timeSec ?? 36;
    if (it.userAns === null) continue;
    const ok = it.userAns === it.question.ans;
    if (ok && it.timeSpent <= 30) fastRight++;
    else if (ok && it.timeSpent > 45) slowRight++;
    else if (!ok && it.timeSpent <= 20) hurryMiss++;
    else if (!ok && it.timeSpent > 45) timeSink++;
    if (!ok && it.timeSpent > 50) skipSaveSec += it.timeSpent - 20;
    if (!ok && it.question.passTag === 'PASS_1_FAST') pass1Miss++;
    if (it.timeSpent > targetSec * 1.5) timeTraps++;
  }
  const scorePct = Math.max(0, Math.min(100, (report.rawScore / Math.max(1, report.maxScore)) * 100));
  const estPctile = Math.min(99.9, Math.max(1, Math.round(scorePct * 1.12 * 10) / 10));
  const cuts = report.paper.tier === 'T2'
    ? [['UR', 325], ['OBC', 308], ['EWS', 302], ['SC', 282], ['ST', 268]] as const
    : [['UR', 148], ['OBC', 138], ['EWS', 134], ['SC', 118], ['ST', 108]] as const;
  const isFullPaper = report.maxScore >= 180;
  const scaledScore = isFullPaper
    ? meritRawPdf
    : (Math.max(0, report.rawScore) / Math.max(1, report.maxScore)) * (report.paper.tier === 'T2' ? 390 : 200);
  const cutoffLine = cuts
    .map(([cat, req]) => `${cat}: ${scaledScore >= req ? 'PASS' : 'MISS'} (${req})`)
    .join('  |  ');

  const norm = computeNormalizedScore(report.rawScore, report.maxScore, report.paper.shiftTier);
  const deltaStr = norm.delta >= 0 ? `+${norm.delta.toFixed(1)}` : norm.delta.toFixed(1);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const innerDiagW = maxW - 24;
  const diagRows = [
    pdfSafe(`Shift Profile: ${norm.shift} Shift (revealed post-submit)  |  Est. Normalized Score: ${norm.normalized.toFixed(2)} / ${report.maxScore} (${deltaStr})`),
    pdfSafe(`Fast & Right (<=30s): ${fastRight}  |  Slow & Right (>45s): ${slowRight}  |  Hurry Miss (<=20s wrong): ${hurryMiss}  |  Time Sink (>45s wrong): ${timeSink}`),
    pdfSafe(`2-Pass Audit: Pass-1 Misses: ${pass1Miss}  |  Time Traps (>1.5x target): ${timeTraps}  |  Skip-Save Est: ~${Math.round(skipSaveSec)}s recoverable`),
    pdfSafe(`Est. Percentile: ~${estPctile}%ile  |  Projected ${isT2Pdf ? 'Paper-I Merit (390)' : 'Category'} Cutoffs: ${cutoffLine}`),
  ];
  const diagWrapped = diagRows.map((r) => doc.splitTextToSize(r, innerDiagW) as string[]);
  const diagTotalLines = diagWrapped.reduce((s, arr) => s + arr.length, 0);
  const diagBoxH = 26 + diagTotalLines * 12 + 8;

  ensureSpace(diagBoxH + 8);
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, y, maxW, diagBoxH, 6, 6, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(17, 24, 39);
  doc.text('Real-Exam Pacing & Cutoff Simulator', margin + 12, y + 18);
  let dy = y + 32;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  for (const grp of diagWrapped) {
    for (const ln of grp) {
      doc.text(ln, margin + 12, dy);
      dy += 12;
    }
  }
  y += diagBoxH + 18;

  // --- Detailed Solutions (exact font set BEFORE wrapping, per-line pagination) ---
  const printableItems = onlyWeak
    ? report.items
        .map((it, idx) => ({ it, idx }))
        .filter(({ it }) => it.userAns !== it.question.ans)
    : report.items.map((it, idx) => ({ it, idx }));

  ensureSpace(24);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(17, 24, 39);
  doc.text(
    onlyWeak
      ? `Weak Questions Revision Sheet (${printableItems.length} Wrong / Skipped)`
      : `Detailed Solutions (${printableItems.length} Questions)`,
    margin,
    y
  );
  y += 12;

  const contentX = margin + 6;
  const contentW = maxW - 12;

  printableItems.forEach(({ it, idx }) => {
    const ok = it.userAns === it.question.ans;
    const skipped = it.userAns === null;
    const statusLbl = skipped ? 'SKIPPED' : ok ? 'CORRECT' : 'WRONG';
    const statusColor: [number, number, number] = skipped
      ? [100, 116, 139]
      : ok
        ? [5, 150, 105]
        : [225, 29, 72];

    // Measure text using the EXACT font & size it will be drawn with!
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.6);
    const cleanedStem = it.question.passage
      ? it.question.q.replace(/\bpassage\s+[A-Z0-9]+_[A-Z0-9_]+\b/g, 'the passage above')
      : it.question.q;
    const headerLines = doc.splitTextToSize(
      pdfSafe(`Q${idx + 1} [${it.subject} - ${it.question.topic}] (${statusLbl}, ${Math.round(it.timeSpent)}s)`),
      contentW
    ) as string[];

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.4);
    const passageLines = it.question.passage
      ? (doc.splitTextToSize(
          pdfSafe(`[Passage${it.question.passage.theme ? `: ${it.question.passage.theme}` : ''}] ${it.question.passage.text}`),
          contentW - 10
        ) as string[])
      : [];

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.6);
    const qLines = doc.splitTextToSize(pdfSafe(cleanedStem), contentW) as string[];

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    const ansText =
      `Correct: (${String.fromCharCode(65 + it.question.ans)}) ${it.question.opts[it.question.ans] ?? ''}` +
      (!skipped && !ok
        ? `   |   Your Pick: (${String.fromCharCode(65 + it.userAns!)}) ${it.question.opts[it.userAns!] ?? ''}`
        : '');
    const ansLines = doc.splitTextToSize(pdfSafe(ansText), contentW) as string[];

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    const solLines = it.question.sol
      ? (doc.splitTextToSize(pdfSafe(`Solution: ${it.question.sol}`), contentW) as string[])
      : [];
    const shortcutLines = it.question.shortcut
      ? (doc.splitTextToSize(pdfSafe(`Shortcut: ${it.question.shortcut}`), contentW) as string[])
      : [];

    // Ensure at least divider + header + first stem line fit together (prevents orphan headers)
    ensureSpace(14 + headerLines.length * 10.5 + Math.min(qLines.length, 2) * 11);

    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y, margin + maxW, y);
    y += 12;

    drawWrappedLines(headerLines, contentX, 10.5, { font: 'bold', size: 8.6, color: statusColor });
    y += 1;

    if (passageLines.length) {
      drawWrappedLines(passageLines, contentX + 6, 10.2, { font: 'normal', size: 7.8, color: [71, 85, 105] });
      y += 2;
    }

    drawWrappedLines(qLines, contentX, 11, { font: 'bold', size: 8.6, color: [15, 23, 42] });
    y += 2;

    drawWrappedLines(ansLines, contentX, 10.5, { font: 'bold', size: 8.2, color: [17, 24, 39] });
    y += 2;

    if (solLines.length) {
      drawWrappedLines(solLines, contentX, 9.8, { font: 'normal', size: 8, color: [71, 85, 105] });
      y += 1;
    }
    if (shortcutLines.length) {
      drawWrappedLines(shortcutLines, contentX, 9.8, { font: 'bold', size: 7.9, color: [4, 120, 87] });
    }
    y += 5;
  });

  // --- Add crisp Page X of Y footer across every page ---
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageH - 30, margin + maxW, pageH - 30);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(148, 163, 184);
    doc.text(pdfSafe(`CGL-Buddy  |  ${report.paper.title.replace(/·/g, '-')}`), margin, pageH - 18);
    doc.text(`Page ${p} of ${totalPages}`, margin + maxW, pageH - 18, { align: 'right' });
  }

  doc.save(filename);
  return filename;
}
