import { pdfSafe } from './pdfSafe';
import type { ShadowEntry, SolvedRecord } from './types';

interface CheatSheetInput {
  hunterName: string;
  shadows: ShadowEntry[];
  solvedById: Record<string, SolvedRecord>;
  questionNotes: Record<string, string>;
}

/**
 * Generates a compact, crop-free 1-2 page pre-mock Cheat Sheet PDF summarizing:
 * - Weakest Book Types (by accuracy & miss count)
 * - Error-cause distribution (Silly / Formula / Concept / Time)
 * - Top saved personal notes & book Q# references
 */
export async function exportWeakTypesCheatSheetPdf({
  hunterName,
  shadows,
  solvedById,
  questionNotes,
}: CheatSheetInput): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = 210;
  const pageH = 297;
  const margin = 13;
  const contentW = pageW - margin * 2;
  let y = 14;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageH - 14) {
      doc.addPage();
      y = 14;
    }
  };

  // Compute weakest types from solvedById
  const typeMap = new Map<string, { label: string; total: number; wrong: number; secSum: number; secN: number }>();
  for (const rec of Object.values(solvedById)) {
    if (!rec?.topic && !rec?.pid) continue;
    const key = `${rec.subject || 'Quant'}::${rec.topic || ''}::${rec.pid || 'General'}`;
    const label = [rec.subject || 'Quant', rec.topic, rec.pid].filter(Boolean).join(' · ');
    const cur = typeMap.get(key) ?? { label, total: 0, wrong: 0, secSum: 0, secN: 0 };
    cur.total += 1;
    if (rec.ok === false || rec.ok === 0 || rec.needFix) cur.wrong += 1;
    if (rec.sec && rec.sec > 0) {
      cur.secSum += rec.sec;
      cur.secN += 1;
    }
    typeMap.set(key, cur);
  }
  const weakTypes = Array.from(typeMap.values())
    .filter((t) => t.wrong > 0)
    .map((t) => ({
      ...t,
      acc: Math.round(((t.total - t.wrong) / Math.max(1, t.total)) * 100),
      avgSec: t.secN > 0 ? Math.round(t.secSum / t.secN) : 0,
    }))
    .sort((a, b) => a.acc - b.acc || b.wrong - a.wrong)
    .slice(0, 12);

  // Cause distribution across shadows
  const causes: Record<string, number> = { Silly: 0, Formula: 0, Concept: 0, Time: 0, Untagged: 0 };
  for (const s of shadows) {
    const k = s.mistakeTag && s.mistakeTag in causes ? s.mistakeTag : 'Untagged';
    causes[k] += 1;
  }

  // Personal notes paired with shadow context
  const shadowById = new Map(shadows.map((s) => [s.id, s]));
  const notesList = Object.entries(questionNotes)
    .filter(([, text]) => text.trim().length > 0)
    .slice(0, 16)
    .map(([id, text]) => {
      const sh = shadowById.get(id);
      const ref = sh
        ? [sh.subject || 'Quant', sh.pattern, sh.subTopic].filter(Boolean).join(' · ')
        : `ID ${id}`;
      return { ref, text: text.trim() };
    });

  // Header Banner
  doc.setFillColor(18, 22, 34);
  doc.roundedRect(margin, y, contentW, 20, 2.5, 2.5, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.text('CGL-Buddy  |  Weak Types & Notes Cheat Sheet', margin + 5, y + 8.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(190, 200, 220);
  const dateStr = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  doc.text(
    pdfSafe(`Aspirant: ${hunterName}   ·   Generated: ${dateStr}   ·   ${weakTypes.length} weak types   ·   ${shadows.length} vault mistakes`),
    margin + 5,
    y + 14.8
  );
  y += 26;

  // Error-cause summary row
  doc.setTextColor(30, 36, 52);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('Mistake Cause Breakdown (Vault)', margin, y);
  y += 4;
  const causeKeys = ['Silly', 'Formula', 'Concept', 'Time', 'Untagged'] as const;
  const boxW = (contentW - 4 * 2.5) / 5;
  causeKeys.forEach((k, idx) => {
    const x = margin + idx * (boxW + 2.5);
    doc.setFillColor(244, 246, 251);
    doc.setDrawColor(218, 224, 236);
    doc.roundedRect(x, y, boxW, 12.5, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(100, 110, 130);
    doc.text(k, x + boxW / 2, y + 4.7, { align: 'center' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(25, 32, 48);
    doc.text(String(causes[k]), x + boxW / 2, y + 10.2, { align: 'center' });
  });
  y += 19;

  // Weakest Types Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 36, 52);
  doc.text('Priority Weak Types (Revise Before Next Mock)', margin, y);
  y += 3.5;

  if (weakTypes.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 110, 130);
    doc.text('No missed Types recorded yet. Solve a chapter or mock to populate this sheet.', margin, y + 4);
    y += 10;
  } else {
    doc.setFillColor(235, 239, 248);
    doc.rect(margin, y, contentW, 6.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(45, 55, 72);
    doc.text('Book Chapter & Type', margin + 2.5, y + 4.4);
    doc.text('Missed', margin + contentW - 44, y + 4.4, { align: 'right' });
    doc.text('Acc', margin + contentW - 24, y + 4.4, { align: 'right' });
    doc.text('Avg Pace', margin + contentW - 2.5, y + 4.4, { align: 'right' });
    y += 6.5;

    for (const wt of weakTypes) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      const lines = doc.splitTextToSize(pdfSafe(wt.label), contentW - 56) as string[];
      const rowH = Math.max(6.2, lines.length * 3.8 + 2.6);
      ensureSpace(rowH);
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, y + rowH, margin + contentW, y + rowH);
      doc.setTextColor(30, 36, 52);
      doc.text(lines, margin + 2.5, y + 4.2);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(185, 28, 28);
      doc.text(`${wt.wrong}/${wt.total}`, margin + contentW - 44, y + 4.2, { align: 'right' });
      doc.setTextColor(wt.acc < 50 ? 185 : 180, wt.acc < 50 ? 28 : 83, wt.acc < 50 ? 28 : 9);
      doc.text(`${wt.acc}%`, margin + contentW - 24, y + 4.2, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(71, 85, 105);
      doc.text(wt.avgSec > 0 ? `${wt.avgSec}s` : '-', margin + contentW - 2.5, y + 4.2, { align: 'right' });
      y += rowH;
    }
    y += 6;
  }

  // Personal Shortcut Notes
  ensureSpace(16);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 36, 52);
  doc.text('Saved Shortcut Notes & Traps', margin, y);
  y += 4;

  if (notesList.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 110, 130);
    doc.text('No personal notes saved yet. Add a quick trick note under any wrong question.', margin, y + 4);
    y += 10;
  } else {
    for (const n of notesList) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.4);
      const refLines = doc.splitTextToSize(pdfSafe(n.ref), contentW - 6) as string[];
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      const noteLines = doc.splitTextToSize(pdfSafe(n.text), contentW - 6) as string[];
      const boxH = refLines.length * 3.4 + noteLines.length * 3.8 + 4.5;
      ensureSpace(boxH + 2.5);
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(220, 226, 236);
      doc.roundedRect(margin, y, contentW, boxH, 1.5, 1.5, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.4);
      doc.setTextColor(79, 70, 229);
      doc.text(refLines, margin + 3, y + 4);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(30, 36, 52);
      doc.text(noteLines, margin + 3, y + 4 + refLines.length * 3.4 + 0.5);
      y += boxH + 2.2;
    }
  }

  // Footer on every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `CGL-Buddy Cheat Sheet  ·  Page ${p} of ${totalPages}`,
      pageW / 2,
      pageH - 6.5,
      { align: 'center' }
    );
  }

  const stamp = new Date().toISOString().slice(0, 10);
  doc.save(`CGL_Buddy_Weak_Types_Cheat_Sheet_${stamp}.pdf`);
}
