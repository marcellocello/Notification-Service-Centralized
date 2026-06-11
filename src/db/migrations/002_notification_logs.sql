-- Tabel log semua notifikasi yang masuk dan statusnya
-- Ini yang jadi sumber data untuk monitoring & retry

CREATE TABLE IF NOT EXISTS notification_logs (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  app_id          VARCHAR(100) NOT NULL REFERENCES app_credentials(app_id),
  channel         VARCHAR(20) NOT NULL,
  template_name   VARCHAR(200),
  recipient       TEXT NOT NULL,
  subject         TEXT,
  title           TEXT,
  body            TEXT,
  data            JSONB,

  status          VARCHAR(20) NOT NULL DEFAULT 'queued',
  attempts        SMALLINT NOT NULL DEFAULT 0,
  max_attempts    SMALLINT NOT NULL DEFAULT 3,
  last_error      TEXT,

  job_id          VARCHAR(255),

  queued_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at    TIMESTAMPTZ,
  sent_at         TIMESTAMPTZ,
  failed_at       TIMESTAMPTZ,

  request_id      VARCHAR(255),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_logs_app_id        ON notification_logs(app_id);
CREATE INDEX IF NOT EXISTS idx_logs_status        ON notification_logs(status);
CREATE INDEX IF NOT EXISTS idx_logs_created_at    ON notification_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_logs_app_status    ON notification_logs(app_id, status);
CREATE INDEX IF NOT EXISTS idx_logs_request_id    ON notification_logs(request_id) WHERE request_id IS NOT NULL;

-- Add constraints only if they don't exist
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_status' AND conrelid = 'notification_logs'::regclass
  ) THEN
    ALTER TABLE notification_logs ADD CONSTRAINT chk_status CHECK (status IN ('queued', 'processing', 'sent', 'failed'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_channel' AND conrelid = 'notification_logs'::regclass
  ) THEN
    ALTER TABLE notification_logs ADD CONSTRAINT chk_channel CHECK (channel IN ('email', 'fcm', 'sms', 'wa'));
  END IF;
END $$;