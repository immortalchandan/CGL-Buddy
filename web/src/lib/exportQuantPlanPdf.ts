import { formatShortDate, type ComputedQuantPlan } from '@/lib/quantPlan';
import { pdfSafe } from '@/lib/pdfSafe';

/** Exports a crisp 1-page printable Quant Mastery Wall-Chart PDF. */
export async function exportQuantPlanPdf(
  plan: ComputedQuantPlan,
  targetExamDate: string,
  candidateName: string
): Promise<string> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 30;
  const maxW = pageW - margin * 2;
  const filename = `CGL_Buddy_Quant_Roadmap_${plan.spec.shortLabel}_${plan.config.startDate}.pdf`;

  let y = margin;

  // Header Banner
  doc.setFillColor(17, 24, 39);
  doc.roundedRect(margin, y, maxW, 56, 8, 8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(255, 255, 255);
  doc.text(pdfSafe('CGL-Buddy - Quant Mastery Wall-Chart'), margin + 14, y + 22);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(
    pdfSafe(
      `${candidateName} | ${plan.spec.label} (${plan.spec.qsPerDay} Qs/day) | Start: ${formatShortDate(plan.config.startDate)} | Syllabus Done: ${formatShortDate(plan.projectedFinishDate)} (${plan.totalDays}d) | Mocks Buffer: ${plan.examMarginDays}d -> ${formatShortDate(targetExamDate)}`
    ),
    margin + 14,
    y + 40
  );
  y += 66;

  // Column widths (sum == maxW == 535.28pt)
  const colX = [margin, margin + 26, margin + 190, margin + 250, margin + 305, margin + 370, margin + 455];
  const drawTableHeader = () => {
    doc.setFillColor(241, 245, 249);
    doc.rect(margin, y, maxW, 16, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(51, 65, 85);
    doc.text('#', colX[0] + 6, y + 11);
    doc.text('Chapter', colX[1] + 2, y + 11);
    doc.text('Qs', colX[2] + 2, y + 11);
    doc.text('Days', colX[3] + 2, y + 11);
    doc.text('Qs/day', colX[4] + 2, y + 11);
    doc.text('Deadline', colX[5] + 2, y + 11);
    doc.text('Status', colX[6] + 2, y + 11);
    y += 18;
  };

  for (const ph of plan.phases) {
    if (y + 24 + ph.chapters.length * 16 > pageH - 36) {
      doc.addPage();
      y = margin;
    }

    // Phase bar
    doc.setFillColor(238, 242, 255);
    doc.roundedRect(margin, y, maxW, 18, 3, 3, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(67, 56, 202);
    doc.text(
      pdfSafe(`${ph.title}  (${ph.totalQs} Qs | ${formatShortDate(ph.startDate)} - ${formatShortDate(ph.endDate)} | ${ph.bufferDays > 0 ? `+${ph.bufferDays}d buffer` : 'No buffer'})`),
      margin + 8,
      y + 12
    );
    y += 20;
    drawTableHeader();

    for (const ch of ph.chapters) {
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, y + 14, margin + maxW, y + 14);
      doc.setFont('helvetica', ch.isMastered ? 'normal' : 'bold');
      doc.setFontSize(8);
      doc.setTextColor(15, 23, 42);
      doc.text(String(ch.order), colX[0] + 6, y + 10);
      doc.text(pdfSafe(ch.topic), colX[1] + 2, y + 10);

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(51, 65, 85);
      doc.text(String(ch.totalQs), colX[2] + 2, y + 10);
      doc.text(`${ch.daysAllocated}d${ch.isCustomDays ? '*' : ''}`, colX[3] + 2, y + 10);
      doc.text(`~${ch.qsPerDayForChapter}/d`, colX[4] + 2, y + 10);
      doc.text(pdfSafe(formatShortDate(ch.deadlineDate)), colX[5] + 2, y + 10);

      if (ch.isMastered) {
        doc.setTextColor(5, 150, 105);
        doc.text('[x] Done', colX[6] + 2, y + 10);
      } else {
        doc.setTextColor(100, 116, 139);
        doc.text(ch.solvedQs > 0 ? `[ ] ${ch.pct}%` : '[ ] Pending', colX[6] + 2, y + 10);
      }
      y += 16;
    }
    y += 8;
  }

  // Footer on every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      pdfSafe(`CGL-Buddy | ${plan.masteredCount}/26 Mastered | ${plan.totalQs} Quant Qs | * = custom fixed days`),
      margin,
      pageH - 18
    );
    doc.text(`Page ${p} of ${totalPages}`, pageW - margin, pageH - 18, { align: 'right' });
  }

  doc.save(filename);
  return filename;
}
