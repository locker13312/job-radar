/**
 * Google Apps Script webhook: приймає вакансію від бота і дописує рядок у «Вакансії».
 * Встановлення: Розширення → Apps Script у таблиці → вставити → Deploy → New deployment →
 * Web app (Execute as: Me, Who has access: Anyone) → скопіювати URL →
 * GitHub Secret SHEET_WEBHOOK = <URL>. URL довгий і випадковий, тримай його лише в секретах.
 */
const SHEET = 'Вакансії';

function doPost(e) {
  if (!e || !e.postData) return out_('bad request');
  const d = JSON.parse(e.postData.contents);
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET);
  const last = sh.getLastRow();
  if (last > 1) {
    const links = sh.getRange(2, 8, last - 1, 1).getValues().map(r => String(r[0]));
    if (links.some(l => l && d.link && l.indexOf(d.link) >= 0)) return out_('dup');
  }
  sh.appendRow([d.company, d.role, 'Подати', d.date, d.rate, 'Подати (⭐ з бота)', '', d.link, d.channel, d.why]);
  return out_('ok');
}

function out_(s) { return ContentService.createTextOutput(s); }
