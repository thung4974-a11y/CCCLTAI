module.exports = function errorHandler(err, _req, res, _next) {
  // Ghi log chi tiết lỗi và câu SQL trên server console
  console.error('[SERVER_ERROR]', {
    message: err.message,
    code: err.code,
    sqlMessage: err.sqlMessage,
    sql: err.sql,
    stack: err.stack,
  });

  const status = err.status || 500;

  // Nếu là lỗi cơ sở dữ liệu / SQL, không trả nguyên văn lỗi SQL cho client
  const isSqlError = Boolean(err.sqlMessage || err.sql || (err.code && String(err.code).startsWith('ER_')));
  if (isSqlError) {
    return res.status(status).json({
      success: false,
      error: "Hệ thống gặp lỗi khi truy vấn cơ sở dữ liệu. Vui lòng liên hệ quản trị viên.",
      errorCode: err.code || "DB_ERROR",
      statusCode: status,
    });
  }

  res.status(status).json({
    success: false,
    error: err.message || "Internal Server Error",
    errorCode: err.code || "SERVER_ERROR",
    statusCode: status,
  });
};
