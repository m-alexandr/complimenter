import { Body, Controller, Delete, Get, HttpCode, Inject, Patch } from '@nestjs/common';
import { type Db } from '@org/db';
import { LIMITS } from '@org/shared';
import { CurrentUser, type AuthUser } from '../common/decorators/current-user.decorator';
import { ApiError } from '../common/errors/api-error';
import { DB } from '../db/db.module';
import { SchedulesService } from '../schedules/schedules.service';
import { AppLogger } from '../common/logger/app-logger';

const TIMEZONE_RE = /^[A-Za-z]+\/[A-Za-z_+\-/]+$/;

@Controller('api/me')
export class MeController {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly schedules: SchedulesService,
    @Inject(AppLogger) private readonly log: AppLogger,
  ) {}

  @Get()
  async me(@CurrentUser() user: AuthUser) {
    return this.payload(user.id);
  }

  /** FR-8.1 + FR-3.7: changing the timezone recomputes every active schedule. */
  @Patch()
  async update(@CurrentUser() user: AuthUser, @Body() body: { timezone?: string }) {
    if (body.timezone !== undefined) {
      if (!TIMEZONE_RE.test(body.timezone)) {
        throw ApiError.validation('Некорректный часовой пояс', { field: 'timezone' });
      }
      try {
        new Intl.DateTimeFormat('ru-RU', { timeZone: body.timezone });
      } catch {
        throw ApiError.validation('Неизвестный часовой пояс', { field: 'timezone' });
      }
      await this.db.user.update({
        where: { id: user.id },
        data: { timezone: body.timezone, updatedAt: new Date() },
      });
      await this.schedules.rescheduleAll(user.id);
    }
    return this.payload(user.id);
  }

  /** FR-8.3: full account deletion; everything cascades. */
  @Delete()
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser) {
    await this.db.user.delete({ where: { id: user.id } });
    this.log.pino.info({ userId: user.id }, 'account deleted');
  }

  private async payload(userId: string) {
    const u = await this.db.user.findUnique({ where: { id: userId } });
    if (!u) throw ApiError.unauthorized();

    const [personCount, activeSchedules] = await Promise.all([
      this.db.person.count({ where: { userId } }),
      this.db.schedule.count({ where: { userId, isActive: true } }),
    ]);

    return {
      id: u.id,
      email: u.email,
      name: u.name,
      tgUsername: u.tgUsername,
      avatarUrl: u.avatarUrl,
      timezone: u.timezone,
      limits: {
        persons: { used: personCount, max: LIMITS.persons },
        activeSchedules: { used: activeSchedules, max: LIMITS.activeSchedules },
        manualPerDay: LIMITS.manualPerDay,
        manualPerPersonPerHour: LIMITS.manualPerPersonPerHour,
        regenerationsPerHour: LIMITS.regenerationsPerHour,
      },
    };
  }
}
