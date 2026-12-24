// Спільне: стан у state/, Telegram API, картки вакансій для кнопки «В таблицю».
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const STATE = path.join(__dirname, '..', 'state');
const P = {
  seen: path.join(STATE, 'seen.json'),
  found: path.join(STATE, 'found.jsonl'),
  chat: path.join(STATE, 'chat_id.txt'),
  blocked: path.join(STATE, 'blocked_companies.txt'),
  cards: path.join(STATE, 'cards.json'),
  pending: path.join(STATE, 'pending.json'),
  night: path.join(STATE, 'night.json'),
  starred: path.join(STATE, 'starred.jsonl'),
  offset: path.join(STATE, 'tg_offset.txt'),
  digestLast: path.join(STATE, 'digest_last.txt')
};
const TOKEN = process.env.TELEGRAM_TOKEN;

const h16 = s => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const readText = f => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };
const writeJson = (f, v) => fs.writeFileSync(f, JSON.stringify(v));
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

async function tg(method, body, timeoutMs = 20000) {
  if (!TOKEN) throw new Error('TELEGRAM_TOKEN secret is missing');
  const r = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
    method: 'POST', signal: AbortSignal.timeout(timeoutMs),
    headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {})
  });
  const j = await r.json();
  if (!j.ok) {
    if (j.parameters && j.parameters.retry_after) {           // флуд-ліміт Telegram
      await new Promise(res => setTimeout(res, (j.parameters.retry_after + 1) * 1000));
      return tg(method, body, timeoutMs);
    }
    throw new Error(`Telegram ${method}: ${j.description}`);
  }
  return j.result;
}

function chatId() {
  return process.env.TELEGRAM_CHAT_ID || readText(P.chat) || null;
}

/** Ключ для дедупу: той самий пост у різних містах = одна вакансія. */
function dupKey(it) {
  const t = String(it.title).toLowerCase().replace(/\s+/g, ' ').trim();
  const c = String(it.company || '').toLowerCase().trim();
  return 'k:' + h16(t + '|' + c);
}

/** Коротка картка вакансії, щоб кнопка ⭐ знала, що писати в таблицю. */
function saveCard(cards, it, extra) {
  const id = h16(it.id).slice(0, 10);
  cards[id] = {
    t: Date.now(), company: it.company || '', title: it.title, link: it.link,
    location: it.location || '', source: it.ats ? 'сайт компанії' : it.source, ...extra
  };
  return id;
}

module.exports = { STATE, P, TOKEN, h16, readJson, readText, writeJson, esc, tg, chatId, dupKey, saveCard };
