-- Results by first-start cohort, for the most recent two and four ISO weeks including this week.
-- Gate K6s on D5-01; world K3 and K6 need their corresponding standing / share-card features.
-- A withheld count or ratio is NULL. K7 is the highest retry rate among reportable scenes.
WITH windows(weeks) AS (VALUES (2),(4)),
dates AS (
  SELECT weeks, date('now', printf('-%d days', (weeks - 1) * 7), '-3 days', 'weekday 4') AS thursday
  FROM windows
),
starts AS (
  SELECT weeks, printf('%s-W%02d', strftime('%Y', thursday),
    1 + (CAST(strftime('%j', thursday) AS INTEGER) - 1) / 7) AS earliest FROM dates
),
counts AS (
  SELECT weeks, cohort, mode, k, sum(n) AS n FROM c JOIN starts ON cohort >= earliest
  GROUP BY weeks, cohort, mode, k
),
cohorts AS (
  SELECT weeks, cohort, mode,
    sum(CASE WHEN k IN ('st1','ws1') THEN n ELSE 0 END) AS starters,
    sum(CASE WHEN k='fin0' THEN n ELSE 0 END) AS finished_on_day_zero
  FROM counts GROUP BY weeks, cohort, mode
),
rules(mode, indicator, top, base, minimum, target) AS (VALUES
  ('s','K1','fi1','st1',90,95),     ('w','K1','fiw1','ws1',90,95),
  ('s','K2','ce1:1','st1',50,70),   ('w','K2','tn1','ws1',60,NULL),
  ('s','K3','ge1','st1',20,40),     ('w','K3','kh1','ws1',NULL,NULL),
  ('s','K4','k4s','st1',10,25),     ('w','K4','rd:1','ws1',20,NULL),
  ('s','K5','k5s','ge1',8,15),      ('w','K5','k5w','ac1',NULL,NULL),
  ('s','K6','k6s','ge1',2,5),       ('w','K6','sc1','ws1',NULL,NULL),
  ('s','K8','dfx','df',NULL,NULL),   ('w','K8','dfx','df',NULL,NULL)
),
metrics AS (
  SELECT c.weeks, c.cohort, c.mode, c.starters, r.indicator, NULL AS scene,
    t.n AS numerator, b.n - CASE WHEN r.mode='s' AND r.indicator='K4' THEN c.finished_on_day_zero ELSE 0 END AS denominator,
    r.minimum, r.target
  FROM cohorts c JOIN rules r ON r.mode=c.mode
  LEFT JOIN counts t ON (t.weeks,t.cohort,t.mode,t.k)=(c.weeks,c.cohort,c.mode,r.top)
  LEFT JOIN counts b ON (b.weeks,b.cohort,b.mode,b.k)=(c.weeks,c.cohort,c.mode,r.base)
),
scenes AS (
  SELECT b.weeks, b.cohort, b.mode, substr(b.k,4) AS scene, t.n AS numerator, b.n AS denominator,
    row_number() OVER (PARTITION BY b.weeks,b.cohort,b.mode ORDER BY 1.0*t.n/b.n DESC, b.k) AS rank
  FROM counts b JOIN counts t ON (t.weeks,t.cohort,t.mode,t.k)=(b.weeks,b.cohort,b.mode,'rt:' || substr(b.k,4))
  WHERE b.k LIKE 'bs:%' AND t.n >= 5 AND b.n >= 5
),
report AS (
  SELECT * FROM metrics
  UNION ALL
  SELECT c.weeks, c.cohort, c.mode, c.starters, 'K7', s.scene, s.numerator, s.denominator, 3, 2
  FROM cohorts c LEFT JOIN scenes s ON (s.weeks,s.cohort,s.mode,s.rank)=(c.weeks,c.cohort,c.mode,1)
)
SELECT weeks, cohort, mode, indicator, scene,
  CASE WHEN numerator >= 5 THEN numerator END AS numerator,
  CASE WHEN denominator >= 5 THEN denominator END AS denominator,
  CASE WHEN numerator >= 5 AND denominator >= 5 THEN
    round((CASE WHEN indicator='K7' THEN 1.0 ELSE 100.0 END)*numerator/denominator, 2) END AS value,
  CASE WHEN indicator='K7' THEN 'retries per reach' ELSE 'percent' END AS unit,
  minimum AS threshold, target, starters < 300 AS directional
FROM report ORDER BY weeks, cohort, mode, indicator;
