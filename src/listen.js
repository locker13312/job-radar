// Слухає Telegram між перевірками вакансій (long polling): кнопка ⭐ і лайк → рядок у таблиці.
// Запуск: node src/listen.js <секунд>
const fs = require('fs');
const { P, readJson, readText, writeJson, tg, chatId } = require('./common');
const { addToSheet } = require('./sheet');

const LIKES = new Set(['👍', '❤', '❤️', '🔥', '⭐', '🌟', '💯', '🤩', '😍', '👏', '🏆', '⚡']);

async function star(cards, cid, chat, messageId, viaButton, cbId) {
  const card = cards[cid];
  if (!card) { if (cbId) await tg('answerCallbackQuery', { callback_query_id: cbId, text: 'Ця вакансія вже застаріла' }).catch(() => {}); return; }
  if (card.starred) { if (cbId) await tg('answerCallbackQuery', { callback_query_id: cbId, text: 'Вже в таблиці ✅' }).catch(() => {}); return; }
  const res = await addToSheet(card);
  card.starred = Date.now();
  const note = res === 'queued' ? '⭐ Збережено, додам у таблицю' : res === 'dup' ? '✅ Вже є в таблиці' : '✅ Додано в таблицю';
  if (cbId) await tg('answerCallbackQuery', { callback_query_id: cbId, text: note }).catch(() => {});
  if (viaButton && card.single) {
    await tg('editMessageReplyMarkup', {
      chat_id: chat, message_id: messageId,
      reply_markup: { inline_keyboard: [[{ text: '🚀 Подати зараз', url: card.link }], [{ text: note, callback_data: 'noop' }]] }
    }).catch(() => {});
  } else {
    await tg('sendMessage', { chat_id: chat, text: `${note}: ${card.title}${card.company ? ' · ' + card.company : ''}`, disable_notification: true }).catch(() => {});
  }
  console.log('starred', card.title, res);
}

(async () => {
  const until = Date.now() + Number(process.argv[2] || 60) * 1000;
  let offset = Number(readText(P.offset) || 0);
  while (Date.now() < until - 5000) {
    const wait = Math.max(1, Math.min(50, Math.floor((until - Date.now()) / 1000) - 5));
    let updates = [];
    try {
      updates = await tg('getUpdates', { offset, timeout: wait, allowed_updates: ['message', 'callback_query', 'message_reaction'] }, (wait + 15) * 1000);
    } catch (e) { console.warn(e.message); await new Promise(r => setTimeout(r, 5000)); continue; }
    if (!updates.length) continue;
    const cards = readJson(P.cards, {});
    for (const u of updates) {
      offset = u.update_id + 1;
      try {
        if (u.message && !readText(P.chat)) fs.writeFileSync(P.chat, String(u.message.chat.id) + '\n');
        const chat = chatId();
        if (u.callback_query) {
          const q = u.callback_query;
          const [kind, cid] = String(q.data || '').split(':');
          if (kind === 's') await star(cards, cid, chat, q.message.message_id, true, q.id);
          else await tg('answerCallbackQuery', { callback_query_id: q.id }).catch(() => {});
        }
        if (u.message_reaction) {
          const r = u.message_reaction;
          const liked = (r.new_reaction || []).some(x => LIKES.has(x.emoji));
          const cid = Object.keys(cards).find(k => cards[k].msg === r.message_id && cards[k].single);
          if (liked && cid) await star(cards, cid, chat, r.message_id, false);
        }
        if (u.message && /^\/start/.test(u.message.text || '')) {
          await tg('sendMessage', { chat_id: u.message.chat.id, text: '📡 Радар працює. Нові QA-вакансії приходять самі. Тисни ⭐ або лайкни вакансію, щоб додати її в таблицю.' });
        }
      } catch (e) { console.warn('update failed:', e.message); }
    }
    writeJson(P.cards, cards);
    fs.writeFileSync(P.offset, String(offset) + '\n');
  }
})().then(() => process.exit(0), e => { console.error(e); process.exit(0); });
