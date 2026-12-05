import { Module } from '@nestjs/common';
import { MeController } from './me.controller';
import { SchedulesModule } from '../schedules/schedules.module';

@Module({ imports: [SchedulesModule], controllers: [MeController] })
export class MeModule {}
