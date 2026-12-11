require('dotenv').config();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Command } = require('commander');
const express = require('express');
const multer = require('multer');
const pgp = require('pg-promise')();
const YAML = require('yaml');
const swaggerUi = require('swagger-ui-express');

const program = new Command();
program
  .requiredOption('--host <host>', 'server host')
  .requiredOption('--port <port>', 'server port')
  .requiredOption('--photos-dir <dir>', 'directory for photo files');

program.parse(process.argv);
const opts = program.opts();

const port = Number(opts.port);
if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  console.error('Error: --port must be a valid integer between 1 and 65535');
  process.exit(1);
}

const photosDir = path.resolve(opts.photosDir);
fs.mkdirSync(photosDir, { recursive: true });

const db = pgp({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 5432),
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

const openApiPath = path.join(__dirname, '..', 'openapi.yaml');
const openApiSpec = YAML.parse(fs.readFileSync(openApiPath, 'utf8'));

const ALLOWED_MIME_TO_EXT = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, photosDir),
  filename: (req, file, cb) => {
    const ext = ALLOWED_MIME_TO_EXT[file.mimetype] || '.bin';
    cb(null, `${Date.now()}-${crypto.randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 МБ
  fileFilter: (req, file, cb) => {
    if (!ALLOWED_MIME_TO_EXT[file.mimetype]) {
      const err = new Error('Дозволені лише зображення (JPEG, PNG, WEBP, GIF)');
      err.statusCode = 400;
      err.code = 'INVALID_FILE_TYPE';
      return cb(err);
    }
    cb(null, true);
  },
});

function parsePositiveIntId(rawId) {
  if (!/^\d+$/.test(String(rawId ?? ''))) return null;
  const num = Number(rawId);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

function formatItem(row) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    photoUrl: row.photo_filename ? `/items/${row.id}/photo` : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function sendError(res, status, code, message, extraHeaders = {}) {
  Object.entries(extraHeaders).forEach(([k, v]) => res.set(k, v));
  return res.status(status).json({
    error: { code, message },
  });
}

function deletePhotoFile(filename) {
  if (!filename) return;
  const fullPath = path.join(photosDir, path.basename(filename));
  fs.unlink(fullPath, () => {});
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderSearchResultPage({ title, message, item, includePhoto }) {
  const photoBlock = includePhoto
    ? item && item.photoUrl
      ? `<p><strong>Посилання на фото:</strong> <a href="${escapeHtml(item.photoUrl)}">${escapeHtml(item.photoUrl)}</a></p>
         <p><img src="${escapeHtml(item.photoUrl)}" alt="Фото речі" style="max-width: 300px;" /></p>`
      : '<p><strong>Посилання на фото:</strong> фото для цієї речі відсутнє</p>'
    : '';

  const itemBlock = item
    ? `<p><strong>ID:</strong> ${item.id}</p>
       <p><strong>Назва:</strong> ${escapeHtml(item.name)}</p>
       <p><strong>Опис:</strong> ${escapeHtml(item.description)}</p>
       ${photoBlock}`
    : `<p>${escapeHtml(message)}</p>`;

  return `<!DOCTYPE html>
<html lang="uk">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
</head>
<body>
  <h1>${escapeHtml(title)}</h1>
  ${itemBlock}
  <p><a href="/forms/search">Новий пошук</a> | <a href="/forms/register">Реєстрація речі</a></p>
</body>
</html>`;
}

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

app.use('/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

app.get('/health', async (req, res, next) => {
  try {
    await db.one('SELECT 1 AS ok');
    res.json({ status: 'ok' });
  } catch (err) {
    next(err);
  }
});

app.get('/forms/register', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'register.html'));
});

app.all('/forms/register', (req, res) => {
  return sendError(res, 405, 'METHOD_NOT_ALLOWED', 'Метод не підтримується для цього шляху', {
    Allow: 'GET',
  });
});

app.get('/forms/search', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'search.html'));
});

app.all('/forms/search', (req, res) => {
  return sendError(res, 405, 'METHOD_NOT_ALLOWED', 'Метод не підтримується для цього шляху', {
    Allow: 'GET',
  });
});

app.get('/items/search', async (req, res, next) => {
  try {
    const rawId = req.query.id;
    const includePhotoRaw = req.query.includePhoto;
    const includePhoto =
      includePhotoRaw === 'on' || includePhotoRaw === '1' || includePhotoRaw === 'true';

    const id = parsePositiveIntId(rawId);
    if (!id) {
      return res.status(400).send(
        renderSearchResultPage({
          title: 'Некоректний запит',
          message: 'Вкажіть коректний числовий ідентифікатор речі (додатне ціле число).',
          item: null,
          includePhoto: false,
        })
      );
    }

    const row = await db.oneOrNone(
      `SELECT id, name, description, photo_filename, photo_mime, created_at, updated_at
       FROM items
       WHERE id = $1`,
      [id]
    );

    if (!row) {
      return res.status(404).send(
        renderSearchResultPage({
          title: 'Річ не знайдено',
          message: `Річ із ID ${id} відсутня в базі даних.`,
          item: null,
          includePhoto: false,
        })
      );
    }

    const formatted = formatItem(row);
    return res.status(200).send(
      renderSearchResultPage({
        title: 'Результат пошуку',
        message: '',
        item: formatted,
        includePhoto,
      })
    );
  } catch (err) {
    return next(err);
  }
});

app.all('/items/search', (req, res) => {
  return sendError(res, 405, 'METHOD_NOT_ALLOWED', 'Метод не підтримується для цього шляху', {
    Allow: 'GET',
  });
});

app.post('/items', (req, res, next) => {
  upload.single('photo')(req, res, async (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return sendError(res, 400, 'FILE_TOO_LARGE', 'Файл перевищує максимально допустимий розмір');
      }
      if (err.statusCode === 400) {
        return sendError(res, 400, err.code || 'INVALID_FILE', err.message);
      }
      return next(err);
    }

    const cleanupUploadedFile = () => {
      if (req.file && req.file.path) {
        fs.unlink(req.file.path, () => {});
      }
    };

    try {
      const rawName = req.body && typeof req.body.name === 'string' ? req.body.name.trim() : '';
      const rawDescription =
        req.body && typeof req.body.description === 'string' ? req.body.description.trim() : '';

      if (!rawName) {
        cleanupUploadedFile();
        return sendError(res, 400, 'VALIDATION_ERROR', "Поле 'name' є обов'язковим");
      }

      const photoFilename = req.file ? req.file.filename : null;
      const photoMime = req.file ? req.file.mimetype : null;

      const created = await db.one(
        `INSERT INTO items (name, description, photo_filename, photo_mime)
         VALUES ($1, $2, $3, $4)
         RETURNING id, name, description, photo_filename, photo_mime, created_at, updated_at`,
        [rawName, rawDescription, photoFilename, photoMime]
      );

      const formatted = formatItem(created);
      res.set('Location', `/items/${formatted.id}`);

      if (req.accepts(['html', 'json']) === 'html' && req.is('multipart/form-data')) {
        return res.status(201).send(`<!DOCTYPE html>
<html lang="uk">
<head><meta charset="UTF-8" /><title>Річ зареєстровано</title></head>
<body>
  <h1>Річ успішно зареєстровано</h1>
  <p><strong>ID:</strong> ${formatted.id}</p>
  <p><strong>Назва:</strong> ${escapeHtml(formatted.name)}</p>
  <p><strong>Опис:</strong> ${escapeHtml(formatted.description)}</p>
  ${formatted.photoUrl ? `<p><a href="${formatted.photoUrl}">Переглянути фото</a></p>` : '<p>Фото не додано</p>'}
  <p><a href="/forms/register">Зареєструвати ще одну річ</a> | <a href="/forms/search">Пошук за ID</a></p>
</body>
</html>`);
      }

      return res.status(201).json(formatted);
    } catch (dbErr) {
      cleanupUploadedFile();
      return next(dbErr);
    }
  });
});

app.get('/items', async (req, res, next) => {
  try {
    const rows = await db.any(
      `SELECT id, name, description, photo_filename, photo_mime, created_at, updated_at
       FROM items
       ORDER BY id ASC`
    );
    return res.status(200).json(rows.map(formatItem));
  } catch (err) {
    return next(err);
  }
});

app.all('/items', (req, res) => {
  return sendError(res, 405, 'METHOD_NOT_ALLOWED', 'Метод не підтримується для цього шляху', {
    Allow: 'GET, POST',
  });
});

app.get('/items/:id/photo', async (req, res, next) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      return sendError(res, 400, 'INVALID_ID', 'Ідентифікатор речі має бути додатним цілим числом');
    }

    const row = await db.oneOrNone(
      `SELECT id, photo_filename, photo_mime
       FROM items
       WHERE id = $1`,
      [id]
    );

    if (!row) {
      return sendError(res, 404, 'NOT_FOUND', 'Річ із вказаним ідентифікатором не знайдено');
    }

    if (!row.photo_filename) {
      return sendError(res, 404, 'PHOTO_NOT_FOUND', 'Для цієї речі фото ще не завантажене');
    }

    const filePath = path.join(photosDir, path.basename(row.photo_filename));
    if (!fs.existsSync(filePath)) {
      return sendError(res, 404, 'PHOTO_NOT_FOUND', 'Файл фото не знайдено на диску');
    }

    if (row.photo_mime) {
      res.type(row.photo_mime);
    }
    return res.status(200).sendFile(filePath);
  } catch (err) {
    return next(err);
  }
});

app.put('/items/:id/photo', async (req, res, next) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    return sendError(res, 400, 'INVALID_ID', 'Ідентифікатор речі має бути додатним цілим числом');
  }

  let existing;
  try {
    existing = await db.oneOrNone(
      `SELECT id, photo_filename
       FROM items
       WHERE id = $1`,
      [id]
    );
  } catch (err) {
    return next(err);
  }

  if (!existing) {
    return sendError(res, 404, 'NOT_FOUND', 'Річ із вказаним ідентифікатором не знайдено');
  }

  upload.single('photo')(req, res, async (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return sendError(res, 400, 'FILE_TOO_LARGE', 'Файл перевищує максимально допустимий розмір');
      }
      if (err.statusCode === 400) {
        return sendError(res, 400, err.code || 'INVALID_FILE', err.message);
      }
      return next(err);
    }

    if (!req.file) {
      return sendError(res, 400, 'VALIDATION_ERROR', "Файл 'photo' є обов'язковим");
    }

    try {
      const updated = await db.one(
        `UPDATE items
         SET photo_filename = $1, photo_mime = $2, updated_at = NOW()
         WHERE id = $3
         RETURNING id, name, description, photo_filename, photo_mime, created_at, updated_at`,
        [req.file.filename, req.file.mimetype, id]
      );

      if (existing.photo_filename && existing.photo_filename !== req.file.filename) {
        deletePhotoFile(existing.photo_filename);
      }

      return res.status(200).json(formatItem(updated));
    } catch (dbErr) {
      if (req.file && req.file.path) {
        fs.unlink(req.file.path, () => {});
      }
      return next(dbErr);
    }
  });
});

app.all('/items/:id/photo', (req, res) => {
  return sendError(res, 405, 'METHOD_NOT_ALLOWED', 'Метод не підтримується для цього шляху', {
    Allow: 'GET, PUT',
  });
});

app.get('/items/:id', async (req, res, next) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      return sendError(res, 400, 'INVALID_ID', 'Ідентифікатор речі має бути додатним цілим числом');
    }

    const row = await db.oneOrNone(
      `SELECT id, name, description, photo_filename, photo_mime, created_at, updated_at
       FROM items
       WHERE id = $1`,
      [id]
    );

    if (!row) {
      return sendError(res, 404, 'NOT_FOUND', 'Річ із вказаним ідентифікатором не знайдено');
    }

    return res.status(200).json(formatItem(row));
  } catch (err) {
    return next(err);
  }
});

app.patch('/items/:id', async (req, res, next) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      return sendError(res, 400, 'INVALID_ID', 'Ідентифікатор речі має бути додатним цілим числом');
    }

    const existing = await db.oneOrNone(
      `SELECT id, name, description, photo_filename, photo_mime, created_at, updated_at
       FROM items
       WHERE id = $1`,
      [id]
    );

    if (!existing) {
      return sendError(res, 404, 'NOT_FOUND', 'Річ із вказаним ідентифікатором не знайдено');
    }

    const body = req.body || {};
    const hasName = Object.prototype.hasOwnProperty.call(body, 'name');
    const hasDescription = Object.prototype.hasOwnProperty.call(body, 'description');

    if (!hasName && !hasDescription) {
      return sendError(
        res,
        400,
        'VALIDATION_ERROR',
        "Передайте принаймні одне поле для оновлення: 'name' або 'description'"
      );
    }

    let nextName = existing.name;
    if (hasName) {
      if (typeof body.name !== 'string' || !body.name.trim()) {
        return sendError(res, 400, 'VALIDATION_ERROR', "Поле 'name' не може бути порожнім");
      }
      nextName = body.name.trim();
    }

    let nextDescription = existing.description;
    if (hasDescription) {
      if (typeof body.description !== 'string') {
        return sendError(res, 400, 'VALIDATION_ERROR', "Поле 'description' має бути рядком");
      }
      nextDescription = body.description.trim();
    }

    const updated = await db.one(
      `UPDATE items
       SET name = $1, description = $2, updated_at = NOW()
       WHERE id = $3
       RETURNING id, name, description, photo_filename, photo_mime, created_at, updated_at`,
      [nextName, nextDescription, id]
    );

    return res.status(200).json(formatItem(updated));
  } catch (err) {
    return next(err);
  }
});

app.delete('/items/:id', async (req, res, next) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      return sendError(res, 400, 'INVALID_ID', 'Ідентифікатор речі має бути додатним цілим числом');
    }

    const deleted = await db.oneOrNone(
      `DELETE FROM items
       WHERE id = $1
       RETURNING id, photo_filename`,
      [id]
    );

    if (!deleted) {
      return sendError(res, 404, 'NOT_FOUND', 'Річ із вказаним ідентифікатором не знайдено');
    }

    deletePhotoFile(deleted.photo_filename);
    return res.status(204).end();
  } catch (err) {
    return next(err);
  }
});

app.all('/items/:id', (req, res) => {
  return sendError(res, 405, 'METHOD_NOT_ALLOWED', 'Метод не підтримується для цього шляху', {
    Allow: 'GET, PATCH, DELETE',
  });
});

app.use((req, res) => {
  return sendError(res, 404, 'NOT_FOUND', 'Ресурс не знайдено');
});

app.use((err, req, res, next) => {
  console.error(err);
  return sendError(res, 500, 'INTERNAL_ERROR', 'Internal server error');
});

app.listen(port, opts.host, () => {
  console.log(`Server listening on http://${opts.host}:${port}, photosDir=${photosDir}`);
});