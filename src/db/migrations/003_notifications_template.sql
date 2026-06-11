-- Tabel template notifikasi per app
-- Tiap channel (email, fcm, sms) punya template sendiri
-- Variabel di template pakai format {{variable_name}}

CREATE TABLE IF NOT EXISTS notification_templates (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  app_id      VARCHAR(100) NOT NULL REFERENCES app_credentials(app_id) ON DELETE CASCADE,
  name        VARCHAR(200) NOT NULL,           -- e.g. "order_confirmed", "otp_verification"
  channel     VARCHAR(20) NOT NULL,            -- 'email' | 'fcm' | 'sms' | 'wa'
  language    VARCHAR(10) NOT NULL DEFAULT 'id', -- 'id' | 'en'

  -- Email
  subject     TEXT,                            -- subject email, support {{variable}}
  body_html   TEXT,                            -- HTML body email
  body_text   TEXT,                            -- plain text fallback

  -- FCM / SMS / WA
  title       VARCHAR(255),                    -- judul push notification
  body        TEXT,                            -- body push / SMS / WA

  -- FCM extras
  image_url   TEXT,
  click_action VARCHAR(255),

  is_active   BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE(app_id, name, channel, language)
);

CREATE INDEX IF NOT EXISTS idx_templates_app_id ON notification_templates(app_id);
CREATE INDEX IF NOT EXISTS idx_templates_lookup ON notification_templates(app_id, name, channel, language);