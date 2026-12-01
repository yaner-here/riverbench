ALTER TABLE practice_hands RENAME TO practice_legacy_decisions;
--> statement-breakpoint
CREATE UNIQUE INDEX idx_practice_sessions_owner ON practice_sessions (user_id, id);
--> statement-breakpoint
CREATE TABLE practice_hands (
  id text PRIMARY KEY NOT NULL,
  user_id text NOT NULL,
  session_id text NOT NULL,
  format text NOT NULL,
  pot_type text NOT NULL,
  hero_pos text NOT NULL,
  hole_cards text NOT NULL,
  board text NOT NULL,
  revision integer NOT NULL CONSTRAINT practice_hand_revision CHECK (revision >= 0),
  status text NOT NULL CONSTRAINT practice_hand_status CHECK (status IN ('in_progress', 'completed', 'partial')),
  actions_json text NOT NULL,
  result_json text,
  starred integer NOT NULL DEFAULT 0,
  created_at integer NOT NULL,
  FOREIGN KEY (user_id, session_id) REFERENCES practice_sessions (user_id, id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX idx_practice_hands_owner_created ON practice_hands (user_id, created_at, id);
--> statement-breakpoint
CREATE INDEX idx_practice_hands_session_created ON practice_hands (user_id, session_id, created_at, id);
--> statement-breakpoint
CREATE TABLE practice_decisions (
  id text PRIMARY KEY NOT NULL,
  hand_id text NOT NULL REFERENCES practice_hands (id) ON DELETE CASCADE,
  action_index integer NOT NULL CONSTRAINT practice_decision_action_index CHECK (action_index >= 0),
  board text NOT NULL,
  grade text NOT NULL CONSTRAINT practice_decision_grade CHECK (grade IN ('best', 'correct', 'inaccuracy', 'mistake', 'blunder')),
  gto_score real NOT NULL,
  ev_loss_bb real NOT NULL,
  ev_loss_pot_pct real NOT NULL,
  freq_diff_pct real NOT NULL,
  spot_url text NOT NULL,
  answer_json text,
  created_at integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX idx_practice_decisions_hand_action ON practice_decisions (hand_id, action_index);
--> statement-breakpoint
-- The archived rows retain every original decision and its source snapshot.
CREATE TEMP TABLE practice_hand_backfill AS
WITH decoded AS (
  SELECT old.*,
    CASE WHEN json_valid(old.actions_json) THEN
      CASE WHEN json_type(old.actions_json) = 'array' THEN json(old.actions_json) ELSE '[]' END
    ELSE '[]' END AS parsed_actions
  FROM practice_legacy_decisions AS old
  JOIN practice_sessions AS session ON session.id = old.session_id AND session.user_id = old.user_id
),
  checked AS (
    SELECT decoded.*, CASE WHEN EXISTS (
      SELECT 1 FROM json_each(parsed_actions) AS step
      WHERE CASE WHEN step.type <> 'object' THEN 1 ELSE
        coalesce(json_extract(step.value, '$.street') NOT IN ('preflop', 'flop', 'turn', 'river'), 1) OR
        json_type(step.value, '$.actor') IS NOT 'text' OR
        json_type(step.value, '$.label') IS NOT 'text' OR
        json_type(step.value, '$.code') IS NOT 'text' OR
        coalesce(json_type(step.value, '$.isHero') NOT IN ('true', 'false'), 1) OR
        coalesce(json_type(step.value, '$.potBb') NOT IN ('integer', 'real'), 1)
      END
    ) THEN '[]' ELSE parsed_actions END AS actions
    FROM decoded
  ),
  numbered AS (
    SELECT checked.*,
      CASE WHEN json_extract(actions, '$[#-1].isHero') = 1 THEN json_array_length(actions) - 1 END AS action_index
    FROM checked
  ),
  ranked AS (
    SELECT numbered.*,
      first_value(id) OVER (PARTITION BY user_id, session_id, hand_id
        ORDER BY json_array_length(actions) DESC, created_at DESC, id DESC) AS candidate
    FROM numbered
    WHERE hand_id IS NOT NULL AND trim(hand_id) <> ''
  ),
  compatible AS (
    SELECT old.user_id, old.session_id, old.hand_id, old.candidate
    FROM ranked AS old
    JOIN numbered AS latest ON latest.id = old.candidate
    GROUP BY old.user_id, old.session_id, old.hand_id, old.candidate
    HAVING count(*) = count(DISTINCT old.action_index)
      AND min(old.format = latest.format AND old.pot_type = latest.pot_type
        AND old.hero_pos = latest.hero_pos AND old.hole_cards = latest.hole_cards
        AND substr(latest.board, 1, length(old.board)) = old.board
        AND NOT EXISTS (
          SELECT 1 FROM json_each(old.actions) AS step
          WHERE step.value IS NOT json_extract(latest.actions, '$[' || step.key || ']')
        )) = 1
  ),
  unique_legacy_ids AS (
    SELECT hand_id FROM compatible GROUP BY hand_id HAVING count(*) = 1
  )
SELECT old.id AS old_id, old.actions, old.action_index,
  coalesce(grouped.candidate, old.id) AS representative_id,
  CASE WHEN grouped.candidate IS NOT NULL
    AND unique_legacy_ids.hand_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM practice_legacy_decisions AS existing WHERE existing.id = old.hand_id)
    THEN old.hand_id ELSE coalesce(grouped.candidate, old.id) END AS hand_id
FROM numbered AS old
LEFT JOIN compatible AS grouped ON grouped.user_id = old.user_id AND grouped.session_id = old.session_id AND grouped.hand_id = old.hand_id
LEFT JOIN unique_legacy_ids ON unique_legacy_ids.hand_id = old.hand_id;
--> statement-breakpoint
INSERT INTO practice_hands (id, user_id, session_id, format, pot_type, hero_pos, hole_cards,
  board, revision, status, actions_json, starred, created_at)
SELECT totals.hand_id, representative.user_id, representative.session_id, representative.format,
  representative.pot_type, representative.hero_pos, representative.hole_cards, representative.board,
  0, 'partial', snapshot.actions, totals.starred, totals.created_at
FROM (
  SELECT b.hand_id, b.representative_id, max(old.starred) AS starred, min(old.created_at) AS created_at
  FROM practice_hand_backfill AS b
  JOIN practice_legacy_decisions AS old ON old.id = b.old_id
  GROUP BY b.hand_id, b.representative_id
) AS totals
JOIN practice_legacy_decisions AS representative ON representative.id = totals.representative_id
JOIN practice_hand_backfill AS snapshot ON snapshot.old_id = representative.id;
--> statement-breakpoint
INSERT INTO practice_decisions (id, hand_id, action_index, board, grade, gto_score, ev_loss_bb,
  ev_loss_pot_pct, freq_diff_pct, spot_url, created_at)
SELECT old.id, b.hand_id, b.action_index, old.board, old.grade, old.gto_score, old.ev_loss_bb,
  old.ev_loss_pot_pct, old.freq_diff_pct, old.spot_url, old.created_at
FROM practice_hand_backfill AS b
JOIN practice_legacy_decisions AS old ON old.id = b.old_id
WHERE b.action_index IS NOT NULL AND old.grade IN ('best', 'correct', 'inaccuracy', 'mistake', 'blunder')
  AND old.gto_score BETWEEN 0 AND 100 AND old.ev_loss_bb >= 0
  AND old.ev_loss_pot_pct >= 0 AND old.freq_diff_pct >= 0;
--> statement-breakpoint
DROP TABLE practice_hand_backfill;
--> statement-breakpoint
WITH totals AS (
  SELECT s.id,
    count(DISTINCT h.id) AS hands, count(d.id) AS moves,
    coalesce(sum(d.gto_score), 0) AS score_sum,
    coalesce(sum(d.ev_loss_bb), 0) AS ev_loss_sum,
    coalesce(sum(d.freq_diff_pct), 0) AS freq_diff_sum,
    count(CASE WHEN d.grade IN ('mistake', 'blunder') THEN 1 END) AS mistakes,
    json_object(
      'best', count(CASE WHEN d.grade = 'best' THEN 1 END),
      'correct', count(CASE WHEN d.grade = 'correct' THEN 1 END),
      'inaccuracy', count(CASE WHEN d.grade = 'inaccuracy' THEN 1 END),
      'mistake', count(CASE WHEN d.grade = 'mistake' THEN 1 END),
      'blunder', count(CASE WHEN d.grade = 'blunder' THEN 1 END)
    ) AS grading_counts
  FROM practice_sessions AS s
  LEFT JOIN practice_hands AS h ON h.user_id = s.user_id AND h.session_id = s.id
  LEFT JOIN practice_decisions AS d ON d.hand_id = h.id
  GROUP BY s.id
)
UPDATE practice_sessions AS current
SET hands_count = totals.hands, moves_count = totals.moves, mistakes_count = totals.mistakes,
  gto_score_avg = coalesce(round(totals.score_sum / nullif(totals.moves, 0), 1), 0),
  ev_loss_total = round(totals.ev_loss_sum, 2),
  ev_loss_avg = coalesce(round(totals.ev_loss_sum / nullif(totals.moves, 0), 2), 0),
  freq_diff_avg = coalesce(round(totals.freq_diff_sum / nullif(totals.moves, 0), 1), 0),
  raw_score_sum = totals.score_sum, raw_ev_loss_sum = totals.ev_loss_sum, raw_freq_diff_sum = totals.freq_diff_sum,
  grading_counts_json = totals.grading_counts
FROM totals
WHERE current.id = totals.id;
