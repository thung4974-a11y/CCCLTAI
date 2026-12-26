/**
 * Utility nén ảnh phía client trước khi tải lên server
 * Áp dụng cho ảnh (JPG, PNG, WEBP), giảm kích thước ảnh chụp điện thoại (5-15MB) xuống < 1-2MB.
 * Tệp PDF giữ nguyên không nén. Nếu PDF > 5MB, báo lỗi rõ ràng.
 */

export interface CompressResult {
  file: File;
  compressed: boolean;
  originalSize: number;
  finalSize: number;
}

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5MB
const TARGET_MAX_WIDTH = 1920;
const TARGET_MAX_HEIGHT = 1920;
const JPEG_QUALITY = 0.82;

export async function compressBillFile(file: File): Promise<CompressResult> {
  const originalSize = file.size;

  // 1. Kiểm tra nếu là tệp PDF
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    if (file.size > MAX_FILE_SIZE_BYTES) {
      throw new Error(
        `Tệp PDF "${file.name}" vượt quá dung lượng tối đa 5MB (${(file.size / (1024 * 1024)).toFixed(1)}MB). Vui lòng chọn tệp nhỏ hơn!`
      );
    }
    return {
      file,
      compressed: false,
      originalSize,
      finalSize: file.size,
    };
  }

  // 2. Kiểm tra nếu là file ảnh
  const isImage = file.type.startsWith('image/') || /\.(jpe?g|png|webp)$/i.test(file.name);
  if (!isImage) {
    throw new Error(`Định dạng tệp "${file.name}" không hợp lệ. Chỉ chấp nhận tệp hình ảnh (JPG, PNG, WEBP) hoặc PDF!`);
  }

  // Nếu ảnh đã nhỏ (< 500KB) và kích thước không quá lớn, có thể giữ nguyên nếu không vượt quá 5MB
  if (file.size <= 500 * 1024 && typeof window === 'undefined') {
    return {
      file,
      compressed: false,
      originalSize,
      finalSize: file.size,
    };
  }

  // Tiến hành resize & nén ảnh qua Canvas API
  try {
    const compressedBlob = await compressImageBlob(file, TARGET_MAX_WIDTH, TARGET_MAX_HEIGHT, JPEG_QUALITY);
    let finalBlob = compressedBlob;

    // Nếu sau khi nén chất lượng 0.82 vẫn > 5MB, thử nén thêm ở 1440px và chất lượng 0.7
    if (finalBlob.size > MAX_FILE_SIZE_BYTES) {
      finalBlob = await compressImageBlob(file, 1440, 1440, 0.7);
    }

    if (finalBlob.size > MAX_FILE_SIZE_BYTES) {
      throw new Error(`Tệp ảnh "${file.name}" quá lớn (${(finalBlob.size / (1024 * 1024)).toFixed(1)}MB sau khi nén). Vui lòng chọn ảnh khác!`);
    }

    const newFileName = file.name.replace(/\.[^.]+$/, '.jpg');
    const compressedFile = new File([finalBlob], newFileName, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    });

    return {
      file: compressedFile,
      compressed: true,
      originalSize,
      finalSize: compressedFile.size,
    };
  } catch (err: any) {
    // Nếu lỗi trong quá trình nén canvas (hoặc không hỗ trợ), kiểm tra kích thước gốc
    if (file.size > MAX_FILE_SIZE_BYTES) {
      throw new Error(`Tệp ảnh "${file.name}" vượt quá 5MB. Vui lòng chọn tệp nhỏ hơn!`);
    }
    return {
      file,
      compressed: false,
      originalSize,
      finalSize: file.size,
    };
  }
}

function compressImageBlob(
  file: File,
  maxWidth: number,
  maxHeight: number,
  quality: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        if (width > maxWidth || height > maxHeight) {
          const ratio = Math.min(maxWidth / width, maxHeight / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas 2D context không khả dụng'));
          return;
        }

        // Fill white background (useful for transparent PNGs converted to JPEG)
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);

        ctx.drawImage(img, 0, 0, width, height);

        canvas.toBlob(
          (blob) => {
            if (blob) {
              resolve(blob);
            } else {
              reject(new Error('Lỗi chuyển đổi ảnh sang định dạng nén'));
            }
          },
          'image/jpeg',
          quality
        );
      };
      img.onerror = () => reject(new Error('Không thể đọc dữ liệu ảnh'));
      img.src = e.target?.result as string;
    };
    reader.onerror = () => reject(new Error('Không thể đọc tệp từ máy'));
    reader.readAsDataURL(file);
  });
}
