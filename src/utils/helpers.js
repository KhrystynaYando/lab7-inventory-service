
const fs = require('fs');
const path = require('path');

// Перевіряє, чи є ID додатним цілим числом
function parsePositiveIntId(rawId) {
  if (!/^\d+$/.test(String(rawId ?? ''))) return null;

  const num = Number(rawId);

  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

// Перетворює рядок із бази даних у потрібний формат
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

// Формує відповідь із помилкою
function sendError(res, status, code, message, extraHeaders = {}) {
  Object.entries(extraHeaders).forEach(([k, v]) => res.set(k, v));

  return res.status(status).json({
    error: { code, message },
  });
}

// Видаляє фотографію з диска
function deletePhotoFile(filename, photosDir) {
  if (!filename) return;

  const fullPath = path.join(photosDir, path.basename(filename));

  fs.unlink(fullPath, () => {});
}

// Захищає HTML від вставлення небезпечного коду
function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Формує HTML-сторінку з результатом пошуку речі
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

// Експортуємо функції для використання в інших модулях
module.exports = {
  parsePositiveIntId,
  formatItem,
  sendError,
  deletePhotoFile,
  escapeHtml,
  renderSearchResultPage,
};
