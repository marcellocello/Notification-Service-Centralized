-- Tabel untuk menyimpan credentials per project/app
-- FCM Service Account JSON dan SMTP config disimpan ter-encrypt (AES-256-GCM)

CREATE TABLE IF NOT EXISTS app_credentials (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  app_id        VARCHAR(100) NOT NULL UNIQUE,  -- identifier unik per project, e.g. "project-alpha"
  app_name      VARCHAR(200) NOT NULL,
  api_key       VARCHAR(255) NOT NULL UNIQUE,  -- key yang dipakai project untuk hit notification service

  -- FCM
  fcm_enabled         BOOLEAN NOT NULL DEFAULT false,
  fcm_credentials     TEXT,                   -- encrypted Service Account JSON
  fcm_project_id      VARCHAR(200),           -- untuk validasi / logging

  -- Email / SMTP
  smtp_enabled        BOOLEAN NOT NULL DEFAULT false,
  smtp_credentials    TEXT,                   -- encrypted: { host, port, user, pass }

  -- WhatsApp / SMS (opsional, bisa tambah provider lain)
  wa_enabled          BOOLEAN NOT NULL DEFAULT false,
  wa_credentials      TEXT,                   -- encrypted: { provider, api_key, ... }

  sms_enabled         BOOLEAN NOT NULL DEFAULT false,
  sms_credentials     TEXT,                   -- encrypted: { provider, api_key, ... }

  is_active     BOOLEAN NOT NULL DEFAULT true,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_app_credentials_app_id ON app_credentials(app_id);
CREATE INDEX IF NOT EXISTS idx_app_credentials_api_key ON app_credentials(api_key);