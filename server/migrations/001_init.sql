CREATE TABLE IF NOT EXISTS users (
  id            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'fan' CHECK (role IN ('fan','admin')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS matches (
  id              TEXT PRIMARY KEY,
  title           TEXT NOT NULL,
  team_a          TEXT NOT NULL,
  team_b          TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','live','completed')),
  current_innings INTEGER NOT NULL DEFAULT 1,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- "over" is 0-based (over 2, ball 3 == "2.3"); ball is 1..6 (the pending legal-ball number for extras).
CREATE TABLE IF NOT EXISTS balls (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  match_id    TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seq         INTEGER NOT NULL,
  innings     INTEGER NOT NULL,
  "over"      INTEGER NOT NULL CHECK ("over" >= 0),
  ball        INTEGER NOT NULL CHECK (ball BETWEEN 1 AND 6),
  batsman     TEXT NOT NULL,
  bowler      TEXT NOT NULL,
  runs        INTEGER NOT NULL DEFAULT 0 CHECK (runs >= 0),
  extras      INTEGER NOT NULL DEFAULT 0 CHECK (extras >= 0),
  extra_type  TEXT CHECK (extra_type IN ('wide','no_ball','bye','leg_bye')),
  wicket      BOOLEAN NOT NULL DEFAULT false,
  wicket_type TEXT,
  legal       BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT balls_match_seq_unique UNIQUE (match_id, seq)
);
CREATE INDEX IF NOT EXISTS balls_match_innings_over_idx ON balls (match_id, innings, "over");

CREATE TABLE IF NOT EXISTS predictions (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id   TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  innings    INTEGER NOT NULL,
  "over"     INTEGER NOT NULL,
  bucket     TEXT NOT NULL CHECK (bucket IN ('0-5','6-10','11+')),
  points     INTEGER,                       -- NULL = not scored yet
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT predictions_unique UNIQUE (user_id, match_id, innings, "over")
);
CREATE INDEX IF NOT EXISTS predictions_match_over_idx ON predictions (match_id, innings, "over");
CREATE INDEX IF NOT EXISTS predictions_match_user_idx ON predictions (match_id, user_id);

CREATE TABLE IF NOT EXISTS chat_messages (
  id                INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id          TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  text              TEXT NOT NULL,
  moderation_status TEXT NOT NULL DEFAULT 'approved' CHECK (moderation_status IN ('approved','rejected')),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_match_id_idx ON chat_messages (match_id, id DESC);

CREATE TABLE IF NOT EXISTS commentary (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ball_id    INTEGER NOT NULL UNIQUE REFERENCES balls(id) ON DELETE CASCADE,
  text       TEXT NOT NULL,
  status     TEXT NOT NULL CHECK (status IN ('ai','fallback')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
