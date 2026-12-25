import type { CbtFinishedPayload } from '@/components/CbtRunner';
import { computeNormalizedScore } from '@/lib/mockBuilder';
import { getIstDateStr } from '@/lib/types';

function slugName(raw: string): string {
  return raw
    .replace(/[·•:/\\|?*<>"]/g, ' ')
    .replace(/[^a-zA-Z0-9\s_-]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 64);
}

/** Sanitizes characters outside basic printable Latin-1 so jsPDF Helvetica never prints garbled glyphs. */
function pdfSafe(raw: string): string {
  return String(raw ?? '')
    .replace(/₹/g, 'Rs. ')
    .replace(/×/g, 'x')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/–|—/g, '-')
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
    .replace(/⁴/g, '^4')
    .replace(/½/g, '1/2')
    .replace(/⅓/g, '1/3')
    .replace(/⅔/g, '2/3')
    .replace(/[^\x09\x0A\x0D\x20-\x7E]/g, ' ');
}

export async function exportMockAnalysisPdf(
  report: CbtFinishedPayload,
  candidateName: string
): Promise<string> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 40;
  const maxW = pageW - margin * 2;
  let y = margin;

  const dateStr = report.paper.dailyMeta?.date || getIstDateStr();
  const safeScore = report.rawScore.toFixed(1).replace(/\.0$/, '');
  const baseSlug = slugName(report.paper.title) || 'CGL_Mock';
  const datePart = baseSlug.includes(dateStr) ? '' : `_${dateStr}`;
  const filename = `${baseSlug}_${safeScore}of${report.maxScore}${datePart}_Analysis.pdf`;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageH - margin) {
      doc.addPage();
      y = margin;
    }
  };

  // Header Banner
  doc.setFillColor(17, 24, 39);
  doc.roundedRect(margin, y, maxW, 68, 8, 8, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(pdfSafe(report.paper.title), margin + 16, y + 26, { maxWidth: maxW - 32 });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(203, 213, 225);
  doc.text(
    pdfSafe(`CGL-Buddy Mock Analysis  |  Candidate: ${candidateName || 'Aspirant'}  |  Date: ${dateStr}  |  Tier: ${report.paper.tier}`),
    margin + 16,
    y + 50
  );
  y += 86;

  // Overall KPI Strip
  const pct = Math.round((Math.max(0, report.rawScore) / Math.max(1, report.maxScore)) * 100);
  const isT2Pdf = report.paper.tier === 'T2';
  const meritRawPdf = isT2Pdf
    ? report.sectionSummaries
        .filter((s) => s.subject !== 'Computer')
        .reduce((acc, s) => acc + (s.correct * report.paper.pos - s.wrong * report.paper.neg), 0)
    : report.rawScore;
  const compSecPdf = isT2Pdf ? report.sectionSummaries.find((s) => s.subject === 'Computer') : null;
  const compMarksPdf = compSecPdf ? compSecPdf.correct * report.paper.pos - compSecPdf.wrong * report.paper.neg : 0;
  const kpis = isT2Pdf
    ? [
        ['Total Score', `${report.rawScore.toFixed(1)} / ${report.maxScore} (${pct}%)`],
        ['Paper-I Merit', `${meritRawPdf.toFixed(1)} / 390`],
        ['Qual. Computer', `${compMarksPdf.toFixed(1)} / 60`],
        ['Acc / Pace', `${report.accuracy}%  |  ${report.avgSec}s/Q`],
      ]
    : [
        ['Raw Score', `${report.rawScore.toFixed(2)} / ${report.maxScore} (${pct}%)`],
        ['Accuracy', `${report.accuracy}%`],
        ['C / W / S', `${report.correct} / ${report.wrong} / ${report.skipped}`],
        ['Avg Pace', `${report.avgSec}s / Q`],
      ];
  const cardW = (maxW - 18) / 4;
  kpis.forEach(([label, val], i) => {
    const x = margin + i * (cardW + 6);
    doc.setFillColor(245, 246, 248);
    doc.roundedRect(x, y, cardW, 44, 6, 6, 'F');
    doc.setTextColor(100, 116, 139);
    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    doc.text(label.toUpperCase(), x + 10, y + 16);
    doc.setTextColor(17, 24, 39);
    doc.setFontSize(11);
    doc.text(val, x + 10, y + 34);
  });
  y += 62;

  // Section-wise Breakdown Table with inline accuracy bars
  doc.setTextColor(17, 24, 39);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.text('Section-wise Performance', margin, y);
  y += 14;

  doc.setFillColor(226, 232, 240);
  doc.rect(margin, y, maxW, 20, 'F');
  doc.setFontSize(8.5);
  doc.text('Section', margin + 8, y + 13);
  doc.text('Marks', margin + 210, y + 13);
  doc.text('Correct', margin + 280, y + 13);
  doc.text('Wrong', margin + 332, y + 13);
  doc.text('Skip', margin + 378, y + 13);
  doc.text('Accuracy', margin + 422, y + 13);
  y += 20;

  doc.setFont('helvetica', 'normal');
  report.sectionSummaries.forEach((s) => {
    ensureSpace(22);
    const marks = (s.correct * report.paper.pos - s.wrong * report.paper.neg).toFixed(1);
    const maxM = s.total * report.paper.pos;
    const acc = s.correct + s.wrong > 0 ? Math.round((s.correct / (s.correct + s.wrong)) * 100) : 0;
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + 20, margin + maxW, y + 20);
    doc.setTextColor(30, 41, 59);
    doc.text(pdfSafe(s.name).slice(0, 34), margin + 8, y + 13);
    doc.text(`${marks}/${maxM}`, margin + 210, y + 13);
    doc.text(String(s.correct), margin + 290, y + 13);
    doc.text(String(s.wrong), margin + 340, y + 13);
    doc.text(String(s.skipped), margin + 382, y + 13);
    // Mini horizontal accuracy bar
    doc.setFillColor(226, 232, 240);
    doc.roundedRect(margin + 422, y + 6, 48, 7, 2, 2, 'F');
    if (acc > 0) {
      if (acc >= 75) doc.setFillColor(16, 185, 129);
      else if (acc >= 50) doc.setFillColor(245, 158, 11);
      else doc.setFillColor(244, 63, 94);
      doc.roundedRect(margin + 422, y + 6, Math.max(4, (48 * acc) / 100), 7, 2, 2, 'F');
    }
    doc.text(`${acc}%`, margin + 476, y + 13);
    y += 20;
  });
  y += 18;

  // Time-Management Diagnostic + Estimated Cutoff Band
  let fastRight = 0;
  let slowRight = 0;
  let hurryMiss = 0;
  let timeSink = 0;
  let skipSaveSec = 0;
  for (const it of report.items) {
    if (it.userAns === null) continue;
    const ok = it.userAns === it.question.ans;
    if (ok && it.timeSpent <= 30) fastRight++;
    else if (ok && it.timeSpent > 45) slowRight++;
    else if (!ok && it.timeSpent <= 20) hurryMiss++;
    else if (!ok && it.timeSpent > 45) timeSink++;
    if (!ok && it.timeSpent > 50) skipSaveSec += it.timeSpent - 20;
  }
  const scorePct = Math.max(0, Math.min(100, (report.rawScore / Math.max(1, report.maxScore)) * 100));
  const estPctile = Math.min(99.9, Math.max(1, Math.round(scorePct * 1.12 * 10) / 10));
  const cuts = report.paper.tier === 'T2'
    ? [['UR', 325], ['OBC', 308], ['EWS', 302], ['SC', 282], ['ST', 268]] as const
    : [['UR', 148], ['OBC', 138], ['EWS', 134], ['SC', 118], ['ST', 108]] as const;
  const isFullPaper = report.maxScore >= 180;
  const scaledScore = isFullPaper ? report.rawScore : (report.rawScore / Math.max(1, report.maxScore)) * (report.paper.tier === 'T2' ? 390 : 200);
  const cutoffLine = cuts
    .map(([cat, req]) => `${cat} ${scaledScore >= req ? 'PASS' : 'MISS'} (${req})`)
    .join('  |  ');

  const norm = computeNormalizedScore(report.rawScore, report.maxScore, report.paper.shiftTier);
  const deltaStr = norm.delta >= 0 ? `+${norm.delta.toFixed(1)}` : norm.delta.toFixed(1);

  ensureSpace(92);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(17, 24, 39);
  doc.text('Real-Exam Pacing & Cutoff Simulator', margin, y);
  y += 14;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `Shift Profile: ${norm.shift} Shift (revealed post-submit)  |  Est. Normalized Score: ${norm.normalized.toFixed(2)} / ${report.maxScore} (${deltaStr})`,
    margin,
    y
  );
  y += 13;
  doc.text(
    `Fast & Right (<=30s): ${fastRight}  |  Slow & Right (>45s): ${slowRight}  |  Hurry Miss (<=20s wrong): ${hurryMiss}  |  Time Sink (>45s wrong): ${timeSink}`,
    margin,
    y
  );
  y += 13;
  doc.text(
    `Est. Percentile: ~${estPctile}%ile  |  2-Round Skip-Save Est: ~${Math.round(skipSaveSec)}s recoverable on >50s misses`,
    margin,
    y
  );
  y += 13;
  doc.text(pdfSafe(`Projected Category Cutoffs: ${cutoffLine}`), margin, y);
  y += 22;

  // Detailed Solutions (Wrong + Skipped prioritized first, then Correct)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(17, 24, 39);
  doc.text(`Detailed Solutions (${report.items.length} Questions)`, margin, y);
  y += 14;

  report.items.forEach((it, idx) => {
    const ok = it.userAns === it.question.ans;
    const skipped = it.userAns === null;
    const statusLbl = skipped ? 'SKIPPED' : ok ? 'CORRECT' : 'WRONG';
    const qLines = doc.splitTextToSize(pdfSafe(`Q${idx + 1} [${it.subject} - ${it.question.topic}] (${statusLbl}, ${Math.round(it.timeSpent)}s): ${it.question.q}`), maxW - 12);
    const ansLine = pdfSafe(
      `Correct: (${String.fromCharCode(65 + it.question.ans)}) ${it.question.opts[it.question.ans] ?? ''}` +
        (!skipped && !ok ? `   |   Your Pick: (${String.fromCharCode(65 + it.userAns!)}) ${it.question.opts[it.userAns!] ?? ''}` : '')
    );
    const ansLines = doc.splitTextToSize(ansLine, maxW - 12);
    const solLines = it.question.sol ? doc.splitTextToSize(pdfSafe(it.question.sol), maxW - 12) : [];

    const estH = 16 + qLines.length * 11 + ansLines.length * 10.5 + solLines.length * 10 + 10;
    ensureSpace(Math.min(estH, 160));

    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y, margin + maxW, y);
    y += 12;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(skipped ? 100 : ok ? 5 : 225, skipped ? 116 : ok ? 150 : 29, skipped ? 139 : ok ? 105 : 72);
    doc.text(qLines, margin + 4, y);
    y += qLines.length * 11 + 2;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.4);
    doc.setTextColor(17, 24, 39);
    doc.text(ansLines, margin + 4, y);
    y += ansLines.length * 10.5 + 2;

    if (solLines.length) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(71, 85, 105);
      for (const sl of solLines) {
        ensureSpace(12);
        doc.text(sl, margin + 4, y);
        y += 10;
      }
    }
    y += 6;
  });

  doc.save(filename);
  return filename;
}
