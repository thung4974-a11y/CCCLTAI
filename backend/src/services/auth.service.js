const db = require("../config/db");
const { verifyPassword, hashPassword } = require("../utils/crypto");
const jwt = require("../utils/jwt");

const SECRET = process.env.JWT_SECRET || "dev-secret";

exports.login = async (email, password) => {
  if (!email || !password) return null;
  const [rows] = await db.query(
    "SELECT id, full_name, email, role, password_hash FROM users WHERE email = ? LIMIT 1",
    [email]
  );
  const user = rows[0];
  if (!user || !user.password_hash) return null;
  if (!verifyPassword(password, user.password_hash)) return null;

  const token = jwt.sign(
    { id: user.id, email: user.email, role: user.role, full_name: user.full_name },
    SECRET
  );
  delete user.password_hash;
  return { user, token };
};

exports.hashPassword = hashPassword;
