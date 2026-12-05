import { Module } from '@nestjs/common';
import {
  GeminiVisionProvider, MockVisionProvider, OpenAIVisionProvider, VisionService,
} from './vision.service';

@Module({
  providers: [GeminiVisionProvider, OpenAIVisionProvider, MockVisionProvider, VisionService],
  exports: [VisionService],
})
export class VisionModule {}
