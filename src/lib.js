// ======================= НАЛАШТУВАННЯ =======================
const CONFIG = {
  FEEDS: [
    { source: 'DOU',    url: 'https://jobs.dou.ua/vacancies/feeds/?category=QA' },
    { source: 'Djinni', url: 'https://djinni.co/jobs/rss/?primary_keyword=QA%20Automation' },
    { source: 'Djinni', url: 'https://djinni.co/jobs/rss/?primary_keyword=QA' },
    // LinkedIn: публічний гостьовий пошук (без логіну, акаунт не задіяний). Неофіційний, може перестати працювати.
    { source: 'LinkedIn', type: 'linkedin', url: 'https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?keywords=QA&location=Ukraine&f_TPR=r86400&start=0' },
    { source: 'LinkedIn', type: 'linkedin', url: 'https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?keywords=QA%20Automation&location=Ukraine&f_TPR=r86400&start=0' }
  ],
  MIN_SCORE: 5,          // з якого балу слати в Telegram і писати в таблицю
  MAX_PER_RUN: 8,        // не більше стількох повідомлень за запуск
  MAX_AGE_DAYS: 3,       // старіші вакансії ігнорувати
  MAX_AGE_DAYS_SITES: 45, // сайти компаній і світові сайти: вакансії там висять довше
  MIN_SALARY: 1650,      // якщо вилка вказана і її верх нижчий, відсіяти
  WORK_HOURS: [8, 22],   // коли (Київ) слати в Telegram; решту доби бот лише збирає
  SHEET_JOBS: 'Вакансії',
  SHEET_SEEN: '_bot_seen'
};

var RX = {
  qaTitle:   /\b(qa|aqa|sdet|test|tester|testing|quality)\b|тестувальник|тестуванн/i,
  badTitle:  /\b(senior|sr\.?|lead|head|principal|staff|architect|director|manager|intern|trainee|junior|jr\.?)\b|тімлід|керівник|стажер/i,
  middle:    /\bmiddle\b|\bmid\b|середн/i,
  remote:    /remote|віддален|дистанц|full[- ]?remote|work from home/i,
  kyiv:      /київ|kyiv|kiev/i,
  otherCity: /львів|lviv|харків|kharkiv|дніпро|dnipro|одеса|odesa|вінниця|vinnytsia|івано|ivano|ужгород|uzhhorod|чернівці|chernivtsi|тернопіль|ternopil|рівне|rivne|житомир|zhytomyr|запоріжжя|zaporizhzhia|луцьк|lutsk|warsaw|варшав|krak|wroc|вроцлав|gdansk|gdańsk|гданськ|gdynia|poznan|poznań|lodz|łódź|katowice|sofia|bucharest|tallinn|riga|vilnius|lisbon|madrid|barcelona|limassol|cyprus|кіпр|berlin|prague|лондон|london|poland|польщ|за кордоном|abroad/i,
  relocation:/relocat|релокац|переїзд/i,
  nonQaRole: /\b(uav|drone|дрон|pilot|пілот|support engineer|game tester|ігор|trainer|mentor|teacher|викладач|ментор)\b/i
};

// Healthcare-домен: лише продуктові сигнали. Бенефіти («медичне страхування», «health insurance», wellbeing) не рахуються.
var BENEFITS_RX = /(health|medical|dental|life)\s*(insurance|care\s*(plan|package|coverage)|coverage|benefits?|plan)|медичн\w*\s*(страхуван\w*|полі\w*|забезпеченн\w*|пакет\w*|обслуговуван\w*|допомог\w*|послуг\w*)|страхуван\w*|wellbeing|well-being|wellness|sick\s*(leave|days)|лікарнян\w*|психолог\w*|health\s*(budget|compensation)|mental health support/gi;
var HEALTH_RX = /healthcare|health\s*(tech|care|platform|product|system|domain|industry|app|data|records?)|medtech|med-tech|medical\s*(device|domain|platform|product|software|data|records?|imaging|industry|transport\w*|system)|clinical|clinic\b|clinics|hospital|patient|nemt|ehr\b|emr\b|hipaa|hl7|fhir|pharma\w*|telemed\w*|telehealth|диагност|медичн\w*\s*(продукт\w*|платформ\w*|сервіс\w*|систем\w*|сфер\w*|домен\w*|галуз\w*|заклад\w*|даних|карт\w*)|охорон\w*\s*здоров|медтех|клінік|пацієнт|лікар\w*\s*(платформ|систем|сервіс)|фармац/i;
function isHealthcare(text) { return HEALTH_RX.test(String(text || '').replace(BENEFITS_RX, ' ')); }

var SCORE = [
  { rx: /playwright/i,                                   pts: 3, why: 'Playwright' },
  { rx: /typescript|\bts\b/i,                            pts: 2, why: 'TypeScript' },
  { rx: /javascript|\bjs\b|node\.?js/i,                  pts: 1, why: 'JS' },
  { rx: /\bapi\b|postman|rest\b|grpc/i,                  pts: 1, why: 'API' },
  { rx: /\bsql\b|postgres|mysql/i,                       pts: 1, why: 'SQL' },
  { test: isHealthcare, pts: 3, why: 'healthcare' },
  { rx: /manual.*(automat|автомат)|(automat|автомат).*manual|ручн.*автомат/i, pts: 1, why: 'Manual+Auto' }
];

// ======================= ЛОГІКА (чиста, тестується без Google) =======================
function decodeEntities(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;|&apos;/g, "'").replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(+n); })
    .replace(/&amp;/g, '&');
}

function stripHtml(s) {
  return decodeEntities(decodeEntities(s)).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function tag_(block, name) {
  var m = block.match(new RegExp('<' + name + '[^>]*>([\\s\\S]*?)</' + name + '>'));
  return m ? m[1] : '';
}

function parseRss(xml, source) {
  var out = [];
  var blocks = String(xml).match(/<item>[\s\S]*?<\/item>/g) || [];
  blocks.forEach(function (b) {
    var title = stripHtml(tag_(b, 'title'));
    var link = stripHtml(tag_(b, 'link')).replace(/\?utm_source=jobsrss$/, '');
    var text = stripHtml(tag_(b, 'description'));
    var pub = tag_(b, 'pubDate');
    var company = '', location = '';
    // DOU: "Роль в Компанія, Місто"
    var m = title.match(/^(.*) в (.+?)(?:, (.+))?$/);
    if (source === 'DOU' && m) { title = m[1]; company = m[2]; location = m[3] || ''; }
    var idm = link.match(/vacancies\/(\d+)|jobs\/(\d+)/);
    out.push({
      source: source,
      id: source + ':' + (idm ? (idm[1] || idm[2]) : link),
      title: title, company: company, location: location,
      link: link, text: text,
      date: pub ? new Date(pub) : null
    });
  });
  return out;
}

/** Мінімальна вимога досвіду в роках (найбільша з нижніх меж, що згадуються). */
function requiredYears(text) {
  var rx = /(\d{1,2})(?:[.,]5)?\s*\+?\s*(?:[-–—]\s*\d{1,2}\s*)?(?:\+\s*)?(?:years?|yrs?|рок|рік|років)/gi;
  var m, max = 0;
  while ((m = rx.exec(text))) {
    var n = +m[1];
    if (n >= 1 && n <= 10 && n > max) max = n;
  }
  return max;
}

/** Повертає {min,max} у $ або null. */
function parseSalary(text) {
  var m = text.match(/\$\s?(\d[\d\s,]{2,6})(?:\s*[-–—]\s*\$?\s?(\d[\d\s,]{2,6}))?|(\d[\d\s,]{2,6})\s*(?:[-–—]\s*(\d[\d\s,]{2,6})\s*)?(?:\$|usd)/i);
  if (!m) return null;
  var num = function (s) { return s ? +String(s).replace(/[\s,]/g, '') : null; };
  var a = num(m[1] || m[3]), b = num(m[2] || m[4]);
  if (!a || a < 300 || a > 15000) return null;
  return { min: a, max: b && b >= a ? b : a };
}

var OPEN_GEO = /ukrain|україн|kyiv|київ|lviv|львів|worldwide|anywhere|global|\bemea\b|\bcee\b|europe|\beu\b|international/i;
// Текст прямо каже, що потрібне громадянство, резидентство чи дозвіл на роботу в іншій країні.
var RESIDENTS_ONLY = new RegExp([
  "(?:u\\.?s\\.?|united states|uk|eu|canadian|american) (?:citizens?(?:hip)?|persons?|residents?)\\b(?: only| is required| required)",
  "(?:must|need to|required to) (?:be (?:a |an )?)?(?:currently )?(?:reside|live|located|based|resident|authori[sz]ed to work|eligible to work|legally authori[sz]ed to work)(?: and work)? (?:in|within|of) (?:the )?(?:u\\.?s\\.?a?|united states|uk|united kingdom|eu|european union|canada|india|latam|latin america|philippines|brazil)(?!\\w)",
  "(?:right to work|work authori[sz]ation|work permit) (?:in|for) (?:the )?(?:u\\.?s\\.?a?|united states|uk|united kingdom|eu|european union|canada)(?!\\w)",
  "security clearance"
].join('|'), 'i');

/** Чи може претендувати людина, що живе в Україні. Країна компанії не важлива. */
function openToUkraine(it) {
  if (RESIDENTS_ONLY.test(it.text || '')) return false;
  var loc = String(it.location || '').replace(/\bremote\b|\bhome based\b|віддалено/gi, '').replace(/[\s,;|()\/-]+/g, ' ').trim();
  return !loc || OPEN_GEO.test(loc);
}

function levelOf(title) {
  if (/\b(senior|sr\.?)\b/i.test(title)) return 'Senior';
  if (/\b(lead|head|principal|staff)\b|тімлід|керівник/i.test(title)) return 'Lead';
  if (/\b(manager|director|architect)\b/i.test(title)) return 'Manager';
  if (/\b(junior|jr\.?)\b/i.test(title)) return 'Junior';
  if (/\b(intern|internship|trainee)\b|стажер|стажув/i.test(title)) return 'Trainee';
  return '';
}

function isAgency(company) {
  return /recruit|agency|staffing|talent|hr\b|headhunt|кадров|рекрут/i.test(company || '');
}

// «Quality» поза ІТ: харчова безпека, виробництво, склад, підтримка, аудит. Таке взагалі не показуємо.
var NON_SOFTWARE_QA = /food|safety|forklift|manufactur|warehouse|factory|plant\b|\bcmf\b|hardware quality|supplier|process quality|laborator|\blab\b|clinical quality|regulatory|officer|inspector|auditor|\bqc\b|quality control|sellers? quality|support excellence|quality performance|quality of service|data scientist|product owner|call quality|customer quality|quality coach|growth marketing|construction|welding|pharmaceutical quality|gmp\b|iso\s?9001/i;
var SOFTWARE_HINT = /software|web|mobile|\bapp\b|\bapi\b|automation|test cases?|bug|jira|selenium|playwright|cypress|regression|frontend|backend|saas|platform|ci\/cd|програмн/i;

function isSoftwareQA(it) {
  var title = String(it.title || '');
  if (NON_SOFTWARE_QA.test(title)) return false;
  if (/\b(qa|aqa|sdet|test|tester|testing)\b|тестувальник|тестуванн/i.test(title)) return true;
  return SOFTWARE_HINT.test(title + ' ' + (it.text || '')) && !NON_SOFTWARE_QA.test(it.text || '');
}

// «Office only», «on-site» у назві чи локації перекриває слово remote десь у тексті.
var OFFICE_ONLY = /office[- ]only|on[- ]?site( only)?|in[- ]office|onsite|on site|work from (the )?office|тільки офіс|лише офіс/i;

function evaluate(it) {
  var title = it.title, all = title + ' ' + it.location + ' ' + it.text;
  if (!RX.qaTitle.test(title)) return { ok: false, reject: 'не QA' };
  if (!isSoftwareQA(it)) return { ok: false, reject: 'не QA' };
  if (RX.nonQaRole.test(title)) return { ok: false, reject: 'не та роль' };
  var lvl = levelOf(title);
  if (lvl && !RX.middle.test(title)) return { ok: false, reject: lvl };
  if ((lvl === 'Senior' || lvl === 'Lead') && !/middle\s*\+?\s*\/\s*senior/i.test(title)) return { ok: false, reject: lvl };

  var years = requiredYears(it.text);
  if (years >= 5) return { ok: false, reject: years + '+ р.' };

  var officeOnly = OFFICE_ONLY.test(title + ' ' + (it.location || ''));
  var isRemote = !officeOnly && (RX.remote.test(it.location + ' ' + title) || RX.remote.test(it.text));
  if (officeOnly && !RX.kyiv.test(title + ' ' + it.location)) return { ok: false, reject: 'локація' };
  var isKyiv = RX.kyiv.test(it.location + ' ' + it.text);
  var onsite = /\b(office|on[- ]?site|onsite)\b|офіс|в офісі/i.test(it.location + ' ' + it.text);
  var elsewhere = RX.otherCity.test(it.location + ' ' + title + ' ' + it.text);
  if (!isRemote && !isKyiv && (elsewhere || onsite)) return { ok: false, reject: 'локація' };
  if (!isRemote && RX.relocation.test(it.text)) return { ok: false, reject: 'релокація' };
  if (it.location && !isRemote && !RX.kyiv.test(it.location) && RX.otherCity.test(it.location)) return { ok: false, reject: 'інше місто' };

  // На іноземних сайтах «$» у тексті часто бюджет на навчання чи офіс, тому беремо лише окреме поле ставки
  var sal = it.ats ? it.salary || null : parseSalary(all);
  if (sal && sal.max < CONFIG.MIN_SALARY) return { ok: false, reject: 'ставка < $' + CONFIG.MIN_SALARY };

  var score = 0, reasons = [];
  SCORE.forEach(function (s) { if (s.test ? s.test(all) : s.rx.test(all)) { score += s.pts; reasons.push(s.why); } });
  if (isRemote) { score += 2; reasons.push('remote'); }
  else if (isKyiv) { score += 1; reasons.push('Київ'); }
  else { reasons.push('формат не вказано'); }
  if (RX.middle.test(title)) { score += 1; reasons.push('Middle'); }
  if (/java\b|python|c#|\.net|kotlin|swift/i.test(all) && !/typescript|javascript|playwright|\bjs\b|\bts\b/i.test(all)) {
    score -= 2; reasons.push('стек не TS');
  }
  if (years === 4) { score -= 2; reasons.push('4 р.'); }
  if (isAgency(it.company)) { score -= 1; reasons.push('агенція'); }
  if (sal && sal.max >= 2400) { score += 1; reasons.push('$' + sal.min + (sal.max > sal.min ? '–' + sal.max : '')); }

  return { ok: true, score: score, reasons: reasons, years: years, salary: sal, remote: isRemote };
}

function channelFor(it) {
  if (/^(himalayas|remotive|remoteok|jobicy|weworkremotely)$/.test(it.ats)) return 'Сайт компанії (знайдено на ' + it.ats + ')';
  if (it.ats) return 'Сайт компанії (' + it.ats + ')';
  if (it.source === 'LinkedIn') return 'LinkedIn (Easy Apply або сайт компанії)';
  if (it.source === 'Djinni' && it.eval.years <= 3) return 'Djinni';
  return it.source === 'Djinni' ? 'LinkedIn/сайт (Djinni блокує ' + it.eval.years + ' р.)' : 'DOU';
}

function escHtml(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

var NEG = { 'агенція': 'через рекрутингову агенцію', 'стек не TS': 'стек не TS/JS', '4 р.': 'хочуть 4 роки', 'формат не вказано': 'формат роботи не вказано' };

function tier(score) {
  if (score >= 10) return '🔥 <b>Топ-збіг</b>';
  if (score >= 7) return '⭐ <b>Добрий збіг</b>';
  return '👍 <b>Може підійти</b>';
}

function formatMessage(it) {
  var e = it.eval;
  var pos = e.reasons.filter(function (r) { return !NEG[r] && !/^\$/.test(r) && r !== 'remote' && r !== 'Київ' && r !== 'Middle'; });
  var neg = e.reasons.filter(function (r) { return NEG[r]; }).map(function (r) { return NEG[r]; });
  var where = [shortPlace(it.location) || (e.remote ? 'віддалено' : '')].filter(String).join('');
  var lines = [];
  lines.push(tier(e.score) + ' · ' + e.score + ' балів');
  lines.push('');
  lines.push('💼 <b>' + escHtml(it.title) + '</b>');
  if (it.company || where) lines.push('🏢 ' + escHtml([it.company, where].filter(String).join(' · ')));
  lines.push('');
  if (pos.length) lines.push('✅ ' + escHtml(pos.join(' · ')));
  if (neg.length) lines.push('⚠️ ' + escHtml(neg.join(' · ')));
  if (e.years) lines.push('🎓 Досвід: ' + e.years + '+ р.');
  if (e.salary) lines.push('💵 Вилка: $' + e.salary.min + (e.salary.max > e.salary.min ? '–' + e.salary.max : ''));
  lines.push('💰 Називай: <b>' + escHtml(rateFor(it)) + '</b>');
  lines.push('📮 Куди подавати: ' + escHtml(channelFor(it)));
  return lines.join('\n');
}

var REJECT_UA = {
  'Senior': 'Senior, вище твого рівня', 'Lead': 'керівна роль (Lead/Head)', 'Manager': 'менеджерська роль',
  'Junior': 'Junior, нижче твого рівня', 'Trainee': 'стажування',
  'рівень': 'рівень не Middle', 'локація': 'офіс не в Києві', 'інше місто': 'інше місто', 'релокація': 'потрібна релокація',
  'не та роль': 'не класичне QA', 'вже в трекері': 'вже є в трекері'
};
function friendlyNote(note) {
  if (REJECT_UA[note]) return REJECT_UA[note];
  if (/^\d\+ р\.$/.test(note)) return 'хочуть ' + note.replace(' р.', ' років');
  if (/^бал/.test(note)) return 'слабкий збіг, ' + note;
  return note;
}


function parseLinkedIn(html) {
  var out = [];
  var cards = String(html).split(/<li[\s>]/).slice(1);
  cards.forEach(function (c) {
    var link = (c.match(/class="base-card__full-link[^"]*"\s+href="([^"]+)"/) || c.match(/href="(https:\/\/[a-z.]*linkedin\.com\/jobs\/view\/[^"]+)"/) || [])[1];
    if (!link) return;
    link = decodeEntities(link).split('?')[0];
    var id = (c.match(/jobPosting:(\d+)/) || link.match(/-(\d{6,})\/?$/) || [])[1] || link;
    var pick = function (cls) { var m = c.match(new RegExp('class="[^"]*' + cls + '[^"]*"[^>]*>([\\s\\S]*?)</(?:h3|h4|span|a)>')); return m ? stripHtml(m[1]) : ''; };
    var dt = (c.match(/<time[^>]*datetime="([^"]+)"/) || [])[1];
    out.push({
      source: 'LinkedIn', id: 'LinkedIn:' + id,
      title: pick('base-search-card__title'),
      company: pick('base-search-card__subtitle'),
      location: pick('job-search-card__location'),
      link: link, text: '', date: dt ? new Date(dt) : null
    });
  });
  return out;
}

/** Яку ставку називати: "$X (мін. $Y)" за правилами трекера. */
function rateFor(it) {
  var e = it.eval || {}, all = it.title + ' ' + it.text;
  var r100 = function (n) { return Math.round(n / 100) * 100; };
  if (e.salary && e.salary.max > e.salary.min) {
    var x = r100(e.salary.min + (e.salary.max - e.salary.min) / 3);
    return '$' + x + ' (мін. $' + e.salary.min + ')';
  }
  if (e.salary) return '$' + e.salary.min + ' (як у вакансії)';
  var auto = /automat|aqa|sdet|playwright|автоматиз/i.test(all);
  var x2 = auto ? 2500 : 2000, min = auto ? 2200 : 1800;
  if (isHealthcare(all)) { x2 += 200; min += 100; }
  return '$' + x2 + ' (мін. $' + min + ')';
}

/** Готовий супровідний лист без LLM: шаблон за типом вакансії. */
function coverLetter(it) {
  var all = it.title + ' ' + it.text;
  var ua = /[а-яіїєґ]{4,}/i.test(it.text) && !/[a-z]{4,}\s[a-z]{4,}\s[a-z]{4,}/i.test(it.text.slice(0, 300));
  var auto = /automat|aqa|sdet|playwright|typescript|автоматиз/i.test(all);
  var health = isHealthcare(all);
  var api = /\bapi\b|grpc|postman|rest\b/i.test(all);
  var role = it.title.replace(/\s*\(.*?\)\s*/g, ' ').trim();
  if (ua) {
    return 'Добрий день! Хочу податися на ' + role + '. ' +
      (auto ? 'Я QA Automation, 3+ роки, з них 2+ пишу Playwright + TypeScript у продакшені: у US healthcare-платформі з нуля зібрав 127 UI/API тестів, регрес скоротився з 7 до 2 год. '
            : 'Я QA з 3+ роками досвіду, manual + automation: у US healthcare-платформі з нуля зібрав 127 UI/API тестів (Playwright + TS), регрес скоротився з 7 до 2 год. ') +
      (api ? 'REST і gRPC, перевірки в PostgreSQL, тести в GitHub Actions. ' : '') +
      (health ? 'Медичний домен знаю зсередини: понад рік на US NEMT-проєкті. ' : '') +
      'Буду радий короткому дзвінку. Ілля Литвиненко';
  }
  return 'Hi! I would like to apply for the ' + role + ' role. ' +
    (auto ? 'I am a QA Automation Engineer with 3+ years of experience, 2+ of them writing Playwright + TypeScript tests in production. '
          : 'I am a QA engineer with 3+ years of manual and automation experience. ') +
    'On a US healthcare platform I built a Playwright + TS suite from zero (127 UI and API tests) and cut regression from 7h to 2h. ' +
    (api ? 'I test REST and gRPC APIs, check data in PostgreSQL and run suites in GitHub Actions. ' : '') +
    (health ? 'I know the healthcare domain from the inside: over a year on a US medical transportation product. ' : '') +
    'Happy to jump on a short call. Illia Lytvynenko';
}

/** Світові сайти перелічують по 50 країн: для повідомлення досить кількох. */
function shortPlace(loc) {
  var parts = String(loc || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  if (parts.length <= 4) return parts.join(', ').slice(0, 100);
  var keep = parts.filter(function (p) { return /^(remote|ukraine|україна)$/i.test(p); });
  if (!keep.length) keep = parts.slice(0, 2);
  return keep.join(', ') + ' + ще ' + (parts.length - keep.length);
}

/** Нічна тиша: вакансії збираємо, але в Telegram не шлемо. */
function isQuiet(now) {
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Kyiv', hour: '2-digit', hourCycle: 'h23' }).format(now || new Date()));
  return h < CONFIG.WORK_HOURS[0] || h >= CONFIG.WORK_HOURS[1];
}

module.exports = { isSoftwareQA, isQuiet, shortPlace, openToUkraine, isHealthcare, isAgency, levelOf, friendlyNote, parseLinkedIn, rateFor, coverLetter, CONFIG, parseRss, evaluate, requiredYears, parseSalary, formatMessage, channelFor };
