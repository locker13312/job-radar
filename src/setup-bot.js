// Оформлення бота: аватарка, ім'я, опис. Запускається workflow "bot-profile" вручну.
const fs = require('fs');
const path = require('path');
const TOKEN = process.env.TELEGRAM_TOKEN;
const api = m => `https://api.telegram.org/bot${TOKEN}/${m}`;

async function call(method, body) {
  const isForm = body instanceof FormData;
  const r = await fetch(api(method), {
    method: 'POST', body: isForm ? body : JSON.stringify(body),
    headers: isForm ? {} : { 'content-type': 'application/json' }, signal: AbortSignal.timeout(30000)
  });
  const j = await r.json();
  console.log(method, j.ok ? 'ok' : j.description);
}

(async () => {
  await call('setMyName', { name: 'QA Job Radar' });
  await call('setMyShortDescription', { short_description: 'Нові QA-вакансії з DOU, Djinni, LinkedIn і сайтів компаній. Кожні 5 хвилин.' });
  await call('setMyDescription', { description:
    '📡 Особистий радар QA-вакансій.\n\nКожні 5 хвилин перевіряю DOU, Djinni, LinkedIn і кар\'єрні сторінки 38 компаній. ' +
    'Найкращі збіги приходять з оцінкою, ставкою, готовим супровідним листом і кнопкою «Подати».' });
  const fd = new FormData();
  fd.append('photo', JSON.stringify({ type: 'static', photo: 'attach://avatar' }));
  fd.append('avatar', new Blob([fs.readFileSync(path.join(__dirname, '..', 'assets', 'avatar.png'))], { type: 'image/png' }), 'avatar.png');
  await call('setMyProfilePhoto', fd);
})();
