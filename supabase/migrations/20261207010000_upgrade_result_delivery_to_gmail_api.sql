ALTER TABLE journey_result_deliveries
  ALTER COLUMN recipient_email DROP NOT NULL,
  ALTER COLUMN next_attempt_at DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS pdf_data bytea,
  ADD COLUMN IF NOT EXISTS pdf_generated_at timestamptz,
  ADD COLUMN IF NOT EXISTS gmail_message_id text;

CREATE TABLE IF NOT EXISTS journey_gmail_credentials (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  refresh_token_encrypted text NOT NULL,
  sender_email text NOT NULL,
  connected_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
