-- CGL-Buddy — Remove mock-only Quant rows that created extra chapters in Aditya Ranjan Quant
-- Keeps 100% of Aditya Ranjan Quant, Pinnacle Quant, and all English/Reasoning/GS/Computer questions intact.
-- Full Mocks still keep all their Quant questions inside mocks/*.json.
BEGIN;

DELETE FROM public.questions
WHERE subject = 'Quant'
  AND shift IN (
    '2026 New-Pattern Tier-1 · Mock 01',
    '2026 New-Pattern Tier-1 · Mock 02',
    '2027 Target Tier-1 · Mock 01',
    '2027 Target Tier-1 · Mock 02',
    '2027 Target Tier-1 · Mock 03',
    '2027 Target Tier-1 · Mock 04',
    '2027 Target Tier-1 · Mock 05',
    '2027 Target Tier-1 · Mock 06',
    '2027 Target Tier-1 · Mock 07',
    '2027 Target Tier-1 · Mock 08'
  );

COMMIT;
