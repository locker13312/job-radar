<p align="center">
  <img src="assets/avatar.png" width="140" alt="QA Job Radar">
</p>

<h1 align="center">QA Job Radar</h1>

<p align="center">
  Персональний Telegram-бот, який кожні 5 хвилин шукає нові QA-вакансії<br>
  і надсилає їх з оцінкою, ставкою і готовим супровідним листом.
</p>

<p align="center">
  <a href="../../actions/workflows/radar.yml"><img src="../../actions/workflows/radar.yml/badge.svg" alt="radar status"></a>
  <a href="../../actions/workflows/test.yml"><img src="../../actions/workflows/test.yml/badge.svg" alt="tests"></a>
  <img src="https://img.shields.io/badge/node-20-339933?logo=node.js&logoColor=white" alt="Node 20">
  <img src="https://img.shields.io/badge/dependencies-0-success" alt="0 dependencies">
  <img src="https://img.shields.io/badge/hosting-GitHub%20Actions-2088FF?logo=githubactions&logoColor=white" alt="GitHub Actions">
  <img src="https://img.shields.io/badge/cost-%240-brightgreen" alt="$0">
</p>

---

## ✨ Що вміє

- 📡 **Джерела:** DOU, Djinni, LinkedIn, світові сайти з remote-роботою ([Himalayas](https://himalayas.app), [Remotive](https://remotive.com), [Remote OK](https://remoteok.com), [Jobicy](https://jobicy.com), [We Work Remotely](https://weworkremotely.com)) і кар'єрні сторінки ~97 компаній (PeopleForce, Greenhouse, Lever, Ashby, Workable, Recruitee, SmartRecruiters, Teamtailor, BambooHR).
- ⚡ **Швидко:** перевірка кожні 5 хвилин цілодобово, кожна вакансія окремим повідомленням. З 22:00 до 8:00 за Києвом бот мовчить, а нічні знахідки надсилає зранку.
- 🎯 **Оцінка релевантності:** бали за стек, домен, рівень і формат роботи. Найкращі збіги йдуть першими.
- 💰 **Яку ставку називати:** розраховується з вилки вакансії або ринкових орієнтирів.
- ✉️ **Супровідний лист:** готовий шаблон EN/UA під тип вакансії, копіюється одним тапом.
- 🚀 **Подача у 2 тапи:** кнопка «Подати зараз» відкриває вакансію.
- ⭐ **Синхронізація з таблицею:** кнопка «В таблицю» (або лайк) додає вакансію в Google-таблицю трекера через Apps Script webhook.
- 🗂 **Без спаму:** сильні збіги (5+ балів) приходять одразу, слабші — одним дайджестом раз на годину; той самий пост у різних містах приходить один раз.
- 🧠 **Без LLM і без серверів:** чистий Node.js без залежностей, працює безкоштовно на GitHub Actions.

## 🛠 Як це працює

```mermaid
flowchart LR
  A[DOU RSS] --> P
  B[Djinni RSS] --> P
  C[LinkedIn] --> P
  D[Сайти компаній / ATS] --> P
  P[Парсинг] --> F[Дедуп + оцінка]
  F --> T[Telegram]
  F --> S[(state/ у репо)]
```

1. Workflow `job-radar` працює «ланцюжком»: один запуск крутиться ~5,7 години, перевіряє джерела кожні 5 хвилин, а наприкінці запускає сам себе. Cron раз на 3 години страхує, якщо ланцюжок обірветься.
2. Усе вже бачене зберігається в `state/seen.json`, тож повторів немає.
3. LinkedIn і сайти компаній опитуються раз на годину, щоб не перевантажувати їх.

## 🎯 Як рахуються бали

| Сигнал | Бали |
|---|---|
| Playwright | **+3** |
| Healthcare / medical / NEMT | **+3** |
| TypeScript | **+2** |
| Remote | **+2** |
| JavaScript, API (REST/gRPC/Postman), SQL, Middle у назві, Manual + Automation, вилка від $2,400 | **+1** кожен |
| Офіс у Києві | **+1** |
| Стек лише Java / Python / C# | **−2** |
| Вимога 4 роки досвіду | **−2** |

**Країна компанії не важлива.** Вакансії з іноземних сайтів приходять, якщо можуть узяти людину з України. Лише для резидентів США, ЄС чи інших країн бот пропускає мовчки. Вилка нижче $1,650 відсіюється.

**🔥 Топ-збіг** — 10+ балів · **⭐ Добрий збіг** — 7–9 · **👍 Може підійти** — 5–6. Решта нових QA-вакансій теж приходить, коротко і з причиною, чому вони нижче: Senior, 5+ років, офіс не в Києві, релокація тощо.

## ⚙️ Налаштування

| Що | Де |
|---|---|
| Ваги, пороги, джерела | `src/lib.js` → `CONFIG`, `SCORE` |
| Компанії (ATS) | `src/companies.json` |
| Знайти ATS нових компаній | додати назву в `src/candidates.json` → Actions → **discover-ats** |
| Аватарка й опис бота | `assets/avatar.png`, `src/setup-bot.js` → Actions → **bot-profile** |
| Пропускати компанію | `state/blocked_companies.txt` (sha256[:16] назви) |
| Webhook у Google-таблицю | `docs/sheet-webhook.gs` → Secret `SHEET_WEBHOOK` |
| Зупинити бота | Actions → job-radar → **Disable workflow** |

## 🧪 Тести

```bash
npm test        # unit-тести: парсинг, фільтри, бали, ставка, супровідний лист
npm run dry     # прогін без надсилання в Telegram
```

Тести запускаються в GitHub Actions на кожен push.

## 🔒 Безпека

- Токен бота лежить лише в **Settings → Secrets → `TELEGRAM_TOKEN`**. У коді, історії та логах його немає.
- Workflow запускається тільки за розкладом або власником репо. Pull request з форків доступу до секретів не мають.
- Лише публічні сторінки вакансій, без логінів і автоподачі.

## 📁 Структура

```
src/
  run.js          головний цикл: збір → оцінка → Telegram
  lib.js          парсинг RSS/LinkedIn, бали, ставка, супровідний лист, формат повідомлень
  ats.js          адаптери кар'єрних сторінок (Greenhouse, Lever, Ashby, PeopleForce…)
  discover.js     пошук ATS для нових компаній
  listen.js       слухає кнопки ⭐ і лайки між перевірками
  sheet.js        запис у Google-таблицю (webhook) + черга
  common.js       стан, Telegram API, дедуп
  setup-bot.js    аватарка й опис бота
tests/            unit-тести парсерів і оцінки (node:test, `npm test`)
docs/             Apps Script для таблиці
state/            що вже бачено, знахідки, службові позначки часу
assets/avatar.png
```
