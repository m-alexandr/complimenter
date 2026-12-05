import { Module } from '@nestjs/common';
import { ChannelsController, FilesController, TgWebhookController } from './channels.controller';
import { ChannelsService } from './channels.service';

@Module({
  controllers: [ChannelsController, TgWebhookController, FilesController],
  providers: [ChannelsService],
  exports: [ChannelsService],
})
export class ChannelsApiModule {}
