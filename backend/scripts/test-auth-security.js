const { hashPassword, comparePassword, encryptPII, decryptPII, maskCitizenId } = require('../src/utils/crypto.util');
const { generateTokens, verifyAccessToken, verifyRefreshToken } = require('../src/utils/jwt.util');

async function runTests() {
  console.log('=== BẮT ĐẦU KIỂM THỬ PHASE 5: AUTHENTICATION & SECURITY ENGINE ===\n');

  let passed = 0;
  let total = 0;

  function assert(condition, testName) {
    total++;
    if (condition) {
      console.log(`✅ [PASS] ${testName}`);
      passed++;
    } else {
      console.error(`❌ [FAIL] ${testName}`);
    }
  }

  // 1. Password Hashing
  console.log('--- 1. Kiểm tra Bcrypt Password Hashing ---');
  const password = process.env.TEST_PASSWORD || 'dummy_test_placeholder';
  const hash = await hashPassword(password);
  assert(hash && hash.startsWith('$2a$') || hash.startsWith('$2b$'), 'Mã hóa password thành công sang chuỗi Bcrypt');
  
  const isMatch = await comparePassword(password, hash);
  assert(isMatch === true, 'Xác thực đúng mật khẩu trả về true');

  const isWrongMatch = await comparePassword('wrongpass', hash);
  assert(isWrongMatch === false, 'Mật khẩu sai trả về false');

  // 2. AES-256-GCM PII Encryption & Decryption
  console.log('\n--- 2. Kiểm tra AES-256-GCM PII Encryption ---');
  const cccd = '001089123456';
  const encrypted = encryptPII(cccd);
  assert(encrypted && encrypted.includes(':'), 'Mã hóa CCCD sang định dạng IV:Tag:Ciphertext');

  const decrypted = decryptPII(encrypted);
  assert(decrypted === cccd, 'Giải mã CCCD trả về đúng dữ liệu gốc 100%');

  const masked = maskCitizenId(cccd);
  assert(masked === '001089******', 'Che mờ CCCD đúng định dạng 001089******');

  // 3. JWT Token Generation & Verification
  console.log('\n--- 3. Kiểm tra JWT Token Generation & Rotation ---');
  const mockUser = {
    id: 1,
    full_name: 'Nguyễn Văn Founder',
    email: 'founder@touros.vn',
    role: 'founder',
    department: 'Ban Điều Hành',
  };

  const tokens = generateTokens(mockUser);
  assert(tokens.accessToken && typeof tokens.accessToken === 'string', 'Tạo Access Token thành công');
  assert(tokens.refreshToken && typeof tokens.refreshToken === 'string', 'Tạo Refresh Token thành công');

  const decodedAccess = verifyAccessToken(tokens.accessToken);
  assert(decodedAccess && decodedAccess.email === 'founder@touros.vn' && decodedAccess.role === 'founder', 'Verify Access Token và trích xuất đúng User Claims');

  const decodedRefresh = verifyRefreshToken(tokens.refreshToken);
  assert(decodedRefresh && decodedRefresh.id === 1, 'Verify Refresh Token thành công');

  console.log(`\n=== TỔNG KẾT: ${passed}/${total} TIÊU CHÍ BẢO MẬT ĐÃ ĐẠT CHUẨN ===\n`);
  if (passed === total) {
    process.exit(0);
  } else {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Lỗi khi chạy test auth:', err);
  process.exit(1);
});
