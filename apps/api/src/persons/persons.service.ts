import { Inject, Injectable } from '@nestjs/common';
import { type Db, type Person, type Prisma } from '@org/db';
import {
  LIMITS, RELATIONSHIPS, RelationshipSchema,
  type VisionAttributes,
} from '@org/shared';
import { DB } from '../db/db.module';
import { ApiError } from '../common/errors/api-error';
import { StorageService } from '../storage/storage.service';
import { VisionService } from '../vision/vision.service';
import { AppLogger } from '../common/logger/app-logger';

export interface PersonDto {
  id: string;
  name: string;
  relationship: string;
  photoUrl: string;
  visionStatus: string;
  visionAttributes: VisionAttributes | null;
  visionError: string | null;
  stats: { total: number; positive: number; negative: number };
  createdAt: string;
}

const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

@Injectable()
export class PersonsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly storage: StorageService,
    private readonly vision: VisionService,
    @Inject(AppLogger) private readonly log: AppLogger,
  ) {}

  async list(userId: string): Promise<PersonDto[]> {
    const rows = await this.db.person.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return Promise.all(rows.map((r) => this.toDto(r)));
  }

  async get(userId: string, id: string): Promise<PersonDto> {
    const row = await this.findOwned(userId, id);
    return this.toDto(row);
  }

  /** FR-2.1, FR-2.2, FR-2.3, FR-2.4, FR-2.5 */
  async create(
    userId: string,
    input: { name: string; relationship: string },
    file: { buffer: Buffer; mimetype: string; size: number },
  ): Promise<PersonDto> {
    const name = input.name?.trim();
    if (!name || name.length > 50) {
      throw ApiError.validation('Имя должно быть от 1 до 50 символов', { field: 'name' });
    }
    const relationship = RelationshipSchema.safeParse(input.relationship);
    if (!relationship.success) {
      throw ApiError.validation('Некорректное отношение', {
        field: 'relationship',
        allowed: RELATIONSHIPS,
      });
    }
    this.assertPhoto(file);

    const count = await this.db.person.count({ where: { userId } });
    if (count >= LIMITS.persons) {
      throw ApiError.validation(`Максимум ${LIMITS.persons} профилей`, { field: 'persons', limit: LIMITS.persons });
    }

    const ext = MIME_EXT[file.mimetype] ?? 'jpg';
    const stored = await this.storage.put(`persons/${userId}`, file.buffer, file.mimetype, ext);

    // FR-2.4: a vision failure must not block profile creation.
    const vision = await this.vision.analyze(file.buffer, file.mimetype);

    const row = await this.db.person.create({
      data: {
        userId,
        name,
        relationship: relationship.data,
        photoKey: stored.key,
        visionStatus: vision.ok ? 'done' : 'failed',
        visionAttributes: vision.ok ? (vision.attributes as unknown as Prisma.InputJsonValue) : undefined,
        visionError: vision.ok ? null : vision.error,
        visionModel: this.vision.model,
      },
    });

    this.log.pino.info(
      { userId, personId: row.id, visionStatus: row.visionStatus },
      'person created',
    );
    return this.toDto(row);
  }

  async update(
    userId: string,
    id: string,
    patch: { name?: string; relationship?: string },
  ): Promise<PersonDto> {
    await this.findOwned(userId, id);
    const data: Prisma.PersonUpdateInput = { updatedAt: new Date() };
    if (patch.name !== undefined) {
      const name = patch.name.trim();
      if (!name || name.length > 50) {
        throw ApiError.validation('Имя должно быть от 1 до 50 символов', { field: 'name' });
      }
      data.name = name;
    }
    if (patch.relationship !== undefined) {
      const rel = RelationshipSchema.safeParse(patch.relationship);
      if (!rel.success) {
        throw ApiError.validation('Некорректное отношение', { field: 'relationship' });
      }
      data.relationship = rel.data;
    }
    const row = await this.db.person.update({ where: { id }, data });
    return this.toDto(row);
  }

  /** FR-2.6: schedules and compliments cascade, and the photo is removed. */
  async remove(userId: string, id: string): Promise<void> {
    const row = await this.findOwned(userId, id);
    await this.db.person.delete({ where: { id } });
    await this.storage.remove(row.photoKey);
    this.log.pino.info({ userId, personId: id }, 'person deleted');
  }

  /** FR-2.3: an explicit re-run of vision, never automatic. */
  async reanalyze(userId: string, id: string): Promise<{ status: 'done' | 'failed' }> {
    const row = await this.findOwned(userId, id);
    const buffer = await this.storage.get(row.photoKey);
    const vision = await this.vision.analyze(buffer, this.mimeOf(row.photoKey));

    await this.db.person.update({
      where: { id },
      data: {
        visionStatus: vision.ok ? 'done' : 'failed',
        visionAttributes: vision.ok ? (vision.attributes as unknown as Prisma.InputJsonValue) : undefined,
        visionError: vision.ok ? null : vision.error,
        visionModel: this.vision.model,
        updatedAt: new Date(),
      },
    });
    return { status: vision.ok ? 'done' : 'failed' };
  }

  private assertPhoto(file: { buffer: Buffer; mimetype: string; size: number }) {
    if (!file?.buffer?.length) {
      throw ApiError.validation('Фото обязательно', { field: 'photo' });
    }
    if (!ALLOWED_MIME.has(file.mimetype)) {
      throw ApiError.validation('Поддерживаются jpeg, png, webp', {
        field: 'photo', received: file.mimetype,
      });
    }
    if (file.size > LIMITS.photoMaxBytes) {
      throw new ApiError('payload_too_large', 'Фото больше 10 МБ');
    }
  }

  private async findOwned(userId: string, id: string): Promise<Person> {
    const row = await this.db.person.findFirst({ where: { id, userId } });
    if (!row) throw ApiError.notFound('Профиль не найден');
    return row;
  }

  private mimeOf(key: string): string {
    if (key.endsWith('.png')) return 'image/png';
    if (key.endsWith('.webp')) return 'image/webp';
    return 'image/jpeg';
  }

  private async toDto(row: Person): Promise<PersonDto> {
    // FR-6.5: aggregate feedback counters in the database, not in memory.
    const groups = await this.db.compliment.groupBy({
      by: ['feedback'],
      where: { personId: row.id },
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

    return {
      id: row.id,
      name: row.name,
      relationship: row.relationship,
      photoUrl: await this.storage.presignedGet(row.photoKey),
      visionStatus: row.visionStatus,
      visionAttributes: (row.visionAttributes as VisionAttributes | null) ?? null,
      visionError: row.visionError,
      stats: { total, positive, negative },
      createdAt: row.createdAt.toISOString(),
    };
  }
}
