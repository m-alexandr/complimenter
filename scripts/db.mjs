#!/usr/bin/env node
/**
 * Управление локальным кластером Postgres из `.pgdata`.
 *
 * Порт берётся из `DATABASE_URL` (корневой `.env`), по умолчанию 5434: порт 5433
 * занят контейнером другого проекта (см. DECISIONS.md §19).
 *
 *   node scripts/db.mjs start|stop|restart|status
 *
 * Процессы запускаются с stdio: 'ignore' и detached — иначе postmaster
 * наследует пайпы вызывающего процесса, и запуск «висит» до их закрытия.
 */
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync, spawn } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pgdata = join(root, '.pgdata');
const logfile = join(pgdata, 'pg.log');

function readEnvValue(name) {
  const envFile = join(root, '.env');
  if (!existsSync(envFile)) return undefined;
  const line = readFileSync(envFile, 'utf8')
    .split(/\r?\n/)
    .find((l) => l.trim().startsWith(`${name}=`));
  return line?.slice(line.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '');
}

function findPgBin() {
  if (process.env.PG_BIN) return process.env.PG_BIN;
  const candidates = [
    'C:/Program Files/PostgreSQL/17/bin',
    'C:/Program Files/PostgreSQL/16/bin',
    'C:/Program Files/PostgreSQL/15/bin',
    '/usr/lib/postgresql/16/bin',
    '/usr/local/pgsql/bin',
  ];
  const dir = candidates.find(
    (d) => existsSync(join(d, 'pg_ctl.exe')) || existsSync(join(d, 'pg_ctl')),
  );
  return dir ?? ''; // пусто => ищем pg_ctl/pg_isready в PATH
}

const bin = findPgBin();
const tool = (name) => {
  const exe = process.platform === 'win32' ? `${name}.exe` : name;
  return bin ? join(bin, exe) : name;
};

if (!existsSync(pgdata)) {
  console.error(`Кластер не найден: ${pgdata}\nСм. README, раздел «Быстрый старт».`);
  process.exit(1);
}

const port =
  new URL(readEnvValue('DATABASE_URL') ?? 'postgres://postgres:postgres@127.0.0.1:5434/complimenter')
    .port || '5434';
const command = process.argv[2] ?? 'status';

function isReady() {
  const res = spawnSync(tool('pg_isready'), ['-h', '127.0.0.1', '-p', port], {
    stdio: 'ignore',
    env: process.env,
  });
  return res.status === 0;
}

function reportStatus() {
  const running = isReady();
  console.log(`pgdata:   ${pgdata}`);
  console.log(`port:     ${port} (из DATABASE_URL)`);
  console.log(`log:      ${logfile}`);
  console.log(`postgres: ${running ? 'отвечает' : 'НЕ отвечает'}`);
  return running;
}

async function start() {
  if (isReady()) {
    console.log(`Postgres уже запущен на 127.0.0.1:${port}.`);
    return 0;
  }
  const args = ['-D', pgdata, '-o', `-p ${port}`, '-l', logfile, '-w', 'start'];
  // stdio: 'ignore' + detached: postmaster не держит пайпы родителя.
  const child = spawn(tool('pg_ctl'), args, {
    cwd: root,
    stdio: 'ignore',
    detached: true,
    windowsHide: true,
    env: process.env,
  });
  const code = await new Promise((res) => child.on('exit', res));
  child.unref();

  if (code !== 0 && !isReady()) {
    console.error(`Не удалось запустить Postgres (pg_ctl код ${code}). Последние строки лога:`);
    console.error(tailLog());
    return 1;
  }
  for (let i = 0; i < 60 && !isReady(); i++) {
    await new Promise((r) => setTimeout(r, 500));
  }
  if (!isReady()) {
    console.error('Postgres поднялся, но не отвечает на запросы. Лог:');
    console.error(tailLog());
    return 1;
  }
  console.log(`Postgres запущен: 127.0.0.1:${port}`);
  return 0;
}

function stop() {
  if (!isReady()) {
    console.log('Postgres и так не запущен.');
    return 0;
  }
  const res = spawnSync(tool('pg_ctl'), ['-D', pgdata, '-m', 'fast', '-w', 'stop'], {
    cwd: root,
    stdio: 'ignore',
    env: process.env,
  });
  if (res.status !== 0 && isReady()) {
    console.error('Не удалось остановить Postgres. Лог:');
    console.error(tailLog());
    return 1;
  }
  console.log('Postgres остановлен.');
  return 0;
}

function tailLog(lines = 20) {
  try {
    return readFileSync(logfile, 'utf8').trimEnd().split(/\r?\n/).slice(-lines).join('\n');
  } catch {
    return `(лог недоступен: ${logfile})`;
  }
}

let code = 1;
switch (command) {
  case 'start':
    code = await start();
    break;
  case 'stop':
    code = stop();
    break;
  case 'restart':
    code = stop() === 0 ? await start() : 1;
    break;
  case 'status':
  case 'log':
    if (command === 'log') code = 0;
    else code = reportStatus() ? 0 : 1;
    if (command === 'log') console.log(tailLog(50));
    break;
  default:
    console.error('Использование: node scripts/db.mjs start|stop|restart|status|log');
}
process.exit(code);
