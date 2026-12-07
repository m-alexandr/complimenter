import {
  Body, Controller, Get, Param, Patch, Post, Query,
} from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../common/decorators/current-user.decorator';
import { ComplimentsService } from './compliments.service';

@Controller('api/compliments')
export class ComplimentsController {
  constructor(private readonly compliments: ComplimentsService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('personId') personId?: string,
    @Query('feedback') feedback?: 'positive' | 'negative',
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    return this.compliments.list(user.id, {
      personId,
      feedback,
      cursor,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get('unread-count')
  unread(@CurrentUser() user: AuthUser) {
    return this.compliments.unreadCount(user.id).then((count) => ({ count }));
  }

  @Post('request')
  request(
    @CurrentUser() user: AuthUser,
    @Body() body: { personId: string; sendToChannels?: boolean },
  ) {
    return this.compliments.request(user.id, body.personId, body.sendToChannels ?? false);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.compliments.get(user.id, id);
  }

  @Post(':id/send')
  send(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.compliments.sendNow(user.id, id);
  }

  @Post(':id/regenerate')
  regenerate(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.compliments.regenerate(user.id, id);
  }

  @Patch(':id/feedback')
  feedback(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: { feedback: 'positive' | 'negative' | null; reason?: string; note?: string },
  ) {
    return this.compliments.setFeedback(user.id, id, body);
  }
}
