
const express = require('express');
const path = require('path');
const swaggerUi = require('swagger-ui-express');
const YAML = require('yaml');

// Імпортуємо маршрутизатори
const createItemsRouter = require('./routes/items');
const formsRouter = require('./routes/forms');

// Створюємо та налаштовуємо Express-застосунок
function createApp({ photosDir }) {
  const app = express();

  // Обробка JSON та даних HTML-форм
  app.use(express.json());
  app.use(express.urlencoded({ extended: false }));

  // Завантажуємо документацію OpenAPI
  const openApiPath = path.join(__dirname, '..', 'openapi.yaml');
  const openApiDocument = YAML.parse(
    require('fs').readFileSync(openApiPath, 'utf8')
  );

  // Підключаємо Swagger UI
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(openApiDocument));

  // Перевірка стану сервера
  app.get('/health', async (req, res, next) => {
    try {
      const db = require('./config/database');
      await db.one('SELECT 1');
      return res.status(200).json({
        status: 'ok',
        database: 'connected',
      });
    } catch (err) {
      return res.status(503).json({
        status: 'error',
        database: 'disconnected',
      });
    }
  });

  // Підключаємо маршрути HTML-форм
  app.use('/forms', formsRouter);

  // Підключаємо маршрути роботи з речами
  app.use('/items', createItemsRouter({ photosDir }));

  // Обробка невідомих маршрутів
  app.use((req, res) => {
    return res.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: 'Маршрут не знайдено',
      },
    });
  });

  // Загальний обробник помилок
  app.use((err, req, res, next) => {
    console.error(err);

    if (res.headersSent) {
      return next(err);
    }

    return res.status(err.statusCode || 500).json({
      error: {
        code: err.code || 'INTERNAL_SERVER_ERROR',
        message: err.statusCode
          ? err.message
          : 'Внутрішня помилка сервера',
      },
    });
  });

  return app;
}

// Експортуємо функцію створення застосунку
module.exports = createApp;
