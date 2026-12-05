import { Inject, Injectable } from '@nestjs/common';
import { type Db, type Schedule } from '@org/db';
import { LIMITS, type ChannelKey } from '@org/shared';
import { DB } from '../db/db.module';
import { ApiError } from '../common/errors/api-error';
import { CHANNEL_KEYS } from '../channels/registry';
import { computeNext, computeNextRuns, validateCron } from '../scheduler/cron';
import { AppLogger } from '../common/logger/app-logger';

export interface ScheduleDto {
  id: string;
  personId: string;
  cron: string;
  channels: ChannelKey[];
  isActive: boolean;
  nextRunAt: string | null;
  lastRunAt: string | null;
  createdAt: string;
}

@Injectable()
export class SchedulesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(AppLogger) private readonly log: AppLogger,
  ) {}

  async list(userId: string): Promise<ScheduleDto[]> {
    const rows = await this.db.schedule.findMany({ where: { userId } });
    return rows.map(toDto);
  }

  async create(
    userId: string,
    input: { personId: string; cron: string; channels: ChannelKey[] },
  ): Promise<ScheduleDto> {
    const person = await this.db.person.findFirst({
      where: { id: input.personId, userId },
      select: { id: true },
    });
    if (!person) throw ApiError.notFound('Профиль не найден');

    const tz = await this.timezone(userId);
    const cronCheck = validateCron(input.cron, tz);
    if (!cronCheck.ok) {
      throw ApiError.validation(cronCheck.message ?? 'Некорректный cron', {
        field: 'cron', reason: cronCheck.reason,
      });
    }
    await this.assertChannelsConnected(userId, input.channels);
    await this.assertActiveLimit(userId);

    const nextRunAt = computeNext(input.cron, tz);
    const row = await this.db.schedule.create({
      data: {
        userId,
        personId: input.personId,
        cron: input.cron,
        channels: input.channels,
        nextRunAt,
      },
    });

    this.log.pino.info({ userId, scheduleId: row.id, nextRunAt }, 'schedule created');
    return toDto(row);
  }

  async update(
    userId: string,
    id: string,
    patch: { cron?: string; channels?: ChannelKey[]; isActive?: boolean },
  ): Promise<ScheduleDto> {
    const current = await this.findOwned(userId, id);
    const tz = await this.timezone(userId);

    const data: Parameters<Db['schedule']['update']>[0]['data'] = { updatedAt: new Date() };

    if (patch.cron !== undefined) {
      const check = validateCron(patch.cron, tz);
      if (!check.ok) {
        throw ApiError.validation(check.message ?? 'Некорректный cron', {
          field: 'cron', reason: check.reason,
        });
      }
      data.cron = patch.cron;
      data.nextRunAt = computeNext(patch.cron, tz);
    }
    if (patch.channels !== undefined) {
      await this.assertChannelsConnected(userId, patch.channels);
      data.channels = patch.channels;
    }
    if (patch.isActive !== undefined) {
      if (patch.isActive && !current.isActive) await this.assertActiveLimit(userId);
      data.isActive = patch.isActive;
      if (patch.isActive && !patch.cron) {
        data.nextRunAt = computeNext(patch.cron ?? current.cron, tz);
      }
      if (!patch.isActive) data.nextRunAt = null;
    }

    const row = await this.db.schedule.update({ where: { id }, data });
    return toDto(row);
  }

  async remove(userId: string, id: string): Promise<void> {
    await this.findOwned(userId, id);
    await this.db.schedule.delete({ where: { id } });
  }

  async preview(cron: string, timezone?: string): Promise<{ nextRuns: string[] }> {
    const tz = timezone ?? 'Europe/Moscow';
    const check = validateCron(cron, tz);
    if (!check.ok) {
      throw ApiError.validation(check.message ?? 'Некорректный cron', {
        field: 'cron', reason: check.reason,
      });
    }
    return { nextRuns: computeNextRuns(cron, tz, new Date(), 5).map((d) => d.toISOString()) };
  }

  /** FR-3.7: recompute next_run_at for every active schedule of a user. */
  async rescheduleAll(userId: string): Promise<void> {
    const tz = await this.timezone(userId);
    const rows = await this.db.schedule.findMany({
      where: { userId, isActive: true },
      select: { id: true, cron: true },
    });
    for (const row of rows) {
      const nextRunAt = computeNext(row.cron, tz);
      await this.db.schedule.update({
        where: { id: row.id },
        data: { nextRunAt, updatedAt: new Date() },
      });
    }
    this.log.pino.info({ userId, count: rows.length }, 'schedules rescheduled');
  }

  async timezone(userId: string): Promise<string> {
    const row = await this.db.user.findUnique({
      where: { id: userId },
      select: { timezone: true },
    });
    return row?.timezone ?? 'Europe/Moscow';
  }

  /** FR-5.5 / §19: a channel selected in a schedule must be connected. */
  private async assertChannelsConnected(userId: string, channels: ChannelKey[]): Promise<void> {
    if (!channels.length) {
      throw ApiError.validation('Выберите хотя бы один канал', { field: 'channels' });
    }
    const unknown = channels.filter((c) => !CHANNEL_KEYS.includes(c));
    if (unknown.length) {
      throw ApiError.validation('Неизвестный канал', { field: 'channels', unknown });
    }
    const connected = await this.db.userChannel.findMany({
      where: { userId, channel: { in: channels }, verifiedAt: { not: null } },
      select: { channel: true },
    });
    const connectedKeys = new Set(connected.map((c) => c.channel));
    const missing = channels.filter((c) => !connectedKeys.has(c));
    if (missing.length) {
      throw ApiError.validation('Канал не подключён', {
        field: 'channels', reason: 'channel_not_connected', missing,
      });
    }
  }

  /** FR-3.3: at most 7 active schedules per user. */
  private async assertActiveLimit(userId: string): Promise<void> {
    const count = await this.db.schedule.count({ where: { userId, isActive: true } });
    if (count >= LIMITS.activeSchedules) {
      throw ApiError.validation(`Максимум ${LIMITS.activeSchedules} активных расписаний`, {
        field: 'schedules', reason: 'active_limit', limit: LIMITS.activeSchedules,
      });
    }
  }

  private async findOwned(userId: string, id: string): Promise<Schedule> {
    const row = await this.db.schedule.findFirst({ where: { id, userId } });
    if (!row) throw ApiError.notFound('Расписание не найдено');
    return row;
  }
}

function toDto(row: Schedule): ScheduleDto {
  return {
    id: row.id,
    personId: row.personId,
    cron: row.cron,
    channels: row.channels as ChannelKey[],
    isActive: row.isActive,
    nextRunAt: row.nextRunAt?.toISOString() ?? null,
    lastRunAt: row.lastRunAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}
