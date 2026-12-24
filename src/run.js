// Job Radar: тягне вакансії з DOU, Djinni, LinkedIn і сайтів компаній, оцінює і шле в Telegram.
// Сильні збіги (бал 5+) приходять одразу окремими картками, решта — дайджестом раз на годину.
// Вночі (поза WORK_HOURS) лише збирає: сильні збіги чекають у state/night.json до ранку.
// Стан (бачені вакансії, картки, черги) зберігається в state/ і комітиться в репо.
const fs = require('fs');
const path = require('path');
const { fetchCompany, fetchBoards } = require('./ats');
const { CONFIG, isQuiet, shortPlace, parseRss, parseLinkedIn, evaluate, formatMessage, channelFor, openToUkraine, coverLetter, rateFor, friendlyNote, isAgency } = require('./lib');
const { flushQueue } = require('./sheet');
const { STATE, P, h16, readJson, readText, writeJson, esc, tg, chatId, dupKey, saveCard } = require('./common');

const DRY = process.argv.includes('--dry');
const DIGEST_EVERY_MIN = 55;
const DIGEST_MAX = 15;
const DIGEST_CHARS = 3500;   // ліміт повідомлення Telegram 4096

async function fetchFeed(f) {
  const ua = f.type === 'linkedin'
    ? 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
    : 'Mozilla/5.0 (job-radar; personal RSS reader)';
  const r = await fetch(f.url, { signal: AbortSignal.timeout(20000), headers: { 'user-agent': ua, 'accept-language': 'en-US,en;q=0.9' } });
  if (!r.ok) { await r.text().catch(() => {}); throw new Error(`${f.url} -> HTTP ${r.status}`); }
  const body = await r.text();
  return f.type === 'linkedin' ? parseLinkedIn(body) : parseRss(body, f.source);
}

async function main() {
  fs.mkdirSync(STATE, { recursive: true });
  const seen = readJson(P.seen, {});
  const blocked = readText(P.blocked).toLowerCase().split('\n').map(s => s.trim()).filter(s => s && !s.startsWith('#'));

  const items = [];
  let feedErrors = 0;
  let liChecked = false, liDue = false;
  for (const f of CONFIG.FEEDS) {
    if (f.type === 'linkedin') {
      // LinkedIn не частіше ніж раз на ~55 хв, щоб не ловити 429
      const LI = path.join(STATE, 'linkedin_last.txt');
      if (!liChecked) {
        liChecked = true;
        liDue = Date.now() - Number(readText(LI) || 0) > 55 * 60e3;
        if (liDue) fs.writeFileSync(LI, String(Date.now()) + '\n');
      }
      if (!liDue) continue;
      await new Promise(r => setTimeout(r, 4000));
    }
    try { const got = await fetchFeed(f); console.log(`${f.source} ${f.url}: ${got.length} items`); items.push(...got); }
    catch (e) { feedErrors++; console.warn('Feed failed:', e.message); }
  }

  // Кар'єрні сторінки компаній (ATS): раз на ~55 хв
  const ATS_LAST = path.join(STATE, 'ats_last.txt');
  const companies = readJson(path.join(__dirname, 'companies.json'), []);
  if (companies.length && Date.now() - Number(readText(ATS_LAST) || 0) > 55 * 60e3) {
    fs.writeFileSync(ATS_LAST, String(Date.now()) + '\n');
    let n = 0;
    const world = await fetchBoards();
    console.log(`World boards: ${world.length} jobs`);
    items.push(...world);
    for (const c of companies) {
      try { const got = await fetchCompany(c); n += got.length; items.push(...got); }
      catch (e) { console.warn(`ATS ${c.name} (${c.ats}:${c.slug}) failed: ${e.message}`); }
      await new Promise(r => setTimeout(r, 300));
    }
    console.log(`ATS: ${companies.length} companies, ${n} jobs`);
  }

  const cutoff = Date.now() - CONFIG.MAX_AGE_DAYS * 864e5;
  const cutoffSites = Date.now() - CONFIG.MAX_AGE_DAYS_SITES * 864e5;
  const fresh = [], others = [];
  for (const it of items) {
    // Країна компанії байдужа, аби могли взяти людину з України.
    // До позначки «бачене»: той самий пост часто дублюється для кожної країни.
    if (it.ats && !openToUkraine(it)) continue;
    const dk = dupKey(it);
    if (seen[it.id] || seen[dk]) continue;
    seen[it.id] = seen[dk] = Date.now();
    if (it.date && it.date.getTime() < (it.ats ? cutoffSites : cutoff)) continue;
    const r = evaluate(it);
    console.log(r.ok ? `  ${r.score}\t${it.title} | ${it.company}` : `  x ${r.reject}\t${it.title}`);
    if (r.reject === 'не QA') continue;
    const co = (it.company || '').toLowerCase().trim();
    const words = co.split(/\s+/);
    const keys = [co, words[0], words.slice(0, 2).join(' ')].filter(Boolean);
    const tracked = !!co && (blocked.some(b => co.includes(b)) || keys.some(k => blocked.includes(h16(k))));
    if (r.ok && r.score >= CONFIG.MIN_SCORE && !tracked) { it.eval = r; fresh.push(it); }
    else {
      it.note = tracked ? 'вже в трекері' : (r.ok ? 'бал ' + r.score : r.reject);
      if (!tracked && isAgency(it.company)) it.note += ' · агенція';
      it.eval = r.ok ? r : null;
      others.push(it);
    }
  }
  fresh.sort((a, b) => b.eval.score - a.eval.score);

  // прибрати з пам'яті все старше 45 днів
  for (const k of Object.keys(seen)) if (seen[k] < Date.now() - 45 * 864e5) delete seen[k];
  const toSend = fresh;
  console.log(`new: ${fresh.length + others.length}, matches: ${fresh.length}`);

  const cards = readJson(P.cards, {});
  for (const k of Object.keys(cards)) if (cards[k].t < Date.now() - 21 * 864e5) delete cards[k];
  const pending = readJson(P.pending, []);
  for (const it of others) {
    const cid = saveCard(cards, it, it.eval ? { rate: rateFor(it), channel: channelFor(it), why: 'бот, бал ' + it.eval.score } : { why: '⭐ з бота: ' + friendlyNote(it.note) });
    pending.push({ cid, title: it.title, company: it.company || '', location: it.location || '', link: it.link, note: friendlyNote(it.note), src: it.ats ? 'сайт компанії' : it.source });
  }

  const chat = chatId();
  if (!DRY && !chat) console.warn('No chat yet: the user must send /start to the bot.');
  const quiet = isQuiet();
  let failure = null;
  if (!DRY && chat) {
    // Усі сильні збіги йдуть через чергу: якщо Telegram не відповість, вони дочекаються наступного запуску.
    const night = readJson(P.night, []);
    const waited = night.length;
    for (const it of fresh) {
      const cid = saveCard(cards, it, { rate: rateFor(it), channel: channelFor(it), why: 'бот, бал ' + it.eval.score + ': ' + it.eval.reasons.join(', '), single: true });
      night.push({ cid, link: it.link, text: formatMessage(it) + '\n\n✉️ <i>Супровідний лист — тапни, щоб скопіювати:</i>\n<pre>' + esc(coverLetter(it)) + '</pre>' });
    }
    // Telegram відхилив саме це повідомлення: пропускаємо його, решта має піти. Помилка мережі йде далі.
    const send = body => tg('sendMessage', { chat_id: chat, parse_mode: 'HTML', disable_web_page_preview: true, ...body })
      .catch(e => { if (!/^Telegram /.test(e.message)) throw e; console.error('Message rejected:', e.message, body.text.slice(0, 200)); return null; });
    try {
      // 1) сильні збіги, кожен окремо. Те, що чекало з ночі: один сигнал, далі картки без звуку
      if (!quiet && waited) await send({ text: `🌅 <b>Поки було тихо, знайшов вакансій: ${waited}</b>` });
      for (let n = 0; !quiet && night.length; n++) {
        const card = night[0];
        const m = await send({
          text: card.text, disable_notification: n < waited,
          reply_markup: { inline_keyboard: [[{ text: '🚀 Подати зараз', url: card.link }], [{ text: '⭐ В таблицю', callback_data: 's:' + card.cid }]] }
        });
        if (m && cards[card.cid]) cards[card.cid].msg = m.message_id;
        night.shift();
      }
      // 2) решта — одним дайджестом раз на годину
      const due = Date.now() - Number(readText(P.digestLast) || 0) > DIGEST_EVERY_MIN * 60e3;
      if (!quiet && pending.length && (due || pending.length >= DIGEST_MAX * 2)) {
        const total = pending.length;
        for (let i = 0; pending.length;) {
          let text = i === 0 ? `🗂 <b>Інші нові QA-вакансії: ${total}</b>\n<i>Слабші збіги. Тисни номер ⭐, щоб додати в таблицю.</i>\n` : '';
          const kb = [];
          let j = 0;
          for (; j < DIGEST_MAX && j < pending.length; j++) {
            const p = pending[j];
            const row = `\n<b>${i + j + 1}.</b> <a href="${esc(p.link)}">${esc(p.title)}</a>` +
              (p.company ? `\n     ${esc(p.company)}${p.location ? ' · ' + esc(shortPlace(p.location)) : ''}` : '') +
              `\n     <i>${esc(p.note)}</i> · ${esc(p.src)}\n`;
            if (j && text.length + row.length > DIGEST_CHARS) break;
            text += row;
            if (j % 5 === 0) kb.push([]);
            kb[kb.length - 1].push({ text: `⭐ ${i + j + 1}`, callback_data: 's:' + p.cid });
          }
          await send({ text, disable_notification: true, reply_markup: { inline_keyboard: kb } });
          pending.splice(0, j);
          i += j;
        }
        fs.writeFileSync(P.digestLast, String(Date.now()) + '\n');
      }
    } catch (e) { failure = e; }   // стан усе одно зберігаємо, інакше ті самі вакансії прийдуть знову
    writeJson(P.night, night);
  }
  if (!DRY && !quiet && chat && feedErrors === CONFIG.FEEDS.length) {
    await tg('sendMessage', { chat_id: chat, text: '⚠️ Жодне джерело вакансій зараз не відповідає. Спробую пізніше.' }).catch(e => { failure = e; });
  }
  writeJson(P.cards, cards);
  writeJson(P.pending, pending);
  if (!DRY) await flushQueue().catch(e => console.warn('flush failed:', e.message));

  const today = new Date().toISOString().slice(0, 10);
  const lines = toSend.map(it => JSON.stringify({
    date: today, source: it.source, company: it.company, title: it.title, location: it.location,
    link: it.link, score: it.eval.score, reasons: it.eval.reasons, years: it.eval.years,
    salary: it.eval.salary, channel: channelFor(it), rate: rateFor(it)
  }));
  if (lines.length) fs.appendFileSync(P.found, lines.join('\n') + '\n');
  writeJson(P.seen, seen);
  if (failure) throw failure;
}

main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
