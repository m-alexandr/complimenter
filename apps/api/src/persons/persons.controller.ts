import {
  Body, Controller, Delete, Get, HttpCode, Param, Patch, Post,
  UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiError } from '../common/errors/api-error';
import { CurrentUser, type AuthUser } from '../common/decorators/current-user.decorator';
import { PersonsService } from './persons.service';
import { LIMITS } from '@org/shared';

@Controller('api/persons')
export class PersonsController {
  constructor(private readonly persons: PersonsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.persons.list(user.id);
  }

  @Post()
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: LIMITS.photoMaxBytes } }))
  create(
    @CurrentUser() user: AuthUser,
    @UploadedFile() photo: { buffer: Buffer; mimetype: string; size: number } | undefined,
    @Body() body: { name?: string; relationship?: string },
  ) {
    if (!photo) throw ApiError.validation('Фото обязательно', { field: 'photo' });
    if (!body.name) throw ApiError.validation('Имя обязательно', { field: 'name' });
    if (!body.relationship) throw ApiError.validation('Отношение обязательно', { field: 'relationship' });
    return this.persons.create(user.id, { name: body.name, relationship: body.relationship }, photo);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.persons.get(user.id, id);
  }

  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: { name?: string; relationship?: string }) {
    return this.persons.update(user.id, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.persons.remove(user.id, id);
  }

  @Post(':id/reanalyze')
  @HttpCode(200)
  reanalyze(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.persons.reanalyze(user.id, id);
  }
}
