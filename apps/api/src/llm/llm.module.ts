import { Module } from '@nestjs/common';
import { GeminiLlmProvider, LlmService, MockLlmProvider, OpenAiLlmProvider } from './llm.service';

@Module({
  providers: [GeminiLlmProvider, OpenAiLlmProvider, MockLlmProvider, LlmService],
  exports: [LlmService],
})
export class LlmModule {}
