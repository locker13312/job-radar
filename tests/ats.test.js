const test = require('node:test');
const assert = require('node:assert/strict');
const { BOARD_PARSERS } = require('../src/ats');
const { evaluate, channelFor, openToUkraine } = require('../src/lib');
const companies = require('../src/companies.json');

const him = (o) => BOARD_PARSERS.himalayas({ jobs: [{ title: 'QA Automation Engineer', companyName: 'Acme', guid: 'g1', applicationLink: 'https://himalayas.app/companies/acme/jobs/qa', description: '<p>Playwright, TypeScript, 3+ years. $500 learning budget</p>', pubDate: 1798000000, ...o }] })[0];

test('maps a Himalayas job to the bot format', () => {
  const it = him();
  assert.equal(it.id, 'himalayas:Acme:g1');
  assert.equal(it.company, 'Acme');
  assert.equal(it.date.getTime(), 1798000000000);
  assert.equal(it.location, 'remote, Worldwide');
  it.eval = evaluate(it);
  assert.ok(it.eval.ok, 'a learning budget is not a salary');
  assert.match(channelFor(it), /himalayas/);
});

test('converts yearly USD pay to monthly so the salary filter works', () => {
  const pay = (o) => evaluate(him({ currency: 'USD', ...o }));
  assert.deepEqual(pay({ minSalary: 24000, maxSalary: 36000 }).salary, { min: 2000, max: 3000 });
  assert.equal(pay({ minSalary: 12000, maxSalary: 18000 }).reject, 'ставка < $1650');
  assert.equal(pay({ minSalary: 20, maxSalary: 30, salaryPeriod: 'hourly' }).salary, null);
});

test('maps the other world boards', () => {
  const [ok] = BOARD_PARSERS.remoteok([{ legal: 'terms' }, { id: 1, position: 'QA Engineer', company: 'A', location: '', url: 'u', description: 'x', salary_min: 0, salary_max: 0, date: '2026-12-21' }]);
  assert.equal(ok.title, 'QA Engineer');
  assert.equal(ok.salary, null);
  const [rem] = BOARD_PARSERS.remotive({ jobs: [{ id: 2, title: 'QA', company_name: 'B', candidate_required_location: 'USA', url: 'u', description: '' }] });
  assert.equal(rem.location, 'remote, USA');
  const [jby] = BOARD_PARSERS.jobicy({ jobs: [{ id: 3, jobTitle: 'QA', companyName: 'C', jobGeo: 'Anywhere', url: 'u' }] });
  assert.equal(jby.company, 'C');
  const [wwr] = BOARD_PARSERS.weworkremotely('<item><title>Acme: QA Engineer</title><region>Anywhere in the World</region><link>https://weworkremotely.com/remote-jobs/acme-qa?utm=1</link></item>');
  assert.equal(wwr.company, 'Acme');
  assert.equal(wwr.title, 'QA Engineer');
  assert.equal(wwr.location, 'remote, Anywhere in the World');
});

test('keeps jobs open to Ukraine whatever the company country', () => {
  for (const location of ['remote, Worldwide', 'Remote', '', 'Home based - EMEA', 'remote, Poland, Ukraine', 'EU Remote', 'Europe', 'Global']) {
    assert.ok(openToUkraine({ location, text: 'US company, global team' }), location);
  }
});

test('drops jobs limited to other countries', () => {
  for (const location of ['remote, USA', 'US Only', 'Bangalore, India', 'Newcastle, UK - Remote', 'remote, Austria, Germany']) {
    assert.ok(!openToUkraine({ location, text: '' }), location);
  }
  for (const text of ['Must be located in the United States', 'You must be authorized to work in the U.S. without sponsorship', 'US citizens only', 'Right to work in the UK is needed', 'Security clearance']) {
    assert.ok(!openToUkraine({ location: 'Remote', text }), text);
  }
});

test('company list has no duplicate boards', () => {
  const keys = companies.map(c => c.ats + ':' + c.slug);
  assert.equal(new Set(keys).size, keys.length);
});
