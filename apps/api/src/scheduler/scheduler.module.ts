import { Module } from '@nestjs/common';
import { WorkerService } from './worker.service';
import { ComplimentsModule } from '../compliments/compliments.module';
import { ChannelsModule } from '../channels/channels.module';

@Module({
  imports: [ComplimentsModule, ChannelsModule],
  providers: [WorkerService],
  exports: [WorkerService],
})
export class SchedulerModule {}
