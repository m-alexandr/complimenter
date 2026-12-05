'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { usePersonsStore } from '@/stores/persons';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { RELATIONSHIP_LABELS } from '@/lib/labels';
import { ApiClientError } from '@/lib/api';

const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED = ['image/jpeg', 'image/png', 'image/webp'];
const HEIC = /image\/hei[cf]/;

export default function NewPersonPage() {
  const router = useRouter();
  const { create } = usePersonsStore();
  const [name, setName] = useState('');
  const [relationship, setRelationship] = useState('wife');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** FR-2.2: HEIC from iOS is converted to jpeg on the client before upload. */
  async function onFile(input: File) {
    setError(null);
    let chosen = input;
    if (HEIC.test(chosen.type) || chosen.name.toLowerCase().endsWith('.heic')) {
      try {
        const heic2any = (await import('heic2any')).default;
        const blob = (await heic2any({ blob: chosen, toType: 'image/jpeg', quality: 0.9 })) as Blob;
        chosen = new File([blob], 'photo.jpg', { type: 'image/jpeg' });
      } catch {
        setError('Не удалось сконвертировать HEIC. Выберите jpeg или png.');
        return;
      }
    }
    if (!ALLOWED.includes(chosen.type)) {
      setError('Поддерживаются jpeg, png, webp.');
      return;
    }
    if (chosen.size > MAX_BYTES) {
      setError('Фото больше 10 МБ.');
      return;
    }
    setFile(chosen);
    setPreview(URL.createObjectURL(chosen));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !file) {
      setError('Заполните имя и выберите фото.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const person = await create({ name: name.trim(), relationship, photo: file });
      router.push(`/persons/${person.id}`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Не удалось создать профиль');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-lg space-y-5">
      <h1 className="text-2xl font-semibold">Новый профиль</h1>
      <Card>
        <form className="space-y-4" onSubmit={submit}>
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="photo">Фото</label>
            <input
              id="photo"
              type="file"
              accept="image/jpeg,image/png,image/webp,image/heic"
              className="block w-full text-sm"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void onFile(f);
              }}
            />
            {preview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview} alt="Предпросмотр" className="mt-3 h-32 w-32 rounded-lg object-cover" />
            ) : null}
            <p className="mt-1 text-xs text-[var(--color-muted)]">
              jpeg/png/webp, до 10 МБ, минимум 256×256. HEIC конвертируется автоматически.
            </p>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="name">Имя</label>
            <Input
              id="name"
              value={name}
              maxLength={50}
              placeholder="Анна"
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="relationship">Кто это</label>
            <Select
              id="relationship"
              value={relationship}
              onChange={(e) => setRelationship(e.target.value)}
            >
              {Object.entries(RELATIONSHIP_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </Select>
          </div>

          {error ? <p className="text-sm text-[var(--color-danger)]">{error}</p> : null}

          <Button type="submit" disabled={busy} className="w-full">
            {busy ? 'Загружаем и анализируем фото…' : 'Создать профиль'}
          </Button>
        </form>
      </Card>
    </div>
  );
}
