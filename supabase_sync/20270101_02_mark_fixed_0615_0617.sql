-- Mark reported questions fixed after patching web/public/data/pyq_2025_26.json
update public.question_reports
set status = 'fixed'
where question_id in ('PYQ2526-2025-0615', 'PYQ2526-2025-0617');
