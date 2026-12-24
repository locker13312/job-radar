const test = require('node:test');
const assert = require('node:assert/strict');
const { parseHimalayas } = require('../src/ats');
const { evaluate, channelFor } = require('../src/lib');
const companies = require('../src/companies.json');

const job = (o) => ({ title: 'QA Automation Engineer', companyName: 'Acme', guid: 'g1', applicationLink: 'https://himalayas.app/companies/acme/jobs/qa', description: '<p>Playwright, TypeScript, 3+ years</p>', pubDate: 1798000000, ...o });

test('maps a Himalayas job to the bot format', () => {
  const [it] = parseHimalayas({ jobs: [job()] });
  assert.equal(it.id, 'himalayas:Acme:g1');
  assert.equal(it.company, 'Acme');
  assert.equal(it.link, 'https://himalayas.app/companies/acme/jobs/qa');
  assert.equal(it.date.getTime(), 1798000000000);
  it.eval = evaluate(it);
  assert.ok(it.eval.ok);
  assert.equal(channelFor(it), 'Himalayas або сайт компанії');
});

test('converts yearly USD pay to monthly so the salary filter works', () => {
  const rate = (o) => evaluate(parseHimalayas({ jobs: [job({ currency: 'USD', ...o })] })[0]);
  assert.deepEqual(rate({ minSalary: 24000, maxSalary: 36000 }).salary, { min: 2000, max: 3000 });
  assert.equal(rate({ minSalary: 12000, maxSalary: 18000 }).reject, 'ставка < $2000');
  assert.equal(rate({ minSalary: 20, maxSalary: 30, salaryPeriod: 'hourly' }).salary, null);
});

test('survives an empty answer', () => {
  assert.deepEqual(parseHimalayas({}), []);
});

test('company list has no duplicate boards', () => {
  const keys = companies.map(c => c.ats + ':' + c.slug);
  assert.equal(new Set(keys).size, keys.length);
});
