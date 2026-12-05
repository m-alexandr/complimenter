import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { DbModule } from '../db/db.module';
import { LoggerModule } from '../common/logger/logger.module';
import { RequestIdMiddleware } from '../common/logger/request-id.middleware';
import { ApiExceptionFilter } from '../common/errors/api-exception.filter';
import { AuthModule } from '../auth/auth.module';
import { SessionGuard } from '../auth/session.guard';
import { StorageModule } from '../storage/storage.module';
import { VisionModule } from '../vision/vision.module';
import { LlmModule } from '../llm/llm.module';
import { PersonsModule } from '../persons/persons.module';
import { SchedulesModule } from '../schedules/schedules.module';
import { ComplimentsModule } from '../compliments/compliments.module';
import { ChannelsApiModule } from '../channelsApi/channels.module';
import { MeModule } from '../me/me.module';
import { SchedulerModule } from '../scheduler/scheduler.module';
import { HealthController } from '../health/health.controller';

@Module({
  imports: [
    LoggerModule,
    DbModule,
    AuthModule,
    StorageModule,
    VisionModule,
    LlmModule,
    PersonsModule,
    SchedulesModule,
    ComplimentsModule,
    ChannelsApiModule,
    MeModule,
    SchedulerModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: SessionGuard },
    { provide: APP_FILTER, useClass: ApiExceptionFilter },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestIdMiddleware).forRoutes('*');
  }
}
