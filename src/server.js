
require('dotenv').config();

const fs = require('fs');
const path = require('path');
const { Command } = require('commander');

// Імпортуємо функцію створення застосунку
const createApp = require('./app');

// Налаштовуємо параметри командного рядка
const program = new Command();

program
  .requiredOption('--host <host>', 'Адреса сервера')
  .requiredOption('--port <port>', 'Порт сервера')
  .requiredOption('--photos-dir <path>', 'Шлях до папки з фотографіями');

program.parse(process.argv);

const options = program.opts();

// Перевіряємо коректність порту
const port = Number(options.port);

if (
  !Number.isInteger(port) ||
  port < 1 ||
  port > 65535
) {
  console.error('Помилка: порт має бути цілим числом від 1 до 65535.');
  process.exit(1);
}

// Визначаємо абсолютний шлях до папки фотографій
const photosDir = path.resolve(options.photosDir);

// Створюємо папку, якщо вона ще не існує
fs.mkdirSync(photosDir, { recursive: true });

// Створюємо Express-застосунок
const app = createApp({ photosDir });

// Запускаємо сервер
app.listen(port, options.host, () => {
  console.log(`Сервер запущено: http://${options.host}:${port}`);
  console.log(`Фотографії зберігаються в: ${photosDir}`);
});
