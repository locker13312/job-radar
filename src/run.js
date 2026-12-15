// Job Radar: щогодини тягне RSS DOU/Djinni, фільтрує, шле нове в Telegram.
// Стан (бачені вакансії, знахідки) зберігається в state/ і комітиться назад у репо.
const fs = require('fs');
const crypto = require('crypto');
const h16 = s => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
const path = require('path');
const { fetchCompany } = require('./ats');
const { CONFIG, parseRss, parseLinkedIn, evaluate, formatMessage, channelFor, coverLetter, rateFor, friendlyNote } = require('./lib');

const STATE = path.join(__dirname, '..', 'state');
const SEEN = path.join(STATE, 'seen.json');
const FOUND = path.join(STATE, 'found.jsonl');
const CHAT = path.join(STATE, 'chat_id.txt');
const BLOCKED = path.join(STATE, 'blocked_companies.txt');
const TOKEN = process.env.TELEGRAM_TOKEN;
const DRY = process.argv.includes('--dry');

const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const readText = (f) => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };

async function tg(method, body) {
  if (!TOKEN) throw new Error('TELEGRAM_TOKEN secret is missing');
  const r = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
    method: 'POST', signal: AbortSignal.timeout(20000), headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {})
  });
  const j = await r.json();
  if (!j.ok) throw new Error(`Telegram ${method}: ${j.description}`);
  return j.result;
}

async function chatId() {
  if (process.env.TELEGRAM_CHAT_ID) return process.env.TELEGRAM_CHAT_ID;
  const saved = readText(CHAT);
  if (saved) return saved;
  const upd = (await tg('getUpdates', {})).filter(u => u.message).pop();
  if (!upd) return null;
  fs.writeFileSync(CHAT, String(upd.message.chat.id) + '\n');
  return String(upd.message.chat.id);
}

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
  const seen = readJson(SEEN, {});
    const blocked = readText(BLOCKED).toLowerCase().split('\n').map(s => s.trim()).filter(s => s && !s.startsWith('#'));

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
    for (const c of companies) {
      try { const got = await fetchCompany(c); n += got.length; items.push(...got); }
      catch (e) { console.warn(`ATS ${c.name} (${c.ats}:${c.slug}) failed: ${e.message}`); }
      await new Promise(r => setTimeout(r, 300));
    }
    console.log(`ATS: ${companies.length} companies, ${n} jobs`);
  }

  const cutoff = Date.now() - CONFIG.MAX_AGE_DAYS * 864e5;
  const fresh = [], others = [];
  for (const it of items) {
    if (seen[it.id]) continue;
    seen[it.id] = Date.now();
    // кар'єрні сторінки глобальних компаній: лише remote/Україна/Європа, без US/UK-only
    if (it.ats && it.location) {
      const loc = it.location.toLowerCase();
      const okLoc = /ukrain|україн|kyiv|київ|lviv|львів|anywhere|europe|emea|cee|worldwide|global/.test(loc);
      const foreign = /united states|\bus\b|usa|canada|united kingdom|\buk\b|germany|france|spain|india|brazil|mexico|new york|san francisco|california|texas|london/.test(loc);
      if (!okLoc && (foreign || !/remote/.test(loc))) continue;
    }
    if (it.date && it.date.getTime() < cutoff) continue;
    const r = evaluate(it);
    console.log(r.ok ? `  ${r.score}\t${it.title} | ${it.company}` : `  x ${r.reject}\t${it.title}`);
    if (r.reject === 'не QA') continue;
    const co = (it.company || '').toLowerCase().trim();
    const words = co.split(/\s+/);
    const keys = [co, words[0], words.slice(0, 2).join(' ')].filter(Boolean);
    const tracked = !!co && (blocked.some(b => co.includes(b)) || keys.some(k => blocked.includes(h16(k))));
    if (r.ok && r.score >= CONFIG.MIN_SCORE && !tracked) { it.eval = r; fresh.push(it); }
    else { it.note = tracked ? 'вже в трекері' : (r.ok ? 'бал ' + r.score : r.reject); others.push(it); }
  }
  fresh.sort((a, b) => b.eval.score - a.eval.score);

  // прибрати з пам'яті все старше 45 днів
  for (const k of Object.keys(seen)) if (seen[k] < Date.now() - 45 * 864e5) delete seen[k];
  const toSend = fresh;
  console.log(`new: ${fresh.length + others.length}, matches: ${fresh.length}`);

  if (!DRY && (fresh.length || others.length)) {
    const chat = await chatId();
    if (!chat) { console.warn('No chat yet: the user must send /start to the bot.'); return; }
    const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const msgs = [];
    for (const it of fresh) {
      msgs.push({
        text: formatMessage(it) + '\n\n✉️ <i>Супровідний лист — тапни, щоб скопіювати:</i>\n<pre>' + esc(coverLetter(it)) + '</pre>',
        reply_markup: { inline_keyboard: [[{ text: '🚀 Подати зараз', url: it.link }]] }
      });
    }
    for (const it of others) {
      const src = it.ats ? 'сайт компанії' : it.source;
      msgs.push({
        text: `📄 <b>${esc(it.title)}</b>` +
          ((it.company || it.location) ? `\n🏢 ${esc([it.company, it.location].filter(Boolean).join(' · '))}` : '') +
          `\n💬 <i>${esc(friendlyNote(it.note))}</i>`,
        reply_markup: { inline_keyboard: [[{ text: `Відкрити на ${src}`, url: it.link }]] }
      });
    }
    for (const m of msgs) {
      const body = typeof m === 'string' ? { text: m } : m;
      await tg('sendMessage', { chat_id: chat, parse_mode: 'HTML', disable_web_page_preview: true, ...body });
    }
  }
  if (!DRY && feedErrors === CONFIG.FEEDS.length) {
    const chat = await chatId();
    if (chat) await tg('sendMessage', { chat_id: chat, text: '⚠️ Жодне джерело вакансій зараз не відповідає. Спробую наступної години.' });
  }

  const today = new Date().toISOString().slice(0, 10);
  const lines = toSend.map(it => JSON.stringify({
    date: today, source: it.source, company: it.company, title: it.title, location: it.location,
    link: it.link, score: it.eval.score, reasons: it.eval.reasons, years: it.eval.years,
    salary: it.eval.salary, channel: channelFor(it), rate: rateFor(it)
  }));
  if (lines.length) fs.appendFileSync(FOUND, lines.join('\n') + '\n');
  fs.writeFileSync(SEEN, JSON.stringify(seen));
}

main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
