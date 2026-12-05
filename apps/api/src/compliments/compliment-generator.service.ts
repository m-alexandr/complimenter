import { Inject, Injectable } from '@nestjs/common';
import { type Db } from '@org/db';
import { LIMITS, RELATIONSHIP_RU, type VisionAttributes } from '@org/shared';
import { DB } from '../db/db.module';
import { AppLogger } from '../common/logger/app-logger';
import { LlmService, type NegativeExample } from '../llm/llm.service';

export interface GenerationResult {
  text: string;
  valid: boolean;
  model: string;
  promptVersion: string;
}

@Injectable()
export class ComplimentGenerator {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly llm: LlmService,
    @Inject(AppLogger) private readonly log: AppLogger,
  ) {}

  /**
   * FR-4.1 / FR-4.2: exactly one LLM call per compliment, fed by the person's
   * attributes, the last 5 compliments and up to 10 negative examples.
   */
  async generate(personId: string, extraNegative?: NegativeExample): Promise<GenerationResult> {
    const person = await this.db.person.findUnique({ where: { id: personId } });
    if (!person) throw new Error(`person ${personId} not found`);

    const [last, negativeRows] = await Promise.all([
      this.db.compliment.findMany({
        where: { personId },
        orderBy: { generatedAt: 'desc' },
        take: LIMITS.lastComplimentsInPrompt,
        select: { text: true },
      }),
      this.db.compliment.findMany({
        where: { personId, feedback: 'negative', feedbackAt: { not: null } },
        orderBy: { feedbackAt: 'desc' },
        take: LIMITS.negativeExamplesInPrompt,
        select: { text: true, feedbackReason: true, feedbackNote: true },
      }),
    ]);

    const negativeExamples: NegativeExample[] = [
      ...(extraNegative ? [extraNegative] : []),
      ...negativeRows.map((r) => ({
        text: r.text,
        reason: r.feedbackReason,
        note: r.feedbackNote,
      })),
    ];

    const attributes = (person.visionAttributes as VisionAttributes | null) ?? null;
    if (person.visionStatus !== 'done') {
      this.log.pino.info({ personId, visionStatus: person.visionStatus }, 'generating without vision attributes');
    }

    const result = await this.llm.generateCompliment({
      personName: person.name,
      relationshipRu: RELATIONSHIP_RU[person.relationship] ?? person.relationship,
      attributes: person.visionStatus === 'done' ? attributes : null,
      lastCompliments: last.map((l) => l.text),
      negativeExamples,
    });

    return {
      text: result.text,
      valid: result.valid,
      model: result.model,
      promptVersion: this.llm.promptVersion,
    };
  }

  /** FR-6.5: profile-level feedback statistics. */
  async stats(personId: string): Promise<{ total: number; positive: number; negative: number }> {
    const groups = await this.db.compliment.groupBy({
      by: ['feedback'],
      where: { personId },
      _count: { _all: true },
    });
    let total = 0;
    let positive = 0;
    let negative = 0;
    for (const g of groups) {
      total += g._count._all;
      if (g.feedback === 'positive') positive += g._count._all;
      if (g.feedback === 'negative') negative += g._count._all;
    }
    return { total, positive, negative };
  }
}
