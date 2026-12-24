// Адаптери публічних кар'єрних сторінок (ATS). Без логіну, лише відкриті списки вакансій.
const { parseRss } = require('./lib');

const strip = s => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const UA = { 'user-agent': 'Mozilla/5.0 (job-radar; personal job alerts)', accept: 'application/json, text/html, */*' };

async function get(url, json = true) {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(15000), redirect: 'follow' });
  if (!r.ok) { await r.text().catch(() => {}); throw new Error(`HTTP ${r.status}`); }
  return json ? r.json() : r.text();
}

const mk = (ats, company, o) => ({
  source: company, ats, id: `${ats}:${company}:${o.id}`, title: o.title || '', company,
  location: o.location || '', link: o.link, text: (o.text || '').slice(0, 6000), salary: o.salary || null, date: o.date ? new Date(o.date) : null
});

const ADAPTERS = {
  greenhouse: async (slug, co) => (await get(`https://boards-api.greenhouse.io/v1/boards/${slug}/jobs?content=true`)).jobs
    .map(j => mk('greenhouse', co, { id: j.id, title: j.title, location: j.location && j.location.name, link: j.absolute_url, text: strip(j.content && j.content.replace(/&lt;/g, '<').replace(/&gt;/g, '>')), date: j.updated_at })),
  lever: async (slug, co) => (await get(`https://api.lever.co/v0/postings/${slug}?mode=json`))
    .map(j => mk('lever', co, { id: j.id, title: j.text, location: [j.categories && j.categories.location, j.workplaceType].filter(Boolean).join(', '), link: j.hostedUrl, text: j.descriptionPlain, date: j.createdAt })),
  workable: async (slug, co) => (await get(`https://apply.workable.com/api/v1/widget/accounts/${slug}`)).jobs
    .map(j => mk('workable', co, { id: j.shortcode, title: j.title, location: [j.city, j.country, j.telecommuting ? 'remote' : ''].filter(Boolean).join(', '), link: j.url, date: j.published_on })),
  recruitee: async (slug, co) => (await get(`https://${slug}.recruitee.com/api/offers/`)).offers
    .map(j => mk('recruitee', co, { id: j.id, title: j.title, location: [j.location, j.remote ? 'remote' : ''].filter(Boolean).join(', '), link: j.careers_url, text: strip(j.description + ' ' + j.requirements), date: j.published_at })),
  ashby: async (slug, co) => (await get(`https://api.ashbyhq.com/posting-api/job-board/${slug}`)).jobs
    .map(j => mk('ashby', co, { id: j.id, title: j.title, location: [j.location, j.isRemote ? 'remote' : ''].filter(Boolean).join(', '), link: j.jobUrl, text: j.descriptionPlain, date: j.publishedAt })),
  smartrecruiters: async (slug, co) => (await get(`https://api.smartrecruiters.com/v1/companies/${slug}/postings?limit=100`)).content
    .map(j => mk('smartrecruiters', co, { id: j.id, title: j.name, location: [j.location && j.location.city, j.location && j.location.country, j.location && j.location.remote ? 'remote' : ''].filter(Boolean).join(', '), link: `https://jobs.smartrecruiters.com/${slug}/${j.id}`, date: j.releasedDate })),
  teamtailor: async (slug, co) => parseRss(await get(`https://${slug}.teamtailor.com/jobs.rss`, false), co)
    .map(j => ({ ...j, ats: 'teamtailor', id: `teamtailor:${co}:${j.link}`, company: co })),
  bamboohr: async (slug, co) => (await get(`https://${slug}.bamboohr.com/careers/list`)).result
    .map(j => mk('bamboohr', co, { id: j.id, title: j.jobOpeningName, location: [j.location && j.location.city, j.isRemote ? 'remote' : ''].filter(Boolean).join(', '), link: `https://${slug}.bamboohr.com/careers/${j.id}` })),
  peopleforce: async (slug, co) => {
    const html = await get(`https://${slug}.peopleforce.io/careers`, false);
    const out = [], seen = new Set();
    const rx = /<a[^>]+href="((?:https:\/\/[^"]*)?\/careers\/v\/(\d+)[^"]*)"[^>]*>([\s\S]*?)<\/a>/g;
    let m;
    while ((m = rx.exec(html))) {
      if (seen.has(m[2])) continue;
      const title = strip(m[3]);
      if (!title) continue;
      seen.add(m[2]);
      const link = m[1].startsWith('http') ? m[1] : `https://${slug}.peopleforce.io${m[1]}`;
      out.push(mk('peopleforce', co, { id: m[2], title, link }));
    }
    return out;
  }
};

// Світові сайти з remote-роботою. Публічні API/RSS без ключа.
const usd = (min, max, months = 12) => max ? { min: Math.round((min || max) / months), max: Math.round(max / months) } : null;

const BOARD_PARSERS = {
  // locationRestrictions порожній = беруть звідусіль
  himalayas: json => (json.jobs || []).map(j => {
    const months = { annual: 12, monthly: 1 }[j.salaryPeriod || 'annual'];
    return mk('himalayas', j.companyName, {
      id: j.guid || j.applicationLink, title: j.title, link: j.applicationLink,
      location: 'remote, ' + ((j.locationRestrictions || []).join(', ') || 'Worldwide'),
      text: strip(j.description || j.excerpt), salary: months && j.currency === 'USD' ? usd(j.minSalary, j.maxSalary, months) : null,
      date: j.pubDate ? j.pubDate * 1000 : null
    });
  }),
  remotive: json => (json.jobs || []).map(j => mk('remotive', j.company_name, {
    id: j.id, title: j.title, link: j.url, location: 'remote, ' + (j.candidate_required_location || 'Worldwide'),
    text: strip(j.description), date: j.publication_date
  })),
  remoteok: json => json.filter(j => j.position).map(j => mk('remoteok', j.company, {
    id: j.id, title: j.position, link: j.url, location: 'remote, ' + (j.location || 'Worldwide'),
    text: strip(j.description), salary: usd(j.salary_min, j.salary_max), date: j.date
  })),
  jobicy: json => (json.jobs || []).map(j => mk('jobicy', j.companyName, {
    id: j.id, title: j.jobTitle, link: j.url, location: 'remote, ' + (j.jobGeo || 'Worldwide'),
    text: strip(j.jobDescription || j.jobExcerpt), date: j.pubDate
  })),
  weworkremotely: xml => (String(xml).match(/<item>[\s\S]*?<\/item>/g) || []).map(block => {
    const [it] = parseRss(block, 'weworkremotely');
    const [, company, title] = it.title.match(/^(.+?): (.+)$/) || [null, '', it.title];
    const region = strip((block.match(/<region>([\s\S]*?)<\/region>/) || [])[1]);
    const link = it.link.split('?')[0];
    return mk('weworkremotely', company, { id: link, title, link, location: 'remote, ' + (region || 'Worldwide'), text: it.text, date: it.date });
  })
};

const BOARDS = [
  ['himalayas', 'https://himalayas.app/jobs/api/search?country=UA&sort=recent&q=QA'],
  ['himalayas', 'https://himalayas.app/jobs/api/search?country=UA&sort=recent&q=test%20automation'],
  ['himalayas', 'https://himalayas.app/jobs/api/search?country=UA&sort=recent&q=Playwright'],
  ['remotive', 'https://remotive.com/api/remote-jobs?search=qa'],
  ['remoteok', 'https://remoteok.com/api'],
  ['jobicy', 'https://jobicy.com/api/v2/remote-jobs?count=100&tag=qa'],
  ['jobicy', 'https://jobicy.com/api/v2/remote-jobs?count=100&geo=europe'],
  ['weworkremotely', 'https://weworkremotely.com/remote-jobs.rss']
];

async function fetchBoards() {
  const out = [];
  for (const [name, url] of BOARDS) {
    try { out.push(...BOARD_PARSERS[name](await get(url, name !== 'weworkremotely'))); }
    catch (e) { console.warn(`Board ${name} failed: ${e.message}`); }
    await new Promise(r => setTimeout(r, 3000));   // у Himalayas низький ліміт (429)
  }
  return out;
}

async function fetchCompany(c) {
  return ADAPTERS[c.ats](c.slug, c.name);
}

module.exports = { ADAPTERS, BOARD_PARSERS, fetchCompany, fetchBoards };
