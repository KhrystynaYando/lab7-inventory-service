# Сервіс інвентаризації (Лабораторна робота № 7)

## Швидкий старт
1. Клонуйте репозиторій і перейдіть у його теку.
2. Скопіюйте `.env.sample` у `.env` і заповніть свої значення.
3. Запустіть сервіси: `docker compose up --build`.
4. Відкрийте форми `/forms/register`, `/forms/search` або документацію `/docs`.

## Таблиця API

| № | Операція / Дія | Метод | Шлях | Content-Type запиту | Вхідні дані (path / query / body / file) | Коди стану та Content-Type відповіді |
|---|---|---|---|---|---|---|
| 1 | Форма реєстрації речі | `GET` | `/forms/register` | — | Немає | `200 OK` (`text/html`), `405` (`Allow: GET`), `500` |
| 2 | Створити річ (з форми або JSON/multipart) | `POST` | `/items` | `multipart/form-data` або `application/json` | `name` (string, обов'язково), `description` (string, опц.), `photo` (файл зображення, опц.) | `201 Created` (`Location: /items/{id}`, `application/json` або HTML для браузерної форми), `400`, `405` (`Allow: GET, POST`), `500` |
| 3 | Отримати список усіх речей | `GET` | `/items` | — | Немає | `200 OK` (`application/json` — масив об'єктів з `photoUrl`), `405` (`Allow: GET, POST`), `500` |
| 4 | Отримати одну річ за ID | `GET` | `/items/:id` | — | `id` (path, ціле число > 0) | `200 OK` (`application/json` з `photoUrl`), `400`, `404`, `405` (`Allow: GET, PATCH, DELETE`), `500` |
| 5 | Змінити назву та/або опис речі | `PATCH` | `/items/:id` | `application/json` або `application/x-www-form-urlencoded` | `id` (path), `name` (string, якщо передано — не порожній), `description` (string, опц.) | `200 OK` (`application/json`), `400`, `404`, `405` (`Allow: GET, PATCH, DELETE`), `500` |
| 6 | Отримати фото речі як зображення | `GET` | `/items/:id/photo` | — | `id` (path) | `200 OK` (`image/jpeg`, `image/png`, `image/webp`, `image/gif`), `400`, `404` (немає речі або фото), `405` (`Allow: GET, PUT`), `500` |
| 7 | Замінити фото речі | `PUT` | `/items/:id/photo` | `multipart/form-data` | `id` (path), `photo` (файл зображення, обов'язково) | `200 OK` (`application/json`), `400`, `404`, `405` (`Allow: GET, PUT`), `500` |
| 8 | Видалити річ з обліку | `DELETE` | `/items/:id` | — | `id` (path) | `204 No Content`, `400`, `404`, `405` (`Allow: GET, PATCH, DELETE`), `500` |
| 9 | Форма пошуку речі за ID | `GET` | `/forms/search` | — | Немає | `200 OK` (`text/html`), `405` (`Allow: GET`), `500` |
| 10 | Знайти річ за ID з форми | `GET` | `/items/search` | — | `id` (query, обов'язково), `includePhoto` (query, опц.: `'1'`/`'on'`/`'true'`) | `200 OK` (`text/html` з результатом і посиланням на фото при увімкненому прапорці), `400`, `404`, `405` (`Allow: GET`), `500` |
| 11 | Документація Swagger UI | `GET` | `/docs` | — | Немає | `200 OK` (`text/html`), `500` |

## Обґрунтування рішень проєктування API
- **Фото як підресурс:** JSON-відповідь про річ містить `photoUrl` (`/items/:id/photo`), а сам файл віддається окремим `GET`-запитом із `Content-Type` зображення, щоб браузер відображав його як картинку, а не пропонував завантажити.
- **Формати тіла:** форма з файлом надсилає `multipart/form-data`, форма без файлу — `application/x-www-form-urlencoded`, клієнт для часткового оновлення полів може надіслати `application/json`.
- **Методи та ідемпотентність:** `PATCH` обрано для часткової зміни назви/опису, а `PUT` — для заміни фото за відомою адресою `/items/:id/photo` (повторний `PUT` із тими ж даними залишає ресурс у тому самому стані).
- **Прапорець у формі пошуку:** при відправці `GET /items/search` увімкнений прапорець передає параметр у `req.query`, а вимкнений — не передається браузером у запиті взагалі.
- **Поля сервера:** `id`, `created_at` та `updated_at` формуються сервером/БД і не можуть змінюватися клієнтом.
- **Коди помилок та 405:** `404` — коли маршрут або ресурс не знайдено; `405` — коли метод не дозволений для існуючого шляху (обов'язково з заголовком `Allow`). Усі JSON-помилки мають єдиний формат `{"error": {"code": "...", "message": "..."}}`.