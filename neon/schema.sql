CREATE TABLE IF NOT EXISTS rsvp_responses (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  full_name varchar(120) NOT NULL,
  attendance boolean NOT NULL,
  drink text NOT NULL DEFAULT '',
  companion_names varchar(1000) NOT NULL DEFAULT '',
  has_children boolean,
  google_status text NOT NULL DEFAULT 'pending'
    CHECK (google_status IN ('pending', 'confirmed', 'unconfirmed'))
);

-- Для существующей таблицы: прежние ответы сохраняются.
ALTER TABLE rsvp_responses
  ADD COLUMN IF NOT EXISTS companion_names varchar(1000) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS has_children boolean;
