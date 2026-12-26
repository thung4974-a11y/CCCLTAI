const jwt = require("../utils/jwt");
const { can, ROLES } = require("../config/permissions");

function authenticate(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: "Missing token" });

  const payload = jwt.verify(token, process.env.JWT_SECRET || "dev-secret");
  if (!payload) return res.status(401).json({ error: "Invalid or expired token" });

  req.user = payload;
  next();
}

/** @deprecated prefer authorizePermission */
function authorize(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: "Unauthenticated" });
    if (roles.length && !roles.includes(req.user.role)) {
      return res.status(403).json({ error: "Forbidden" });
    }
    next();
  };
}

function authorizePermission(...permissions) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: "Unauthenticated" });
    const ok = permissions.some((p) => can(req.user.role, p));
    if (!ok) return res.status(403).json({ error: "Bạn không có quyền thực hiện thao tác này" });
    next();
  };
}

function authorizePayrollView(req, res, next) {
  return authorizePermission("payroll:view_all")(req, res, next);
}

module.exports = {
  authenticate,
  authorize,
  authorizePermission,
  authorizePayrollView,
  ROLES,
};
