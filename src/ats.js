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
  location: o.location || '', link: o.link, text: (o.text || '').slice(0, 6000), date: o.date ? new Date(o.date) : null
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

// Himalayas: публічний API (himalayas.app/api), вакансії, відкриті для України, разом із worldwide.
function parseHimalayas(json) {
  return (json.jobs || []).map(j => {
    const months = { annual: 12, monthly: 1 }[j.salaryPeriod || 'annual'];
    const pay = months && j.currency === 'USD' && j.maxSalary
      ? ` $${Math.round((j.minSalary || j.maxSalary) / months)}-${Math.round(j.maxSalary / months)}` : '';
    return mk('himalayas', j.companyName, {
      id: j.guid || j.applicationLink, title: j.title, location: 'remote, Ukraine', link: j.applicationLink,
      text: strip(j.description || j.excerpt).slice(0, 5900) + pay,
      date: j.pubDate ? j.pubDate * 1000 : null
    });
  });
}

async function fetchHimalayas() {
  const base = 'https://himalayas.app/jobs/api/search?country=UA&sort=recent&q=';
  const out = [];
  // без ключа ліміт низький (429), тому пауза, а невдалий запит не губить уже отримане
  for (const term of ['QA', 'test automation']) {
    try { out.push(...parseHimalayas(await get(base + encodeURIComponent(term)))); }
    catch (e) { console.warn(`Himalayas "${term}" failed: ${e.message}`); }
    await new Promise(r => setTimeout(r, 3000));
  }
  return out;
}

async function fetchCompany(c) {
  return ADAPTERS[c.ats](c.slug, c.name);
}

module.exports = { ADAPTERS, fetchCompany, fetchHimalayas, parseHimalayas };
