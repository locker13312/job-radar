// Шукає, на якому ATS сидить компанія: пробує slug-варіанти на всіх адаптерах.
// Запуск: node src/discover.js "MacPaw" "Grammarly" ...  (або без аргументів — список нижче)
const { ADAPTERS } = require('./ats');
const { evaluate } = require('./lib');
const DEFAULT = require('./candidates.json');

const slugs = n => [...new Set([
  n.toLowerCase().replace(/[^a-z0-9]/g, ''),
  n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
  n.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
])];

(async () => {
  const names = process.argv.slice(2).length ? process.argv.slice(2) : DEFAULT;
  const hits = [];
  for (const name of names) {
    for (const slug of slugs(name)) {
      for (const ats of Object.keys(ADAPTERS)) {
        try {
          const jobs = await ADAPTERS[ats](slug, name);
          if (!jobs.length && ats !== 'peopleforce') { hits.push({ name, ats, slug, jobs: 0, qa: 0 }); continue; }
          if (!jobs.length) continue;
          const qa = jobs.filter(j => evaluate(j).reject !== 'не QA').length;
          hits.push({ name, ats, slug, jobs: jobs.length, qa });
          console.log(`HIT ${name} -> ${ats}:${slug} jobs=${jobs.length} qa=${qa}`);
        } catch (e) { /* немає */ }
        await new Promise(r => setTimeout(r, 150));
      }
    }
  }
  console.log('RESULT ' + JSON.stringify(hits));
})();
