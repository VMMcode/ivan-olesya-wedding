-- Для существующей таблицы: прежние ответы сохраняются.
ALTER TABLE rsvp_responses
  ADD COLUMN IF NOT EXISTS companion_names varchar(1000) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS has_children boolean;
