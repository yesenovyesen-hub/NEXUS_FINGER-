import { describe, expect, it } from 'vitest';
import { formatUserDisplayName, formatUserInitials } from './userDisplay';

describe('userDisplay helpers', () => {
  it('replaces legacy admin placeholder name "Вы" with "Admin"', () => {
    expect(formatUserDisplayName('Вы')).toBe('Admin');
    expect(formatUserDisplayName('  вы  ', { email: 'admin@nexus.local', globalRole: 'admin' })).toBe('Admin');
    expect(formatUserDisplayName('Валерия')).toBe('Валерия');
    expect(formatUserDisplayName('Аблай')).toBe('Аблай');
  });

  it('replaces legacy admin initials "ВЫ" with "AD"', () => {
    expect(formatUserInitials('ВЫ', 'Вы')).toBe('AD');
    expect(formatUserInitials('АБ', 'Аблай')).toBe('АБ');
  });
});
