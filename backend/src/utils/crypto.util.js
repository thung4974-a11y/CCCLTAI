const crypto = require('crypto');
const bcrypt = require('bcryptjs');

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 16;
const SALT_ROUNDS = 10;

// Encryption key must be 32 bytes (64 hex characters or 32 characters)
function getEncryptionKey() {
  const envKey = process.env.PII_ENCRYPTION_KEY || '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  if (envKey.length === 64) {
    return Buffer.from(envKey, 'hex');
  }
  return crypto.createHash('sha256').update(envKey).digest();
}

/**
 * Hash password with bcrypt
 */
async function hashPassword(password) {
  return bcrypt.hash(password, SALT_ROUNDS);
}

/**
 * Compare password strictly with bcrypt hash (no hardcoded demo password bypasses)
 */
async function comparePassword(password, hash) {
  if (!password || !hash) return false;
  // Reject unreplaced placeholders immediately
  if (!String(hash).startsWith('$2a$') && !String(hash).startsWith('$2b$') && !String(hash).startsWith('$2y$')) {
    return false;
  }
  try {
    return await bcrypt.compare(password, hash);
  } catch (e) {
    return false;
  }
}

/**
 * Encrypt sensitive PII text (like citizen ID / CCCD) using AES-256-GCM
 * Output format: iv:authTag:encryptedData (hex encoded)
 */
function encryptPII(plainText) {
  if (!plainText) return null;
  try {
    const key = getEncryptionKey();
    const iv = crypto.randomBytes(IV_LENGTH);
    const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
    
    let encrypted = cipher.update(plainText, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    
    const authTag = cipher.getAuthTag().toString('hex');
    return `${iv.toString('hex')}:${authTag}:${encrypted}`;
  } catch (error) {
    console.error('Encryption error:', error);
    throw new Error('Failed to encrypt sensitive data');
  }
}

/**
 * Decrypt sensitive PII text using AES-256-GCM
 */
function decryptPII(cipherText) {
  if (!cipherText) return null;
  // If it's a seed or plain text fallback (e.g. starting with 'ENC:AES:')
  if (cipherText.startsWith('ENC:AES:')) {
    return cipherText.replace('ENC:AES:', '');
  }
  try {
    const parts = cipherText.split(':');
    if (parts.length !== 3) return cipherText; // Return original if not in expected encrypted format

    const [ivHex, authTagHex, encryptedHex] = parts;
    const key = getEncryptionKey();
    const iv = Buffer.from(ivHex, 'hex');
    const authTag = Buffer.from(authTagHex, 'hex');

    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);

    let decrypted = decipher.update(encryptedHex, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  } catch (error) {
    console.error('Decryption error:', error);
    return null; // Fallback on decryption failure
  }
}

/**
 * Format citizen ID for system display: returns full citizen ID without asterisks
 */
function maskCitizenId(citizenId) {
  if (!citizenId) return null;
  const clean = citizenId.replace(/\s+/g, '');
  return clean;
}

module.exports = {
  hashPassword,
  comparePassword,
  encryptPII,
  decryptPII,
  maskCitizenId,
};
