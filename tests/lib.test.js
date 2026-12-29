const test = require('node:test');
const assert = require('node:assert/strict');
const { parseRss, parseLinkedIn, evaluate, requiredYears, parseSalary, rateFor, coverLetter, friendlyNote } = require('../src/lib');

const job = (o) => ({ source: 'DOU', title: 'QA Engineer', company: 'Acme', location: 'віддалено', text: '', link: 'https://x/1', ...o });

test('parses DOU RSS title into role, company and location', () => {
  const xml = '<rss><item><title>Middle QA в Acme, віддалено</title><link>https://jobs.dou.ua/companies/acme/vacancies/42/?utm_source=jobsrss</link><description>&lt;p&gt;Playwright&lt;/p&gt;</description><pubDate>Tue, 15 Dec 2026 11:00:00 +0200</pubDate></item></rss>';
  const [it] = parseRss(xml, 'DOU');
  assert.equal(it.title, 'Middle QA');
  assert.equal(it.company, 'Acme');
  assert.equal(it.location, 'віддалено');
  assert.equal(it.id, 'DOU:42');
  assert.equal(it.text, 'Playwright');
});

test('parses LinkedIn guest search cards', () => {
  const html = '<li><div data-entity-urn="urn:li:jobPosting:123456789"><a class="base-card__full-link" href="https://ua.linkedin.com/jobs/view/qa-123456789?trk=x"></a><h3 class="base-search-card__title">QA Automation</h3><h4 class="base-search-card__subtitle"><a>Acme</a></h4><span class="job-search-card__location">Kyiv</span></div></li>';
  const [it] = parseLinkedIn(html);
  assert.equal(it.id, 'LinkedIn:123456789');
  assert.equal(it.company, 'Acme');
  assert.equal(it.link, 'https://ua.linkedin.com/jobs/view/qa-123456789');
});

test('extracts required years', () => {
  assert.equal(requiredYears('3+ years of experience'), 3);
  assert.equal(requiredYears('досвід від 2 років, 4–6 years overall'), 4);
  assert.equal(requiredYears('no numbers here'), 0);
});

test('parses salary ranges', () => {
  assert.deepEqual(parseSalary('$2500-3200'), { min: 2500, max: 3200 });
  assert.deepEqual(parseSalary('up to 2000$'), { min: 2000, max: 2000 });
  assert.equal(parseSalary('no money'), null);
});

test('rejects Senior, 5+ years, non-QA, relocation and low pay', () => {
  assert.equal(evaluate(job({ title: 'Senior QA' })).reject, 'Senior');
  assert.equal(evaluate(job({ title: 'Junior QA' })).reject, 'Junior');
  assert.equal(evaluate(job({ title: 'QA Lead' })).reject, 'Lead');
  assert.equal(evaluate(job({ text: '5+ years' })).reject, '5+ р.');
  assert.equal(evaluate(job({ title: 'Frontend Developer' })).reject, 'не QA');
  assert.equal(evaluate(job({ location: 'Львів', text: 'office only, relocation' })).reject, 'локація');
  assert.equal(evaluate(job({ text: 'salary $1000-1400' })).reject, 'ставка < $1650');
});

test('keeps Middle/Senior and scores a strong match high', () => {
  const r = evaluate(job({ title: 'Middle/Senior QA Automation', text: '3 years, Playwright, TypeScript, REST API, SQL, healthcare' }));
  assert.ok(r.ok);
  assert.ok(r.score >= 10, `score ${r.score}`);
});

test('penalizes non-TS stack', () => {
  const ts = evaluate(job({ text: 'Playwright TypeScript' })).score;
  const java = evaluate(job({ text: 'Java Selenium' })).score;
  assert.ok(java < ts);
});

test('suggests a rate from range or market', () => {
  assert.equal(rateFor({ title: 'QA', text: '', eval: { salary: { min: 2400, max: 3000 } } }), '$2600 (мін. $2400)');
  assert.equal(rateFor({ title: 'QA Automation', text: '', eval: {} }), '$2500 (мін. $2200)');
});

test('cover letter follows vacancy language and never names agencies', () => {
  const en = coverLetter(job({ title: 'QA Automation', text: 'We are looking for a QA engineer with Playwright experience' }));
  const ua = coverLetter(job({ title: 'QA', text: 'Шукаємо тестувальника з досвідом роботи' }));
  assert.match(en, /^Hi!/);
  assert.match(ua, /^Добрий день!/);
  assert.doesNotMatch(en + ua, /medidrive/i);
});

test('friendly reject notes', () => {
  assert.equal(friendlyNote('5+ р.'), 'хочуть 5+ років');
  assert.equal(friendlyNote('Senior'), 'Senior, вище твого рівня');
});

test('detects recruitment agencies and lowers their score', () => {
  const { isAgency } = require('../src/lib');
  assert.ok(isAgency('ITExpert - IT Recruitment agency'));
  assert.ok(!isAgency('MacPaw'));
  const direct = evaluate(job({ text: 'Playwright' })).score;
  const agency = evaluate(job({ company: 'Talent Agency', text: 'Playwright' })).score;
  assert.ok(agency < direct);
});

test('same post in different cities has one dedup key', () => {
  const { dupKey } = require('../src/common');
  const a = dupKey({ title: 'Senior Performance Test Engineer ID104906', company: 'AgileEngine', location: 'Kyiv' });
  const b = dupKey({ title: 'Senior  Performance Test Engineer ID104906', company: 'AgileEngine', location: 'Odesa' });
  assert.equal(a, b);
});

test('healthcare means the product domain, not medical insurance in benefits', () => {
  const { isHealthcare } = require('../src/lib');
  assert.ok(!isHealthcare('iGaming affiliate. Benefits: медичне страхування, health insurance, wellbeing program, sick leave'));
  assert.ok(!isHealthcare('Ми пропонуємо медичне страхування і компенсацію психолога'));
  assert.ok(!isHealthcare('Wellbeing Deposit: компенсація витрат на медичні послуги, спорт, ветеринарну допомогу'));
  assert.ok(isHealthcare('US healthcare platform for non-emergency medical transportation'));
  assert.ok(isHealthcare('Тестування медичної платформи для клінік'));
  assert.ok(isHealthcare('HIPAA, EHR integrations'));
});

test('drops non-software quality roles', () => {
  const { isSoftwareQA } = require('../src/lib');
  assert.equal(evaluate(job({ title: 'Quality Assurance Officer', text: 'ISO 9001 audits at our laboratory' })).reject, 'не QA');
  assert.equal(evaluate(job({ title: 'Food Safety Quality Area Manager' })).reject, 'не QA');
  assert.ok(!isSoftwareQA({ title: 'EU Sellers Quality Assurance Manager', text: '' }));
  assert.ok(isSoftwareQA({ title: 'QA Engineer', text: 'web app' }));
  assert.ok(isSoftwareQA({ title: 'Quality Engineer', text: 'Playwright tests for our SaaS platform' }));
});

test('office-only title beats the word remote in the text', () => {
  const r = evaluate(job({ title: 'QA Engineer (Moldova Office Only)', location: '', text: 'remote friendly culture, Playwright' }));
  assert.equal(r.reject, 'локація');
  const kyiv = evaluate(job({ title: 'QA Engineer, office only', location: 'Київ', text: 'Playwright' }));
  assert.ok(kyiv.ok && !kyiv.remote);
});
