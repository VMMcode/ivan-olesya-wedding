CREATE TABLE IF NOT EXISTS rsvp_responses (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  full_name varchar(120) NOT NULL,
  attendance boolean NOT NULL,
  drink text NOT NULL DEFAULT '',
  google_status text NOT NULL DEFAULT 'pending'
    CHECK (google_status IN ('pending', 'confirmed', 'unconfirmed'))
);
