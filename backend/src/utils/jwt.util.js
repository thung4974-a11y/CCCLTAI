const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'touros_access_secret_super_secure_key_2026_jwt_token';
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'touros_refresh_secret_super_secure_key_2026_refresh_token';

const ACCESS_TOKEN_EXPIRES_IN = '15m';
const REFRESH_TOKEN_EXPIRES_IN = '7d';

/**
 * Generate Access Token (short-lived: 15 mins) & Refresh Token (long-lived: 7 days)
 */
function generateTokens(payload) {
  const userClaims = {
    id: payload.id,
    email: payload.email,
    role: payload.role,
    full_name: payload.full_name,
    department: payload.department,
  };

  const accessToken = jwt.sign(userClaims, JWT_SECRET, {
    expiresIn: ACCESS_TOKEN_EXPIRES_IN,
  });

  const refreshToken = jwt.sign({ id: payload.id }, JWT_REFRESH_SECRET, {
    expiresIn: REFRESH_TOKEN_EXPIRES_IN,
  });

  return { accessToken, refreshToken };
}

/**
 * Verify Access Token
 */
function verifyAccessToken(token) {
  try {
    return jwt.verify(token, JWT_SECRET);
  } catch (err) {
    return null;
  }
}

/**
 * Verify Refresh Token
 */
function verifyRefreshToken(token) {
  try {
    return jwt.verify(token, JWT_REFRESH_SECRET);
  } catch (err) {
    return null;
  }
}

module.exports = {
  generateTokens,
  verifyAccessToken,
  verifyRefreshToken,
  ACCESS_TOKEN_EXPIRES_IN,
  REFRESH_TOKEN_EXPIRES_IN,
};
