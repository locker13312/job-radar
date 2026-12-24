const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { isQuiet, shortPlace } = require('../src/lib');

test('quiet hours follow Kyiv time in winter and summer', () => {
  assert.equal(isQuiet(new Date('2026-12-24T05:59:00Z')), true);   // 07:59
  assert.equal(isQuiet(new Date('2026-12-24T06:00:00Z')), false);  // 08:00
  assert.equal(isQuiet(new Date('2026-12-24T19:59:00Z')), false);  // 21:59
  assert.equal(isQuiet(new Date('2026-12-24T20:00:00Z')), true);   // 22:00
  assert.equal(isQuiet(new Date('2026-12-24T22:00:00Z')), true);   // 00:00
  assert.equal(isQuiet(new Date('2026-07-01T05:00:00Z')), false);  // 08:00 літній час
});

// Підміняє годинник і мережу: DOU віддає вакансії, Telegram записує повідомлення у файл.
const PRELOAD = `
const fs = require('fs');
const Real = Date, now = Real.parse(process.env.FAKE_NOW);
global.Date = class extends Real { constructor(...a) { a.length ? super(...a) : super(now); } static now() { return now; } };
const item = (id, title, text) => '<item><title>' + title + ' в Acme' + id + ', віддалено</title><link>https://jobs.dou.ua/companies/a/vacancies/' + id + '/</link><description>' + text + '</description><pubDate>Thu, 24 Dec 2026 20:00:00 GMT</pubDate></item>';
global.fetch = async (url, o) => {
  url = String(url);
  if (url.includes('api.telegram.org')) {
    const b = JSON.parse(o.body);
    if (process.env.OFFLINE && b.text.includes(process.env.OFFLINE)) throw new Error('fetch failed');
    if (b.text.replace(/<[^>]+>/g, '').length > 4096) return { json: async () => ({ ok: false, description: 'message is too long' }) };
    if (process.env.REJECT && b.text.includes(process.env.REJECT)) return { json: async () => ({ ok: false, description: 'Bad Request' }) };
    fs.appendFileSync(process.env.SENT, o.body + '\\n');
    return { json: async () => ({ ok: true, result: { message_id: 7 } }) };
  }
  if (url.includes('jobs.dou.ua')) return { ok: true, status: 200, text: async () => '<rss>' + item(1, 'Middle QA Automation', 'Playwright TypeScript remote') + item(2, 'Middle AQA Engineer', 'Playwright TypeScript remote') + Array.from({ length: Number(process.env.WEAK || 1) }, (_, i) => item(3 + i, 'Senior QA ' + 'x'.repeat(Number(process.env.PAD || 0)), 'Java')).join('') + '</rss>' };
  return { ok: true, status: 200, text: async () => '<rss></rss>' };
};`;

function bot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'radar-'));
  fs.cpSync(path.join(__dirname, '..', 'src'), path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'companies.json'), '[]');
  fs.mkdirSync(path.join(dir, 'state'));
  fs.writeFileSync(path.join(dir, 'state', 'linkedin_last.txt'), String(Date.parse('2027-01-01')));
  fs.writeFileSync(path.join(dir, 'preload.js'), PRELOAD);
  const sent = path.join(dir, 'sent.jsonl');
  return (now, env = {}, status = 0) => {
    fs.writeFileSync(sent, '');
    const r = spawnSync(process.execPath, ['-r', path.join(dir, 'preload.js'), path.join(dir, 'src', 'run.js')],
      { encoding: 'utf8', env: { ...process.env, TELEGRAM_TOKEN: 't', TELEGRAM_CHAT_ID: '1', SHEET_WEBHOOK: '', FAKE_NOW: now, SENT: sent, ...env } });
    assert.equal(r.status, status, r.stderr);
    return fs.readFileSync(sent, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
  };
}

test('collects at night in silence and sends once in the morning', () => {
  const run = bot();
  assert.deepEqual(run('2026-12-24T22:00:00Z'), []);
  assert.deepEqual(run('2026-12-24T23:00:00Z'), []);
  const morning = run('2026-12-25T06:00:00Z');
  assert.match(morning[0].text, /знайшов вакансій: 2/);
  assert.equal(morning.filter(m => /Супровідний лист/.test(m.text)).length, 2);
  assert.ok(morning.slice(1).every(m => m.disable_notification), 'only the header makes a sound');
  assert.match(morning.at(-1).text, /Інші нові QA-вакансії: 1/);
  assert.deepEqual(run('2026-12-25T07:00:00Z'), []);
});

test('sends at once during the day', () => {
  const day = bot()('2026-12-25T10:00:00Z');
  assert.equal(day.filter(m => /Супровідний лист/.test(m.text) && !m.disable_notification).length, 2);
});

test('a card Telegram rejects does not block the night queue', () => {
  const run = bot();
  run('2026-12-24T22:00:00Z');
  const morning = run('2026-12-25T06:00:00Z', { REJECT: 'Acme1' });
  assert.equal(morning.filter(m => /Супровідний лист/.test(m.text)).length, 1);
  assert.deepEqual(run('2026-12-25T07:00:00Z'), []);
});

test('a long digest is split so Telegram accepts every part', () => {
  const run = bot();
  const day = run('2026-12-25T10:00:00Z', { WEAK: '20', PAD: '400' });
  const digest = day.filter(m => !/Супровідний лист/.test(m.text));
  assert.ok(digest.length > 1);
  assert.equal(digest.flatMap(m => m.reply_markup.inline_keyboard.flat()).length, 20);
  assert.deepEqual(run('2026-12-25T11:00:00Z', { WEAK: '20', PAD: '400' }), []);
});

test('a network failure keeps unsent vacancies and never repeats sent ones', () => {
  const run = bot();
  const first = run('2026-12-25T10:00:00Z', { OFFLINE: 'Acme2' }, 1);
  assert.equal(first.length, 1);
  const second = run('2026-12-25T10:05:00Z');
  assert.ok(second.some(m => /Acme2/.test(m.text)) && !second.some(m => /Acme1/.test(m.text)));
  assert.ok(second.some(m => /Acme3/.test(m.text)));
});

test('shortens a list of fifty countries', () => {
  assert.equal(shortPlace('remote, Albania, Austria, Ukraine, Poland, Spain'), 'remote, Ukraine + ще 4');
  assert.equal(shortPlace('remote, Ukraine'), 'remote, Ukraine');
});
