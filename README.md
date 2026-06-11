# Notification Service

Centralized notification service untuk mengirim email, FCM push notification, SMS, dan WhatsApp dari multiple project/aplikasi ke satu service terpusat.

---

## Arsitektur

```
Project A ──┐
Project B ──┼──► POST /notification/send ──► BullMQ Queue ──► Worker ──► Email / FCM / SMS / WA
Project C ──┘         (Fastify API)              (Redis)
```

Tiap project cukup hit satu endpoint dengan API key. Urusan credentials, retry, dan delivery ada di notification service.

---

## Flow Notifikasi

### Happy path (berhasil terkirim)

```
[Project] POST /notification/send
    │
    ▼
[Auth Plugin] Validasi X-Api-Key
    │  ✓ valid → lanjut
    │  ✗ invalid → 401 Unauthorized
    │
    ▼
[Rate Limit] Cek limit per app_id (default 100 req/menit)
    │  ✓ belum limit → lanjut
    │  ✗ over limit → 429 Too Many Requests
    │
    ▼
[Route Handler] Validasi request body (channel, recipient, template/body)
    │  ✗ validation error → 400 Bad Request
    │
    ▼
[Idempotency Check] Kalau ada request_id, cek apakah sudah pernah diproses
    │  ✓ belum ada → lanjut
    │  sudah ada → 200 return status existing (tidak diproses ulang)
    │
    ▼
[PostgreSQL] INSERT notification_logs → status: "queued"
    │
    ▼
[BullMQ] Push job ke Redis queue
    │
    ▼
[Response ke Project] 202 Accepted { notification_id, job_id }
    │
    │  (async — project tidak perlu tunggu)
    │
    ▼
[Worker] Pick up job dari queue
    │
    ▼
[PostgreSQL] UPDATE status → "processing", attempts +1
    │
    ▼
[Worker] Ambil credentials dari DB (fcm_credentials / smtp_credentials)
    │
    ▼
[Template Service] Kalau pakai template: ambil dari DB, render {{variable}}
    │
    ▼
[FCM / Email Service] Kirim ke provider
    │
    ▼
[PostgreSQL] UPDATE status → "sent", sent_at: NOW()
    │
    ▼
[Project] Poll GET /notification/status/:id → status: "sent"
```

### Gagal dengan retry

```
[Worker] Kirim ke provider → GAGAL (timeout, credentials salah, dll)
    │
    ▼
[BullMQ] Tandai job failed, jadwalkan retry dengan exponential backoff
    │  attempt 1 gagal → retry setelah 5 detik
    │  attempt 2 gagal → retry setelah 10 detik
    │  attempt 3 gagal → tidak ada retry lagi
    │
    ▼ (setelah attempt ke-3 gagal)
[PostgreSQL] UPDATE status → "failed", failed_at: NOW(), last_error: pesan error
    │
    ▼
[Project] Poll GET /notification/status/:id → status: "failed", last_error: "..."
```

### Channel tidak aktif

```
[Route Handler] Cek fcm_enabled / smtp_enabled di app_credentials
    │  ✗ false → 422 Unprocessable Entity
    │           { "error": "Channel 'email' tidak aktif untuk app 'x'" }
    │
    │  (job tidak masuk queue, tidak ada entry di notification_logs)
```

---

## Status Lifecycle

```
queued → processing → sent
                   ↘ failed
```

| Status | Di-set oleh | Kapan |
|---|---|---|
| `queued` | Route handler | Request masuk dan berhasil di-push ke queue |
| `processing` | Worker | Worker mulai mengerjakan job |
| `sent` | Worker (setelah service berhasil) | Provider confirm menerima — SMTP accepted / FCM message ID diterima |
| `failed` | Worker (event `failed`) | Semua attempt habis (default 3x) dan semua gagal |

**Catatan penting tentang status `sent`:**
`sent` berarti provider sudah **menerima** notifikasi untuk di-deliver — bukan berarti sudah dibaca atau sampai ke device. Kasus seperti email bounce setelah diterima SMTP, atau FCM token tidak valid yang baru diketahui saat delivery, tidak akan mengubah status di sini. Untuk delivery tracking lebih dalam perlu webhook dari provider (misal SendGrid event webhook).

---

## Tech Stack

| Komponen | Teknologi |
|---|---|
| API Server | Node.js + Fastify |
| Queue | BullMQ + Redis |
| Database | PostgreSQL |
| Push Notification | Firebase Admin SDK (FCM) |
| Email | Nodemailer (SMTP) |
| Enkripsi credentials | AES-256-GCM |
| Deployment | Docker + Docker Compose |

---

## Struktur Folder

```
notification-service/
├── Dockerfile
├── docker-compose.yml
├── .env.example
├── package.json
└── src/
    ├── app.js                          ← Fastify instance, register plugins & routes
    ├── server.js                       ← Entry point, graceful shutdown
    ├── config/
    │   ├── index.js                    ← Semua env vars dengan validasi
    │   └── database.js                 ← pg pool + redis client
    ├── plugins/
    │   ├── auth.js                     ← Validasi X-Api-Key per request
    │   └── rate-limit.js               ← Rate limit per app_id via Redis
    ├── routes/
    │   ├── health.js                   ← GET /health
    │   └── notification.js             ← POST /notification/send, GET /notification/status/:id
    ├── jobs/
    │   └── notification.queue.js       ← BullMQ queue definition
    ├── workers/
    │   └── notification.worker.js      ← BullMQ worker, dispatch ke services
    ├── services/
    │   ├── template.service.js         ← Render template {{variable}} dari DB
    │   ├── fcm.service.js              ← Kirim FCM via Firebase Admin SDK
    │   └── email.service.js            ← Kirim email via SMTP
    ├── db/
    │   ├── migrate.js                  ← Migration runner
    │   ├── seed.js                     ← Seed data untuk development
    │   └── migrations/
    │       ├── 001_app_credentials.sql
    │       ├── 002_notification_templates.sql
    │       └── 003_notification_logs.sql
    └── utils/
        ├── encryption.js               ← AES-256-GCM encrypt/decrypt
        └── encryption.test.js          ← Unit test + CLI helper encrypt
```

---

## Setup & Instalasi

### 1. Clone dan install dependencies

```bash
git clone <repo-url>
cd notification-service-centralized
npm install
```

### 2. Buat file `.env`

```bash
cp .env.example .env
```

Generate `ENCRYPTION_MASTER_KEY`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Edit `.env` dan isi semua nilai:

```env
PORT=3000
NODE_ENV=production

# PostgreSQL
DATABASE_URL=postgresql://postgres_user:postgres_password@postgres:5432/postgres_db
DATABASE_URL_LOCAL=postgresql://postgres_user:postgres_password@localhost:5433/postgres_db
POSTGRES_USER=postgres_user
POSTGRES_PASSWORD=postgres_password
POSTGRES_DB=postgres_db

# Redis
REDIS_URL=redis://redis:6379

# Encryption
ENCRYPTION_MASTER_KEY=

# Queue
QUEUE_NAME=notifications
WORKER_CONCURRENCY=10
JOB_MAX_ATTEMPTS=3
JOB_BACKOFF_DELAY_MS=5000

# Rate limit
RATE_LIMIT_MAX=100
RATE_LIMIT_WINDOW=1 minute

# BUllBoard
BULLBOARD_ENABLED=false
BULLBOARD_USER=user_bull
BULLBOARD_PASS=password_bull
```

### 3. Jalankan migration

```bash
docker compose run --rm migrate
```

### 4. Start service

```bash
docker compose up -d api worker
```

### 5. Verifikasi

```bash
curl http://localhost:3000/health
```

Response yang diharapkan:

```json
{
  "status": "ok",
  "timestamp": "2026-01-01T00:00:00.000Z",
  "checks": {
    "postgres": "ok",
    "redis": "ok"
  }
}
```

---

## Onboarding Project Baru

### Step 1 — Encrypt SMTP credentials

```bash
node src/utils/encryption.test.js encrypt '{"host":"smtp.gmail.com","port":587,"secure":false,"user":"noreply@domain.com","pass":"app-password"}'
```

Untuk Gmail, `pass` harus **App Password** (bukan password biasa). Generate di: https://myaccount.google.com/apppasswords

Output berupa string format `iv:authTag:ciphertext`. Simpan string ini.

### Step 2 — Encrypt FCM Service Account JSON

Download Service Account JSON dari Firebase Console:
`Project Settings → Service Accounts → Generate new private key`

Lalu encrypt:

```bash
node src/utils/encryption.test.js encrypt '{"type":"service_account","project_id":"nama-project","private_key_id":"...","private_key":"-----BEGIN RSA PRIVATE KEY-----\n...\n-----END RSA PRIVATE KEY-----\n","client_email":"firebase-adminsdk@nama-project.iam.gserviceaccount.com","client_id":"...","auth_uri":"https://accounts.google.com/o/oauth2/auth","token_uri":"https://oauth2.googleapis.com/token"}'
```

> **Tips:** Kalau JSON-nya panjang, simpan dulu ke file lalu encrypt via script terpisah:
>
> ```bash
> node -e "
> require('dotenv').config()
> const { encrypt } = require('./src/utils/encryption')
> const fs = require('fs')
> const sa = JSON.parse(fs.readFileSync('./service-account.json', 'utf8'))
> console.log(encrypt(sa, process.env.ENCRYPTION_MASTER_KEY))
> "
> ```

### Step 3 — Insert ke database

```bash
docker exec -it notif-postgres psql -U notif_user -d notification_db
```

```sql
INSERT INTO app_credentials (
  app_id,
  app_name,
  api_key,
  fcm_enabled,
  fcm_credentials,
  fcm_project_id,
  smtp_enabled,
  smtp_credentials
) VALUES (
  'nama-project',                    -- identifier unik, huruf kecil + strip
  'Nama Project (readable)',
  'api-key-yang-akan-dipakai',       -- bebas, tapi harus unik
  true,                              -- false kalau tidak pakai FCM
  'HASIL_ENCRYPT_FCM_DISINI',        -- null kalau tidak pakai FCM
  'firebase-project-id',             -- null kalau tidak pakai FCM
  true,                              -- false kalau tidak pakai email
  'HASIL_ENCRYPT_SMTP_DISINI'        -- null kalau tidak pakai email
);
\q
```

### Step 4 — Restart API (clear credentials cache)

```bash
docker compose restart api
```

Cache credentials di memory TTL 5 menit. Restart untuk efek langsung.

### Step 5 — Test kirim notifikasi

```bash
# Test email
curl -X POST http://localhost:3000/notification/send \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: api-key-yang-dipakai" \
  -d '{
    "channel": "email",
    "recipient": "example@gmail.com",
    "template": "template_name",
    "data": {}
  }'

# Test FCM
curl -X POST http://localhost:3000/notification/send \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: api-key-yang-dipakai" \
  -d '{
    "channel": "fcm",
    "recipient": "DEVICE_FCM_TOKEN_DISINI",
    "title": "Test Push",
    "body": "Halo dari notification service!"
  }'
```

---

## API Reference

### Authentication

Semua request (kecuali `/health`) wajib menyertakan header:

```
X-Api-Key: api-key-project
```

### `GET /health`

Cek status service, postgres, dan redis.

**Response 200:**
```json
{
  "status": "ok",
  "timestamp": "2026-01-01T00:00:00.000Z",
  "checks": {
    "postgres": "ok",
    "redis": "ok"
  }
}
```

---

### `POST /notification/send`

Kirim notifikasi ke queue.

**Headers:**
```
Content-Type: application/json
X-Api-Key: api-key-project
```

**Body:**

| Field | Tipe | Wajib | Keterangan |
|---|---|---|---|
| `channel` | string | ✅ | `email` / `fcm` / `sms` / `wa` |
| `recipient` | string | ✅ | Email address / FCM device token / nomor HP |
| `template` | string | ✅* | Nama template dari DB |
| `body` | string | ✅* | Raw body (kalau tidak pakai template) |
| `subject` | string | — | Subject email (raw, tanpa template) |
| `title` | string | — | Judul push notification (raw) |
| `language` | string | — | `id` (default) / `en` |
| `data` | object | — | Variabel untuk mengisi template |
| `request_id` | string | — | Idempotency key — request duplikat di-skip |
| `image_url` | string | — | Khusus FCM |
| `click_action` | string | — | Khusus FCM |
| `fcm_data` | object | — | Custom data payload FCM |

*Wajib salah satu: `template` atau `body`

**Response 202:**
```json
{
  "message": "Notifikasi berhasil di-queue",
  "notification_id": "uuid",
  "job_id": "1"
}
```

**Contoh dengan template:**
```json
{
  "channel": "email",
  "recipient": "user@email.com",
  "template": "otp_verification",
  "language": "id",
  "data": {
    "name": "Budi",
    "otp_code": "123456",
    "expires_in": "5"
  },
  "request_id": "unique-request-id-123"
}
```

---

### `GET /notification/status/:id`

Cek status notifikasi berdasarkan `notification_id`.

**Response 200:**
```json
{
  "id": "uuid",
  "channel": "email",
  "recipient": "user@email.com",
  "template_name": "otp_verification",
  "status": "sent",
  "attempts": 1,
  "last_error": null,
  "queued_at": "2026-01-01T00:00:00.000Z",
  "sent_at": "2026-01-01T00:00:01.000Z",
  "failed_at": null
}
```

**Status lifecycle:**
```
queued → processing → sent
                   → failed (setelah max attempts)
```

---

## Template

Template disimpan di tabel `notification_templates`. Variabel menggunakan format `{{nama_variabel}}`.

### Insert template via psql

```sql
-- Template email
INSERT INTO notification_templates
  (app_id, name, channel, language, subject, body_html, body_text)
VALUES (
  'nama-project',
  'otp_verification',
  'email',
  'id',
  'Kode OTP Anda — {{otp_code}}',
  '<p>Halo <strong>{{name}}</strong>,</p><p>Kode OTP: <strong>{{otp_code}}</strong></p><p>Berlaku {{expires_in}} menit.</p>',
  'Halo {{name}}, Kode OTP: {{otp_code}}. Berlaku {{expires_in}} menit.'
);

-- Template FCM untuk notifikasi yang sama
INSERT INTO notification_templates
  (app_id, name, channel, language, title, body)
VALUES (
  'nama-project',
  'otp_verification',
  'fcm',
  'id',
  'Kode OTP',
  'Kode OTP Anda: {{otp_code}} — berlaku {{expires_in}} menit'
);
```

Satu nama template bisa punya versi `email` dan `fcm` sekaligus — caller cukup kirim `"template": "otp_verification"` dengan channel yang sesuai.

---

## Update Credentials

Kalau SMTP password atau FCM Service Account perlu diganti:

```bash
# 1. Encrypt credentials baru
node src/utils/encryption.test.js encrypt '{"host":"...","pass":"password-baru"}'

# 2. Update di DB
docker exec -it notif-postgres psql -U notif_user -d notification_db
```

```sql
UPDATE app_credentials
SET smtp_credentials = 'HASIL_ENCRYPT_BARU'
WHERE app_id = 'nama-project';
\q
```

```bash
# 3. Restart API untuk clear cache
docker compose restart api worker
```

---

## Operasional

### Lihat logs

```bash
docker compose logs -f api       # logs API server
docker compose logs -f worker    # logs worker + status job
docker compose logs -f           # semua sekaligus
```

### Update kode

```bash
docker compose build
docker compose up -d api worker
```

### Tambah migration baru

Buat file baru di `src/db/migrations/` dengan format `004_nama_migration.sql`, lalu:

```bash
docker compose run --rm migrate
```

Migration runner idempotent — file yang sudah jalan di-skip otomatis.

### Backup database

```bash
docker exec notif-postgres pg_dump -U notif_user notification_db > backup_$(date +%Y%m%d).sql
```

### Reset semua (development)

```bash
docker compose down -v    # hapus container + volume
docker compose run --rm migrate
```

---

## Troubleshooting

| Error | Penyebab | Solusi |
|---|---|---|
| `API key wajib disertakan` | Header `X-Api-Key` tidak ada | Tambahkan header di request |
| `API key tidak valid` | API key salah atau app tidak aktif | Cek tabel `app_credentials` |
| `Channel 'x' tidak aktif` | `smtp_enabled` / `fcm_enabled` = false | Update kolom di `app_credentials` |
| `SMTP credentials belum dikonfigurasi` | Kolom `smtp_credentials` null | Insert hasil encrypt SMTP ke DB |
| `FCM credentials belum dikonfigurasi` | Kolom `fcm_credentials` null | Insert hasil encrypt FCM ke DB |
| Status `failed` setelah 3 attempts | Credentials salah atau provider error | Cek `last_error` di `notification_logs` |
| Cache tidak terupdate | In-memory cache TTL 5 menit | `docker compose restart api` |

---

## Security

- Credentials FCM dan SMTP **tidak pernah disimpan plaintext** — selalu ter-encrypt AES-256-GCM sebelum masuk DB
- `ENCRYPTION_MASTER_KEY` hanya ada di `.env` — tidak masuk ke DB atau log
- `.env` wajib masuk `.gitignore` — jangan pernah di-commit ke repository
- API key di-hash index di PostgreSQL — tidak bisa di-reverse dari DB dump
- Container jalan sebagai non-root user (`notif`)
- Rate limit per `app_id` mencegah abuse dari satu project