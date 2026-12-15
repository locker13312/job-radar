// Запис вакансії в Google-таблицю через Apps Script webhook (секрет SHEET_WEBHOOK).
// Якщо вебхука немає, вакансія лягає в state/starred.jsonl, і її додасть вечірня синхронізація.
const fs = require('fs');
const { P } = require('./common');

async function addToSheet(card) {
  const today = new Date().toLocaleDateString('uk-UA', { timeZone: 'Europe/Kyiv', day: '2-digit', month: '2-digit' });
  const row = {
    company: card.company || '?', role: card.title, date: today, rate: card.rate || '',
    link: card.link, channel: card.channel || card.source || '', why: card.why || '⭐ з бота'
  };
  const url = process.env.SHEET_WEBHOOK;  // повний URL з ?key=…
  if (url) {
    try {
      const r = await fetch(url, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(row), signal: AbortSignal.timeout(30000), redirect: 'follow'
      });
      const text = (await r.text()).trim();
      if (text === 'ok' || text === 'dup') return text;
      console.warn('Sheet webhook answered:', text.slice(0, 200));
    } catch (e) { console.warn('Sheet webhook failed:', e.message); }
  }
  fs.appendFileSync(P.starred, JSON.stringify({ ...row, queued: new Date().toISOString() }) + '\n');
  return 'queued';
}

module.exports = { addToSheet };

/** Якщо вебхук з'явився, дописати в таблицю все, що чекало в черзі. */
async function flushQueue() {
  if (!process.env.SHEET_WEBHOOK || !fs.existsSync(P.starred)) return;
  const lines = fs.readFileSync(P.starred, 'utf8').split('\n').filter(Boolean);
  if (!lines.length) return;
  fs.writeFileSync(P.starred, '');
  for (const l of lines) {
    const row = JSON.parse(l);
    await addToSheet({ company: row.company, title: row.role, rate: row.rate, link: row.link, channel: row.channel, why: row.why });
  }
}
module.exports.flushQueue = flushQueue;
