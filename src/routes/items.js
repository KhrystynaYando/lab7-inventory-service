
const express = require('express');
const fs = require('fs');
const path = require('path');

const db = require('../config/database');
const createUpload = require('../middleware/upload');

const {
  parsePositiveIntId,
  formatItem,
  sendError,
  deletePhotoFile,
  escapeHtml,
  renderSearchResultPage,
} = require('../utils/helpers');

function createItemsRouter({ photosDir }) {
  const router = express.Router();
  const upload = createUpload(photosDir);

  // Пошук речі за ID через HTML-форму
  router.get('/search', async (req, res, next) => {
    try {
      const rawId = req.query.id;
      const includePhotoRaw = req.query.includePhoto;

      const includePhoto =
        includePhotoRaw === 'on' ||
        includePhotoRaw === '1' ||
        includePhotoRaw === 'true';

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

  // Для пошуку підтримується лише GET
  router.all('/search', (req, res) => {
    return sendError(
      res,
      405,
      'METHOD_NOT_ALLOWED',
      'Метод не підтримується для цього шляху',
      { Allow: 'GET' }
    );
  });

  // Реєстрація нової речі
  router.post('/', (req, res, next) => {
    upload.single('photo')(req, res, async (err) => {
      if (err) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return sendError(
            res,
            400,
            'FILE_TOO_LARGE',
            'Файл перевищує максимально допустимий розмір'
          );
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
        const rawName =
          req.body && typeof req.body.name === 'string'
            ? req.body.name.trim()
            : '';

        const rawDescription =
          req.body && typeof req.body.description === 'string'
            ? req.body.description.trim()
            : '';

        if (!rawName) {
          cleanupUploadedFile();
          return sendError(
            res,
            400,
            'VALIDATION_ERROR',
            "Поле 'name' є обов'язковим"
          );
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

        // Якщо запит надійшов з HTML-форми, повертаємо HTML
        if (
          req.accepts(['html', 'json']) === 'html' &&
          req.is('multipart/form-data')
        ) {
          return res.status(201).send(`<!DOCTYPE html>
<html lang="uk">
<head>
  <meta charset="UTF-8" />
  <title>Річ зареєстровано</title>
</head>
<body>
  <h1>Річ успішно зареєстровано</h1>
  <p><strong>ID:</strong> ${formatted.id}</p>
  <p><strong>Назва:</strong> ${escapeHtml(formatted.name)}</p>
  <p><strong>Опис:</strong> ${escapeHtml(formatted.description)}</p>
  ${
    formatted.photoUrl
      ? `<p><a href="${formatted.photoUrl}">Переглянути фото</a></p>`
      : '<p>Фото не додано</p>'
  }
  <p>
    <a href="/forms/register">Зареєструвати ще одну річ</a> |
    <a href="/forms/search">Пошук за ID</a>
  </p>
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

  // Отримання переліку всіх речей
  router.get('/', async (req, res, next) => {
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

  // Для /items підтримуються лише GET і POST
  router.all('/', (req, res) => {
    return sendError(
      res,
      405,
      'METHOD_NOT_ALLOWED',
      'Метод не підтримується для цього шляху',
      { Allow: 'GET, POST' }
    );
  });

  // Отримання фотографії речі
  router.get('/:id/photo', async (req, res, next) => {
    try {
      const id = parsePositiveIntId(req.params.id);

      if (!id) {
        return sendError(
          res,
          400,
          'INVALID_ID',
          'Ідентифікатор речі має бути додатним цілим числом'
        );
      }

      const row = await db.oneOrNone(
        `SELECT id, photo_filename, photo_mime
         FROM items
         WHERE id = $1`,
        [id]
      );

      if (!row) {
        return sendError(
          res,
          404,
          'NOT_FOUND',
          'Річ із вказаним ідентифікатором не знайдено'
        );
      }

      if (!row.photo_filename) {
        return sendError(
          res,
          404,
          'PHOTO_NOT_FOUND',
          'Для цієї речі фото ще не завантажене'
        );
      }

      const filePath = path.join(
        photosDir,
        path.basename(row.photo_filename)
      );

      if (!fs.existsSync(filePath)) {
        return sendError(
          res,
          404,
          'PHOTO_NOT_FOUND',
          'Файл фото не знайдено на диску'
        );
      }

      if (row.photo_mime) {
        res.type(row.photo_mime);
      }

      return res.status(200).sendFile(filePath);
    } catch (err) {
      return next(err);
    }
  });

  // Завантаження або заміна фотографії
  router.put('/:id/photo', async (req, res, next) => {
    const id = parsePositiveIntId(req.params.id);

    if (!id) {
      return sendError(
        res,
        400,
        'INVALID_ID',
        'Ідентифікатор речі має бути додатним цілим числом'
      );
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
      return sendError(
        res,
        404,
        'NOT_FOUND',
        'Річ із вказаним ідентифікатором не знайдено'
      );
    }

    upload.single('photo')(req, res, async (err) => {
      if (err) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return sendError(
            res,
            400,
            'FILE_TOO_LARGE',
            'Файл перевищує максимально допустимий розмір'
          );
        }

        if (err.statusCode === 400) {
          return sendError(res, 400, err.code || 'INVALID_FILE', err.message);
        }

        return next(err);
      }

      if (!req.file) {
        return sendError(
          res,
          400,
          'VALIDATION_ERROR',
          "Файл 'photo' є обов'язковим"
        );
      }

      try {
        const updated = await db.one(
          `UPDATE items
           SET photo_filename = $1, photo_mime = $2, updated_at = NOW()
           WHERE id = $3
           RETURNING id, name, description, photo_filename, photo_mime, created_at, updated_at`,
          [req.file.filename, req.file.mimetype, id]
        );

        if (
          existing.photo_filename &&
          existing.photo_filename !== req.file.filename
        ) {
          deletePhotoFile(existing.photo_filename, photosDir);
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

  // Для фотографій підтримуються лише GET і PUT
  router.all('/:id/photo', (req, res) => {
    return sendError(
      res,
      405,
      'METHOD_NOT_ALLOWED',
      'Метод не підтримується для цього шляху',
      { Allow: 'GET, PUT' }
    );
  });

  // Отримання інформації про одну річ
  router.get('/:id', async (req, res, next) => {
    try {
      const id = parsePositiveIntId(req.params.id);

      if (!id) {
        return sendError(
          res,
          400,
          'INVALID_ID',
          'Ідентифікатор речі має бути додатним цілим числом'
        );
      }

      const row = await db.oneOrNone(
        `SELECT id, name, description, photo_filename, photo_mime, created_at, updated_at
         FROM items
         WHERE id = $1`,
        [id]
      );

      if (!row) {
        return sendError(
          res,
          404,
          'NOT_FOUND',
          'Річ із вказаним ідентифікатором не знайдено'
        );
      }

      return res.status(200).json(formatItem(row));
    } catch (err) {
      return next(err);
    }
  });

  // Часткове оновлення назви або опису речі
  router.patch('/:id', async (req, res, next) => {
    try {
      const id = parsePositiveIntId(req.params.id);

      if (!id) {
        return sendError(
          res,
          400,
          'INVALID_ID',
          'Ідентифікатор речі має бути додатним цілим числом'
        );
      }

      const existing = await db.oneOrNone(
        `SELECT id, name, description, photo_filename, photo_mime, created_at, updated_at
         FROM items
         WHERE id = $1`,
        [id]
      );

      if (!existing) {
        return sendError(
          res,
          404,
          'NOT_FOUND',
          'Річ із вказаним ідентифікатором не знайдено'
        );
      }

      const body = req.body || {};

      const hasName = Object.prototype.hasOwnProperty.call(body, 'name');
      const hasDescription = Object.prototype.hasOwnProperty.call(
        body,
        'description'
      );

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
          return sendError(
            res,
            400,
            'VALIDATION_ERROR',
            "Поле 'name' не може бути порожнім"
          );
        }

        nextName = body.name.trim();
      }

      let nextDescription = existing.description;

      if (hasDescription) {
        if (typeof body.description !== 'string') {
          return sendError(
            res,
            400,
            'VALIDATION_ERROR',
            "Поле 'description' має бути рядком"
          );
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

  // Видалення речі та її фотографії
  router.delete('/:id', async (req, res, next) => {
    try {
      const id = parsePositiveIntId(req.params.id);

      if (!id) {
        return sendError(
          res,
          400,
          'INVALID_ID',
          'Ідентифікатор речі має бути додатним цілим числом'
        );
      }

      const deleted = await db.oneOrNone(
        `DELETE FROM items
         WHERE id = $1
         RETURNING id, photo_filename`,
        [id]
      );

      if (!deleted) {
        return sendError(
          res,
          404,
          'NOT_FOUND',
          'Річ із вказаним ідентифікатором не знайдено'
        );
      }

      deletePhotoFile(deleted.photo_filename, photosDir);

      return res.status(204).end();
    } catch (err) {
      return next(err);
    }
  });

  // Для /items/:id підтримуються лише GET, PATCH і DELETE
  router.all('/:id', (req, res) => {
    return sendError(
      res,
      405,
      'METHOD_NOT_ALLOWED',
      'Метод не підтримується для цього шляху',
      { Allow: 'GET, PATCH, DELETE' }
    );
  });

  return router;
}

module.exports = createItemsRouter;
