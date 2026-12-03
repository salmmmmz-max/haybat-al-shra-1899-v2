-- PF-11. Each cell is a count of chapter plays in the given band, across OS families.
SELECT cohort, mode, rel, k AS chapter_tier_band,
  CASE WHEN sum(n) >= 5 THEN sum(n) END AS plays
FROM c WHERE k LIKE 'pf:%' OR k LIKE 'p99:%' GROUP BY cohort, mode, rel, k
ORDER BY cohort, mode, rel, k;
