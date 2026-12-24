const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { isQuiet } = require('../src/lib');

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
    if (process.env.REJECT && b.text.includes(process.env.REJECT)) return { json: async () => ({ ok: false, description: 'Bad Request' }) };
    fs.appendFileSync(process.env.SENT, o.body + '\\n');
    return { json: async () => ({ ok: true, result: { message_id: 7 } }) };
  }
  if (url.includes('jobs.dou.ua')) return { ok: true, status: 200, text: async () => '<rss>' + item(1, 'Middle QA Automation', 'Playwright TypeScript remote') + item(2, 'Middle AQA Engineer', 'Playwright TypeScript remote') + item(3, 'Senior QA', 'Java') + '</rss>' };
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
  return (now, env = {}) => {
    fs.writeFileSync(sent, '');
    const r = spawnSync(process.execPath, ['-r', path.join(dir, 'preload.js'), path.join(dir, 'src', 'run.js')],
      { encoding: 'utf8', env: { ...process.env, TELEGRAM_TOKEN: 't', TELEGRAM_CHAT_ID: '1', SHEET_WEBHOOK: '', FAKE_NOW: now, SENT: sent, ...env } });
    assert.equal(r.status, 0, r.stderr);
    return fs.readFileSync(sent, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
  };
}

test('collects at night in silence and sends once in the morning', () => {
  const run = bot();
  assert.deepEqual(run('2026-12-24T22:00:00Z'), []);
  assert.deepEqual(run('2026-12-24T23:00:00Z'), []);
  const morning = run('2026-12-25T06:00:00Z');
  assert.match(morning[0].text, /За ніч знайшов вакансій: 2/);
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
