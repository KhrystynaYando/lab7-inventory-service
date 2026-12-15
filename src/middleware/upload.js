
const multer = require('multer');
const crypto = require('crypto');

// Дозволені формати фотографій та відповідні розширення
const ALLOWED_MIME_TO_EXT = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

// Створюємо налаштування завантаження файлів
function createUpload(photosDir) {
  // Визначаємо, куди та під якою назвою зберігати фотографії
  const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, photosDir),

    filename: (req, file, cb) => {
      const ext = ALLOWED_MIME_TO_EXT[file.mimetype] || '.bin';

      // Генеруємо унікальну назву файлу
      cb(null, `${Date.now()}-${crypto.randomUUID()}${ext}`);
    },
  });

  // Налаштовуємо Multer
  return multer({
    storage,

    // Максимальний розмір файлу — 10 МБ
    limits: { fileSize: 10 * 1024 * 1024 },

    // Перевіряємо формат завантажуваного файлу
    fileFilter: (req, file, cb) => {
      if (!ALLOWED_MIME_TO_EXT[file.mimetype]) {
        const err = new Error(
          'Дозволені лише зображення (JPEG, PNG, WEBP, GIF)'
        );

        err.statusCode = 400;
        err.code = 'INVALID_FILE_TYPE';

        return cb(err);
      }

      cb(null, true);
    },
  });
}

// Експортуємо функцію створення налаштувань Multer
module.exports = createUpload;
