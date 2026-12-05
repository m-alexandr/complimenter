import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import InboxPage from '../src/app/page';
import { useComplimentsStore } from '../src/stores/compliments';

const compliment = {
  id: 'c1',
  personId: 'p1',
  personName: 'Анна',
  scheduleId: null,
  text: 'Анна, с тобой этот обычный вечер становится по-настоящему тёплым и спокойным.',
  status: 'delivered',
  source: 'schedule',
  promptVersion: 'v1.0',
  model: 'mock',
  regeneratedFromId: null,
  readAt: null,
  generatedAt: '2026-06-01T09:00:00.000Z',
  deliveredAt: '2026-06-01T09:00:05.000Z',
  feedback: null,
  feedbackReason: null,
  feedbackNote: null,
};

describe('InboxPage', () => {
  beforeEach(() => {
    useComplimentsStore.setState({
      items: [],
      cursor: null,
      loading: false,
      // Avoid real network in a unit test.
      fetch: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    });
  });

  it('shows the empty state with a call to action', () => {
    render(<InboxPage />);
    expect(screen.getByText('Инбокс')).toBeTruthy();
    expect(screen.getByText(/Пока пусто/)).toBeTruthy();
    expect(screen.getByText('Добавить профиль')).toBeTruthy();
  });

  it('renders compliments and the unread badge', () => {
    useComplimentsStore.setState({ items: [compliment] });
    render(<InboxPage />);
    expect(screen.getByText(/тёплым и спокойным/)).toBeTruthy();
    expect(screen.getByText('Анна')).toBeTruthy();
    expect(screen.getByText('1 новых')).toBeTruthy();
  });
});
