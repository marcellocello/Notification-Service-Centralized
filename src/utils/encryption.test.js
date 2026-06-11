'use strict'

/**
 * File ini dual purpose:
 * 1. Unit test encryption utility
 * 2. CLI helper: node src/utils/encryption.test.js encrypt '{"type":"service_account",...}'
 */

require('dotenv').config()
const { encrypt, decrypt, encryptServiceAccount, decryptServiceAccount } = require('./encryption')

const MASTER_KEY = process.env.ENCRYPTION_MASTER_KEY || 'test-master-key-minimum-32-chars!!'

// ── CLI mode ──────────────────────────────────────────────────────────────────
const [,, command, input] = process.argv

if (command === 'encrypt' && input) {
  try {
    let data
    try { data = JSON.parse(input) } catch { data = input }
    const result = encrypt(data, MASTER_KEY)
    console.log('\nEncrypted result:')
    console.log(result)
    console.log('\nSimpan string ini ke kolom credentials di tabel app_credentials')
  } catch (err) {
    console.error('Gagal encrypt:', err.message)
    process.exit(1)
  }
  process.exit(0)
}

if (command === 'decrypt' && input) {
  try {
    const result = decrypt(input, MASTER_KEY)
    console.log('\nDecrypted result:')
    console.log(typeof result === 'object' ? JSON.stringify(result, null, 2) : result)
  } catch (err) {
    console.error('Gagal decrypt:', err.message)
    process.exit(1)
  }
  process.exit(0)
}

// ── Unit test mode ────────────────────────────────────────────────────────────
console.log('Running encryption tests...\n')

let passed = 0
let failed = 0

function assert(label, condition) {
  if (condition) {
    console.log(`  ✓ ${label}`)
    passed++
  } else {
    console.error(`  ✗ ${label}`)
    failed++
  }
}

// Test 1: string biasa
{
  const original = 'smtp-password-rahasia'
  const enc = encrypt(original, MASTER_KEY)
  const dec = decrypt(enc, MASTER_KEY)
  assert('encrypt/decrypt string', dec === original)
  assert('hasil encrypt bukan plaintext', !enc.includes(original))
  assert('format iv:authTag:ciphertext', enc.split(':').length === 3)
}

// Test 2: object (FCM service account)
{
  const serviceAccount = {
    type: 'service_account',
    project_id: 'my-project',
    private_key: '-----BEGIN RSA PRIVATE KEY-----\nfakekey\n-----END RSA PRIVATE KEY-----',
    client_email: 'firebase@my-project.iam.gserviceaccount.com',
  }
  const enc = encryptServiceAccount(serviceAccount, MASTER_KEY)
  const dec = decryptServiceAccount(enc, MASTER_KEY)
  assert('encrypt/decrypt service account JSON', dec.project_id === serviceAccount.project_id)
  assert('private_key intact setelah decrypt', dec.private_key === serviceAccount.private_key)
}

// Test 3: IV selalu random (tiap encrypt beda hasilnya)
{
  const data = 'same-input'
  const enc1 = encrypt(data, MASTER_KEY)
  const enc2 = encrypt(data, MASTER_KEY)
  assert('IV random — dua encrypt sama beda hasilnya', enc1 !== enc2)
}

// Test 4: tamper detection (auth tag)
{
  const enc = encrypt('data-asli', MASTER_KEY)
  const parts = enc.split(':')
  parts[2] = parts[2].slice(0, -4) + 'ffff' // tamper ciphertext
  const tampered = parts.join(':')
  let detected = false
  try { decrypt(tampered, MASTER_KEY) } catch { detected = true }
  assert('tamper terdeteksi via auth tag', detected)
}

// Test 5: wrong key
{
  const enc = encrypt('rahasia', MASTER_KEY)
  let rejected = false
  try { decrypt(enc, 'wrong-master-key') } catch { rejected = true }
  assert('decrypt dengan key salah ditolak', rejected)
}

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)