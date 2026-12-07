# Комплименты

Приложение, которое по расписанию пишет тёплые комплименты близким людям:
пользователь загружает фото человека, vision-модель извлекает детали внешности,
LLM пишет комплимент, а доставка идёт в Telegram / email / push. Оценки 👍/👎
влияют на следующие генерации.

## Стек

| Слой      | Технология                                                        |
| --------- | ----------------------------------------------------------------- |
| Монорепо  | **Nx 24** (решение вместо Turborepo — см. `DECISIONS.md`)          |
| `@org/api`| **NestJS 12** + Prisma ORM + pg-boss (worker внутри процесса)      |
| `@org/web`| **Next.js 16** (App Router) + React 19 + Zustand + Tailwind v4     |
| `@org/shared` | Zod-схемы, типы каналов, константы лимитов                     |
| `@org/db` | Prisma-схема, миграции и сгенерированный клиент                     |
| БД        | PostgreSQL 16                                                      |

Актуальные отклонения от исходной спецификации и причины зафиксированы в
[`DECISIONS.md`](./DECISIONS.md).

## Быстрый старт

```bash
npm install

# 1. База. Локальный кластер на 5434 (Docker не требуется).
# Внимание: 5433 занят контейнером другого проекта (todoha), поэтому не используется.
mkdir -p .pgdata && echo postgres > /tmp/pgpw.txt
"/c/Program Files/PostgreSQL/16/bin/initdb" -D .pgdata -U postgres --pwfile=/tmp/pgpw.txt -E UTF8 --locale=C -A scram-sha-256
npm run db:start
"/c/Program Files/PostgreSQL/16/bin/psql" -h 127.0.0.1 -p 5434 -U postgres -c "create database complimenter;"

# для существующего кластера достаточно: npm run db:start

# 2. Переменные окружения
cp .env.example .env

# 3. Prisma-клиент и миграции
npx nx run @org/db:generate
npx nx run @org/db:migrate

# 4. Оба приложения (API :3000, web :4200)
npm run dev
```

Открыть http://localhost:4200. Вход — через Telegram Login Widget бота
`@complimenter_app_bot` (нужен `TG_BOT_TOKEN` в `.env` и `/setdomain` в
BotFather). Виджет требует публичный HTTPS-домен, поэтому на голом `localhost`
без токена показывается кнопка «Войти как dev-пользователь»: в development
подпись не проверяется, а в production этот путь закрыт.

## Команды

```bash
npm run dev          # API + web с hot reload
npm run dev:api      # только API      -> http://localhost:3000/api
npm run dev:web      # только web      -> http://localhost:4200
npm run build        # production-сборка обоих
npm run start        # production-запуск обоих
npm run test         # unit-тесты (Vitest)
npm run lint         # oxlint
npm run typecheck    # tsc по всем проектам
npm run db:start              # поднять локальный Postgres из .pgdata (:5434)
npm run db:stop               # остановить его
npm run db:status             # проверить, что он отвечает
npx nx run @org/db:generate    # сгенерировать Prisma-клиент из схемы
npx nx run @org/db:migrate     # применить готовые миграции (deploy)
npx nx run @org/db:migrate:dev # создать миграцию после правки schema.prisma
npx nx run @org/db:studio      # Prisma Studio
npm run db:generate            # то же самое, короткие алиасы
npm run db:migrate
npm run db:migrate:dev
npm run db:studio
npx nx graph                  # граф проектов
```

## Структура

```
apps/
  api/                     NestJS: контроллеры §15, vision/LLM-провайдеры,
                           реестр каналов, диспетчер доставки, воркер pg-boss
  web/                     Next.js: инбокс, профили, расписания, карточка
                           комплимента, каналы, настройки, /auth/mobile
packages/
  db/                      Prisma: schema.prisma, миграции, клиент
  shared/                  Zod-схемы, типы, константы
```

## Провайдеры и заглушки

Всё внешнее спрятано за env-переключателями, поэтому сквозной сценарий работает
без ключей:

| Переменная         | Значения                 | Без ключа (mock)                          |
| ------------------ | ------------------------ | ----------------------------------------- |
| `VISION_PROVIDER`  | `gemini` / `openai` / `mock` | детерминированные атрибуты            |
| `LLM_PROVIDER`     | `gemini` / `openai` / `mock` | шаблонный комплимент                  |
| `STORAGE_PROVIDER` | `s3` / `local`           | файлы в `.storage`                        |
| `AUTH_GOOGLE_ID`   | —                        | заменено входом через Telegram            |
| `TG_BOT_TOKEN`     | пусто                    | payload принимается неподписанным (dev/CI); ещё: отправка логируется |
| `RESEND_API_KEY`   | пусто                    | код подтверждения пишется в лог API       |
| `TG_BOT_TOKEN`     | пусто                    | отправка логируется, не уходит            |
| `FCM_PROJECT_ID`   | пусто                    | push логируется, не уходит                |

## API

Все эндпоинты под `/api`, ошибки в едином формате
`{ "error": { "code", "message", "details?" } }`. Коды: `unauthorized`,
`forbidden`, `not_found`, `validation_error`, `rate_limited`, `conflict`,
`payload_too_large`, `internal_error`.

Полный контракт — §15 спецификации. Реализовано:

- `POST /api/auth/telegram`, `POST /api/auth/dev-login`, `GET /api/auth/providers`,
  `POST /api/auth/deeplink`, `GET /api/auth/deeplink/status`,
  `POST /api/auth/mobile`, `POST /api/auth/mobile/exchange`, `POST /api/auth/signout`
- `GET|POST /api/persons`, `GET|PATCH|DELETE /api/persons/:id`, `POST /api/persons/:id/reanalyze`
- `GET|POST /api/schedules`, `PATCH|DELETE /api/schedules/:id`, `GET /api/schedules/preview`
- `GET /api/compliments`, `GET /api/compliments/:id`, `POST /api/compliments/request`,
  `POST /api/compliments/:id/send`, `POST /api/compliments/:id/regenerate`,
  `PATCH /api/compliments/:id/feedback`,
  `GET /api/compliments/unread-count`
- `GET /api/channels`, `POST /api/channels/tg/connect`, `DELETE /api/channels/tg`,
  `POST /api/channels/email/request`, `POST /api/channels/email/verify`,
  `DELETE /api/channels/email`, `POST /api/channels/push/register`,
  `DELETE /api/channels/push/token`
- `GET|PATCH|DELETE /api/me`, `POST /api/webhooks/tg`, `GET /api/health`

## Лимиты

30 профилей, 7 активных расписаний, 20 ручных запросов в сутки, 5 в час на
профиль, 3 регенерации в час, минимальный интервал cron — 6 часов, фото до
10 МБ, комментарий к 👎 — до 300 символов.

## Тесты

```bash
npm run test
```

Покрыто: `computeNext`/`validateCron` (включая переходы DST в Europe/Berlin),
`VisionAttributesSchema` (10 кейсов, включая null-поля), `buildPrompt`
(снапшоты для «есть/нет атрибутов», «есть/нет негативных примеров»), валидация
текста комплимента (длина, запрещённые слова, возраст числом), константы лимитов.

## Доступ

Приложение полностью закрыто авторизацией через Telegram. Гость не видит ни
одной страницы продукта:

- `apps/web/src/proxy.ts` — без cookie `cmpl_session` любой защищённый путь
  редиректится на `/unauthorized?next=…` ещё на сервере, до рендера страницы;
- `AppShell` — после ответа `GET /api/me` либо приложение, либо экран входа с
  официальным Login Widget; пока ответа нет — сплэш, при недоступном API —
  экран ошибки (fail closed);
- любой 401 от `/api/*` посреди работы сразу возвращает на экран входа.

Публичны только `/auth/mobile` (обмен одноразового кода нативной оболочкой) и
`/unauthorized`. Локальный вход без `TG_BOT_TOKEN` — кнопка dev-пользователя
(виджет Telegram требует домен, привязанный к боту, и на localhost не работает).

## Как войти

Вход только через Telegram, двумя способами — оба выдают одну и ту же
`HttpOnly` cookie-сессию:

1. **Login Widget** — работает на домене, привязанном к боту в BotFather
   (`/setdomain`). На localhost он показывает `Bot domain invalid`.
2. **Код через бота** — работает везде, включая localhost: нажмите «Получить код
   входа», отправьте боту `@complimenter_app_bot` команду `/start <код>`
   (или откройте ссылку `t.me/...`), страница сама дождётся подтверждения.

Экран входа открывает второй способ автоматически, когда видит localhost.

Локально бот получает апдейты поллингом: `TG_BOT_POLLING=true` в `.env`
(в production вместо этого ставится вебхук на `/api/webhooks/tg`).

Без `TG_BOT_TOKEN` доступна кнопка «Войти как dev-пользователь» — только при
`NODE_ENV!=production`.

## Ручной комплимент

На странице профиля две кнопки, потому что это разные действия:

- **Сгенерировать и показать** (`sendToChannels: false`) — текст создаётся и
  остаётся в инбоксе со статусом «не отправлен»; ничего и не уходит;
- **Сгенерировать и отправить сейчас** (`sendToChannels: true`) — генерирует и
  сразу доставляет во все подключённые каналы.

Уже сгенерированный превью можно отправить позже — кнопкой «Отправить сейчас»
в блоке превью или на карточке комплимента (`POST /api/compliments/:id/send`).
Если каналов нет — кнопка отправки недоступна и API отвечает 409, а не молча
ничего не делает.

## Мобильная оболочка

По решению заказчика iOS/macOS не собираются — вместо них заглушки. Серверная
часть мобильного входа готова: нативный клиент получает подписанный Telegram
Login payload → `POST /api/auth/mobile` → одноразовый код (TTL 60 с) →
`/auth/mobile?code=…` в WebView → cookie-сессия. Push-регистрация
(`POST /api/channels/push/register`) и deep-link на `/compliments/:id` тоже
готовы.
