const express = require('express');
const router = express.Router();
const { uploadBill } = require('../middlewares/upload.middleware');

/**
 * @route   POST /api/v1/upload/bill
 * @desc    Upload bill/receipt image or PDF document
 * @access  Public / Authenticated
 */
router.post('/bill', (req, res) => {
  uploadBill.single('bill')(req, res, (err) => {
    if (err) {
      return res.status(400).json({
        success: false,
        message: err.message || 'Lỗi khi tải lên tệp ảnh chứng từ!',
      });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng chọn tệp ảnh hoặc PDF hóa đơn cần tải lên!',
      });
    }

    const host = req.get('host');
    const protocol = req.protocol;
    const fileUrl = `${protocol}://${host}/uploads/bills/${req.file.filename}`;
    const relativeUrl = `/uploads/bills/${req.file.filename}`;

    return res.status(200).json({
      success: true,
      message: 'Tải lên chứng từ bill thành công!',
      file: {
        filename: req.file.filename,
        originalName: req.file.originalname,
        url: fileUrl,
        relativePath: relativeUrl,
        size: req.file.size,
        mimetype: req.file.mimetype,
      },
    });
  });
});

module.exports = router;
