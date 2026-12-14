const SPREADSHEET_ID = '1ynbEFDvN3A0H0jgkxlnmvpAQGoYw1jSncE_xfhsL3PY';
const SHEET_NAME = 'Ответы';
const HEADERS = ['Дата отправки (МСК)', 'Имя и фамилия', 'Присутствие', 'Напиток', 'Дополнительные взрослые гости', 'Будут ли дети'];
const DRINKS = {
  'sparkling-wine': 'Шампанское / игристое',
  'white-wine': 'Белое вино',
  'red-wine': 'Красное вино',
  beer: 'Пиво',
  vodka: 'Водка',
  whisky: 'Виски',
  cognac: 'Коньяк',
  'non-alcoholic': 'Безалкогольные напитки',
};

// Запустить один раз из редактора: создаёт лист, заголовки и ключ для Vercel.
function setupRsvp() {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const book = SpreadsheetApp.openById(SPREADSHEET_ID);
    let sheet = book.getSheetByName(SHEET_NAME);
    if (!sheet) sheet = book.insertSheet(SHEET_NAME);
    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold');
      sheet.setFrozenRows(1);
      sheet.autoResizeColumns(1, HEADERS.length);
    } else {
      const current = sheet.getRange(1, 1, 1, HEADERS.length).getValues()[0];
      if (current.some((value, index) => index < 4
          ? value !== HEADERS[index]
          : value !== '' && value !== HEADERS[index])) {
        throw new Error('Лист «Ответы» уже содержит другие заголовки. Данные не изменены.');
      }
      // Дописываем только пустые новые заголовки; старые ответы и ключ сохраняются.
      for (let index = 4; index < HEADERS.length; index++) {
        if (current[index] === '') {
          sheet.getRange(1, index + 1, 1, 1).setValues([[HEADERS[index]]]).setFontWeight('bold');
        }
      }
    }
    const properties = PropertiesService.getScriptProperties();
    let secret = properties.getProperty('RSVP_SECRET');
    if (!secret) {
      secret = Utilities.getUuid() + Utilities.getUuid();
      properties.setProperty('RSVP_SECRET', secret);
    }
    console.log('Лист «Ответы» готов. Скопируйте следующий ключ только в переменную RSVP_SECRET проекта Vercel:');
    console.log(secret);
  } finally {
    lock.releaseLock();
  }
}

function jsonResponse(data) {
  return ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  let lock;
  try {
    const raw = e && e.postData && e.postData.contents;
    if (!raw || raw.length > 8192) return jsonResponse({ ok: false });
    const data = JSON.parse(raw);
    const secret = PropertiesService.getScriptProperties().getProperty('RSVP_SECRET');
    if (!secret || !data || data.secret !== secret) return jsonResponse({ ok: false });
    const name = typeof data.name === 'string' ? data.name.trim() : '';
    const companionNames = data.attendance === 'yes' ? (data.companionNames ?? '') : '';
    const hasChildren = data.attendance === 'yes' ? (data.hasChildren ?? null) : null;
    if (!name || name.length > 120 || /[\u0000-\u001f\u007f]/.test(name)
        || typeof companionNames !== 'string' || companionNames.length > 1000
        || /[\u0000-\u001f\u007f]/.test(companionNames)
        || (hasChildren !== null && !['yes', 'no'].includes(hasChildren))
        || !['yes', 'no'].includes(data.attendance)
        || (data.attendance === 'yes' && !Object.prototype.hasOwnProperty.call(DRINKS, data.drink))) {
      return jsonResponse({ ok: false });
    }
    lock = LockService.getScriptLock();
    lock.waitLock(10000);
    const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_NAME);
    if (!sheet) return jsonResponse({ ok: false });
    const current = sheet.getRange(1, 1, 1, HEADERS.length).getValues()[0];
    if (current.some((value, index) => value !== HEADERS[index])) return jsonResponse({ ok: false });
    // Апостроф сохраняет имя как текст, даже если оно начинается со знака формулы.
    sheet.getRange(sheet.getLastRow() + 1, 1, 1, HEADERS.length).setValues([[
      Utilities.formatDate(new Date(), 'Europe/Moscow', 'dd.MM.yyyy HH:mm:ss'),
      "'" + name,
      data.attendance === 'yes' ? 'Да' : 'Нет',
      data.attendance === 'yes' ? DRINKS[data.drink] : '',
      companionNames.trim() ? "'" + companionNames.trim() : '',
      hasChildren === null ? '' : hasChildren === 'yes' ? 'Да' : 'Нет',
    ]]);
    SpreadsheetApp.flush();
    return jsonResponse({ ok: true, schemaVersion: 2 });
  } catch {
    return jsonResponse({ ok: false });
  } finally {
    if (lock && lock.hasLock()) lock.releaseLock();
  }
}
