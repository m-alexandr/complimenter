# DECISIONS

Решения, принятые по ходу реализации там, где спецификация оставляла выбор
или расходилась с фактическим состоянием репозитория.

## Стек и архитектура

1. **Nx вместо Turborepo.** В репозитории уже был рабочий Nx 24 с настроенными
   таргетами. Nx покрывает всё, что даёт Turborepo (кеш, пайплайны, параллелизм),
   пересборка на Turborepo была бы чистым регрессом. (по согласованию с заказчиком)

2. **Next.js 16, а не 15.** Воркспейс сгенерирован на Next 16.4.6 / Turbopack.
   Contract-API App Router и route handlers идентичны, понижение версии сломало
   бы сгенерированный проект.

3. **Бэкенд на NestJS (`apps/api`), а не route handlers в Next.** По решению
   заказчика API остаётся отдельным приложением на NestJS. Спецификация §6/§23
   описывает Next-как-BFF — контракты §15 сохранены полностью, меняется только
   их хост (`apps/api` вместо `apps/web/src/app/api`).

4. **`packages/shared`** — Zod-схемы, типы каналов, константы лимитов,
   `messages`-строки. **`packages/db`** — Drizzle-схема и миграции.

5. **UI: Tailwind v4 + локальные примитивы в стиле shadcn/ui** (`Button`, `Card`,
   `Input`, `Select`, `Textarea`, `Badge`) в `apps/web/src/components/ui`.
   CLI `shadcn` не запускался: он требует Tailwind v3-конфиг и добавляет
   зависимости, несовместимые с Nx+Next16 без ручной правки. Примитивы написаны
   вручную на тех же принципах (cva-подобные варианты, `cn()`-merge).

6. **RN-оболочка и iOS не реализуются.** По решению заказчика iOS/macOS
   игнорируются, вместо них — заглушки. Серверная часть мобильного флоу
   (`/api/auth/mobile`, `/api/auth/mobile/exchange`, `/api/channels/push/register`,
   `/auth/mobile` в вебе) реализована полностью и покрыта smoke-тестами, чтобы
   готовая оболочка могла подключиться без доработок API.

## Аутентификация

7. **Собственные сессии вместо Auth.js adapter.** Auth.js v5 не даёт публичного
   API «создать сессию» из произвольного handler'а, а §8.2 требует именно этого
   после обмена одноразового кода. Реализовано в `apps/api/src/auth`:
   `sessions` (cookie `cmpl_session`, HMAC-SHA256 от токена в БД, `httpOnly`,
   `SameSite=Lax`, `Secure` в production), TTL 30 дней.

8. **Скользящее продление (FR-1.5)** — `SessionGuard` продлевает сессию, когда
   до истечения осталось меньше `SESSION_REFRESH_DAYS` (15 дней), и переставляет
   cookie. Auth.js этого для database-сессий сам не делает.

9. **CSRF** — `SameSite=Lax` + `credentials: include` + проверка владельца на
   каждом запросе. Auth.js для кастомных роутов CSRF не обеспечивает, поэтому
   полагаться на него было нельзя.

10. **Dev-заглушка Google.** Пока нет ключей, `POST /api/auth/mobile` принимает
    `idToken` вида `dev:<sub>:<email>` и создаёт пользователя. При появлении
    `AUTH_GOOGLE_ID` включается реальная проверка через `google-auth-library`.

## Данные

11. **DDL из §7 дополнен** таблицами `accounts`, `sessions`,
    `verification_tokens` (Auth.js-совместимая форма) и `rate_limits` (§16).
    Enum'ы вынесены в PG-enum'ы; массивы каналов — `channel_key[]`.

11.1 **Drizzle заменён на Prisma ORM 7.** Схема живёт в
    `packages/db/prisma/schema.prisma` (имена таблиц/колонок/enum'ов сохранены
    через `@@map`/`@map`, поэтому DDL совпадает с прежним). Клиент генерируется
    в `packages/db/src/generated/prisma` (в `.gitignore`) и подключается через
    `@prisma/adapter-pg`. Сырой SQL оставлен там, где Prisma его не выражает:
    `FOR UPDATE SKIP LOCKED` в `worker.service.ts` и атомарный
    `insert ... on conflict do update` в `rate-limit.service.ts`.

11.2 **Соединение принудительно в UTC** (`options: '-c timezone=UTC'` в
    `packages/db/src/index.ts`). Драйвер-адаптер Prisma передаёт `timestamptz`
    как строку без смещения, поэтому при не-UTC `TimeZone` сервера каждая
    запись и фильтр по `Date` уезжали на смещение часового пояса.

12. **Курсор пагинации** — составной `(generated_at, id)`, base64url. Одиночный
    `generated_at` нестабилен при совпадающих таймстампах.

13. **`FOR UPDATE SKIP LOCKED`** выполняется сырым SQL внутри транзакции Prisma
    (`worker.service.ts`), `for update of s`.

## Генерация и доставка

14. **Порядок «сначала LLM, потом INSERT»** (§13, а не §12.1). Идемпотентность
    обеспечивает уникальный индекс `(schedule_id, run_for)` +
    `onConflictDoNothing`.

15. **Ретраи разделены по уровням:** HTTP-вызовы (vision/LLM/каналы) — таймаут
    20 с и один мгновенный повтор; межканальные повторы доставки — 60/300/1800 с
    через отложенные задачи pg-boss (`startAfter`), а не `setTimeout`.

16. **pg-boss v12** — API изменился относительно документации: очередь работает
    батчами (`handler(jobs[])`), вместо `teamSize` — `localConcurrency`, вместо
    `expireInMinutes` — `expireInSeconds`.

17. **Запрещённые слова** проверяются Unicode-aware регулярками: JS `\b` не
    работает вокруг кириллицы, поэтому используются lookaround-границы
    `(?<![\p{L}\p{N}])…(?![\p{L}\p{N}])`.

18. **`vision_status='skipped'`** остаётся в enum для совместимости, но не
    выставляется: по FR-2.1 фото обязательно.

## Инфраструктура разработки

19. **Postgres локально на порту 5433** (кластер в `.pgdata`, `initdb` из
    установленного PostgreSQL 16), потому что Docker daemon недоступен, а
    системный кластер на 5432 защищён неизвестным паролем. `docker-compose` в
    репозиторий не добавлялся.

20. **Хранилище** — `STORAGE_PROVIDER=local` (файлы в `.storage`, раздача через
    `GET /api/files/:key` после проверки сессии) либо `s3` с presigned GET
    (TTL 15 мин). Переключение по env, код общий.

21. **Провайдеры vision/LLM** — `mock` по умолчанию (детерминированные заглушки),
    `gemini`/`openai` включаются env-переменными. Позволяет прогнать весь
    сквозной сценарий без ключей.

22. **Email в dev** — код подтверждения печатается в структурированный лог
    (`email verification code (mock, no Resend key)`), письмо не отправляется.
