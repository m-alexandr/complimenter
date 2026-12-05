import { Module } from '@nestjs/common';
import { ComplimentsController } from './compliments.controller';
import { ComplimentsService } from './compliments.service';
import { ComplimentGenerator } from './compliment-generator.service';
import { RateLimitService } from './rate-limit.service';
import { LlmModule } from '../llm/llm.module';
import { ChannelsModule } from '../channels/channels.module';

@Module({
  imports: [LlmModule, ChannelsModule],
  controllers: [ComplimentsController],
  providers: [ComplimentsService, ComplimentGenerator, RateLimitService],
  exports: [ComplimentsService, ComplimentGenerator, RateLimitService],
})
export class ComplimentsModule {}
