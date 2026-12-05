import {
  Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query,
} from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../common/decorators/current-user.decorator';
import { SchedulesService } from './schedules.service';
import type { ChannelKey } from '@org/shared';

@Controller('api/schedules')
export class SchedulesController {
  constructor(private readonly schedules: SchedulesService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.schedules.list(user.id);
  }

  /** Used by the editor to render upcoming runs; tz defaults to the user's own. */
  @Get('preview')
  async preview(
    @CurrentUser() user: AuthUser,
    @Query('cron') cron: string,
    @Query('tz') tz?: string,
  ) {
    return this.schedules.preview(cron, tz ?? (await this.schedules.timezone(user.id)));
  }

  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body() body: { personId: string; cron: string; channels: ChannelKey[] },
  ) {
    return this.schedules.create(user.id, body);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: { cron?: string; channels?: ChannelKey[]; isActive?: boolean },
  ) {
    return this.schedules.update(user.id, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.schedules.remove(user.id, id);
  }
}
