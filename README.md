# job-radar

Приватний Telegram-бот, який щогодини (8–22 Київ) перевіряє RSS DOU (QA) і Djinni (QA Automation, QA)
і надсилає лише ті вакансії, що підходять: Middle, до 4 р. досвіду, remote або Київ, без релокації,
$2,000+, бал за Playwright/TypeScript/API/SQL/healthcare. Без LLM, безкоштовно (GitHub Actions).

- Налаштування фільтра: `src/lib.js` → `CONFIG`, `RX`, `SCORE`.
- Не пропонувати компанії: додай назву в `state/blocked_companies.txt` (по одній у рядку).
- Знахідки: `state/found.jsonl`. Бачені: `state/seen.json`.
- Токен бота: Settings → Secrets → Actions → `TELEGRAM_TOKEN` (у коді його немає).
- Ручний запуск: Actions → job-radar → Run workflow. Вимкнути: Actions → job-radar → Disable workflow.
