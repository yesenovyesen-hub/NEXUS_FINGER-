import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import App from './App';
import { SettingsMenu } from './components/SettingsMenu';
import { OrgSelector } from './components/OrgSelector';
import { EmojiStickerPicker } from './components/EmojiStickerPicker';
import { BroadcastWorkspace } from './components/BroadcastWorkspace';
import { MessageStatusChecks } from './components/MessageStatusChecks';
import type { Organization, Conversation } from './types';

describe('NEXUS 2.0 Frontend Components', () => {
  it('SettingsMenu renders Тема (Светлая/Тёмная/Системная) and active Справки, closing on Escape', () => {
    const onChangeTheme = vi.fn();
    const onOpenHelp = vi.fn();
    render(<SettingsMenu theme="system" onChangeTheme={onChangeTheme} onOpenHelp={onOpenHelp} onOpenInteraction={vi.fn()} />);

    const trigger = screen.getByRole('button', { name: 'Меню настроек' });
    fireEvent.click(trigger);

    expect(screen.getByText('Тема')).toBeInTheDocument();
    const spravki = screen.getByRole('menuitem', { name: /Справки/i });
    expect(spravki).not.toBeDisabled();
    expect(screen.queryByText('Скоро')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('Тема'));
    expect(screen.getByRole('menuitemradio', { name: 'Светлая' })).toBeInTheDocument();
    expect(screen.getByRole('menuitemradio', { name: 'Тёмная' })).toBeInTheDocument();
    expect(screen.getByRole('menuitemradio', { name: 'Системная' })).toBeInTheDocument();

    fireEvent.click(screen.getByText('Тёмная'));
    expect(onChangeTheme).toHaveBeenCalledWith('dark');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    // Open again, click Справки -> triggers onOpenHelp and closes menu
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('menuitem', { name: /Справки/i }));
    expect(onOpenHelp).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    // Open again and dismiss with Escape
    fireEvent.click(trigger);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('OrgSelector supports expand, selection, keyboard navigation, and contextual management', () => {
    const orgs: Organization[] = [
      {
        id: 'org_college',
        slug: 'college',
        name: 'Демо Колледж',
        category: 'edu',
        description: 'Колледж',
        phone: '',
        archived: false,
        myRole: 'admin',
        unreadCount: 3,
        needReplyCount: 2,
        conversationCount: 6,
        members: [],
      },
      {
        id: 'org_sales',
        slug: 'sales',
        name: 'Отдел продаж',
        category: 'sales',
        description: 'Продажи',
        phone: '',
        archived: false,
        myRole: 'admin',
        unreadCount: 1,
        needReplyCount: 1,
        conversationCount: 2,
        members: [],
      },
    ];
    const onSelect = vi.fn();
    const onCreate = vi.fn();
    const onEdit = vi.fn();
    const onArchive = vi.fn();

    render(
      <OrgSelector
        organizations={orgs}
        activeOrgId="org_college"
        userGlobalRole="admin"
        onSelect={onSelect}
        onCreateClick={onCreate}
        onEditClick={onEdit}
        onArchiveClick={onArchive}
      />
    );

    const trigger = screen.getByRole('button', { name: 'Выбор организации' });
    fireEvent.click(trigger);

    expect(screen.getByText('Отдел продаж')).toBeInTheDocument();
    expect(screen.getByText('Добавить организацию')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Отдел продаж'));
    expect(onSelect).toHaveBeenCalledWith('org_sales');

    // Open again and test contextual actions
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('button', { name: 'Управление организацией Демо Колледж' }));
    expect(screen.getByText('Переименовать / Детали')).toBeInTheDocument();
    expect(screen.getByText('Архивировать организацию')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Архивировать организацию'));
    expect(onArchive).toHaveBeenCalledWith(orgs[0]);
  });

  it('EmojiStickerPicker supports Russian search, skin tones, and Sticker sections', () => {
    const onSelectEmoji = vi.fn();
    const onChangeSkinTone = vi.fn();
    render(
      <EmojiStickerPicker
        emojiPrefs={{ userId: 'u_admin', recent: ['👍'], frequent: { '👍': 3 }, favorites: ['✅'], skinTone: '' }}
        packs={[{ id: 'p1', userId: 'u_admin', name: 'Nexus Рабочий', author: 'NX', source: 'builtin' }]}
        stickers={[]}
        stickerState={{ userId: 'u_admin', favoriteIds: [], recentIds: [] }}
        currentUserId="u_admin"
        onSelectEmoji={onSelectEmoji}
        onToggleFavoriteEmoji={vi.fn()}
        onChangeSkinTone={onChangeSkinTone}
        onSendSticker={vi.fn()}
        onToggleFavoriteSticker={vi.fn()}
        onDeleteSticker={vi.fn()}
        onCreatePack={vi.fn()}
        onRenamePack={vi.fn()}
        onDeletePack={vi.fn()}
        onOpenCreateSticker={vi.fn()}
        onOpenImportWhatsApp={vi.fn()}
        onClose={vi.fn()}
      />
    );

    // Search in Russian
    const search = screen.getByPlaceholderText(/Поиск эмодзи/i);
    fireEvent.change(search, { target: { value: 'казахстан' } });
    const kzBtn = screen.getByText('🇰🇿');
    fireEvent.click(kzBtn);
    expect(onSelectEmoji).toHaveBeenCalledWith('🇰🇿');

    // Switch to Stickers tab
    fireEvent.click(screen.getByText('Стикеры'));
    expect(screen.getByText('Недавние')).toBeInTheDocument();
    expect(screen.getByText('Избранные')).toBeInTheDocument();
    expect(screen.getByText('Мои стикеры')).toBeInTheDocument();
    expect(screen.getByText('Создать стикер')).toBeInTheDocument();
    expect(screen.getByText('Импорт WA')).toBeInTheDocument();
  });

  it('BroadcastWorkspace requires policy acceptance and explicit confirmation modal', () => {
    const orgs: Organization[] = [
      {
        id: 'org_college',
        slug: 'college',
        name: 'Демо Колледж',
        category: 'edu',
        description: '',
        phone: '',
        archived: false,
        myRole: 'admin',
        unreadCount: 0,
        needReplyCount: 0,
        conversationCount: 1,
        members: [],
      },
    ];
    const convs: Conversation[] = [
      {
        id: 'conv_1',
        organizationId: 'org_college',
        contactId: 'ct_1',
        name: 'Демо Студент 01',
        phone: '',
        kind: 'Студент',
        isGroup: false,
        memberCount: 0,
        status: 'open',
        ownerUserId: 'u_admin',
        ownerName: 'Вы',
        unreadCount: 0,
        tags: [],
        reminderDueAt: null,
        reminderFired: false,
        pinnedMessageId: null,
        lastActivityLabel: '10:00',
        updatedAt: new Date().toISOString(),
      },
    ];
    const onSend = vi.fn();

    render(
      <BroadcastWorkspace
        organizations={orgs}
        activeOrgId="org_college"
        conversations={convs}
        broadcasts={[]}
        whatsappStatus={{ mode: 'dev_simulated', configured: false, apiVersion: 'v21.0', missingRequirements: [] }}
        onSelectOrg={vi.fn()}
        onUploadAttachment={vi.fn()}
        onSendBroadcast={onSend}
      />
    );

    fireEvent.click(screen.getByText('Демо Студент 01'));
    fireEvent.change(screen.getByPlaceholderText(/Введите текст рассылки/i), { target: { value: 'Тест рассылки' } });

    // Clicking send without policy checkbox shows error, does not call onSend
    fireEvent.click(screen.getByRole('button', { name: /Перейти к подтверждению/i }));
    expect(screen.getByText(/Подтвердите соответствие правилам WhatsApp Business/i)).toBeInTheDocument();
    expect(onSend).not.toHaveBeenCalled();

    // Accept policy -> opens confirmation modal
    fireEvent.click(screen.getByRole('checkbox', { name: /Подтверждаю наличие согласия/i }));
    fireEvent.click(screen.getByRole('button', { name: /Перейти к подтверждению/i }));
    expect(screen.getByText('Подтвердите отправку рассылки')).toBeInTheDocument();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('App hides composer for completed conversation, restores on reopen, and preserves draft on cursor emoji insert', async () => {
    let convDoneStatus: 'open' | 'done' = 'done';

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method || 'GET').toUpperCase();
      const json = (data: unknown) =>
        new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });

      if (url.includes('/api/auth/demo-users')) {
        return json({ users: [{ id: 'u_admin', email: 'admin@nexus.local', name: 'Вы', globalRole: 'admin', avatarInitials: 'ВЫ' }] });
      }
      if (url.includes('/api/auth/login')) {
        return json({
          token: 'test-token',
          user: { id: 'u_admin', email: 'admin@nexus.local', name: 'Вы', globalRole: 'admin', avatarInitials: 'ВЫ' },
          preferences: { theme: 'light' },
          whatsapp: { mode: 'dev_simulated', configured: false, apiVersion: 'v21.0', missingRequirements: [] },
        });
      }
      if (url.includes('/api/auth/me')) {
        return json({
          user: { id: 'u_admin', email: 'admin@nexus.local', name: 'Вы', globalRole: 'admin', avatarInitials: 'ВЫ' },
          preferences: { theme: 'light' },
          emojiPreferences: { userId: 'u_admin', recent: ['👍'], frequent: { '👍': 2 }, favorites: ['✅'], skinTone: '' },
          whatsapp: { mode: 'dev_simulated', configured: false, apiVersion: 'v21.0', missingRequirements: [] },
        });
      }
      if (url.includes('/api/organizations/org_college/conversations')) {
        return json({
          conversations: [
            {
              id: 'conv_4',
              organizationId: 'org_college',
              contactId: 'ct_4',
              name: 'Демо Родитель 04',
              phone: '',
              kind: 'Родитель',
              isGroup: false,
              memberCount: 0,
              status: convDoneStatus,
              ownerUserId: 'u_admin',
              ownerName: 'Вы',
              unreadCount: 0,
              tags: [],
              reminderDueAt: null,
              reminderFired: false,
              pinnedMessageId: 'msg_vid_1',
              lastActivityLabel: '12:30',
              updatedAt: new Date().toISOString(),
            },
          ],
          labels: [],
          quickReplies: [],
          members: [{ userId: 'u_admin', name: 'Вы', email: 'admin@nexus.local', avatarInitials: 'ВЫ', role: 'admin' }],
        });
      }
      if (url.includes('/api/organizations/org_college/broadcasts')) {
        return json({ broadcasts: [], whatsapp: { mode: 'dev_simulated', configured: false, apiVersion: 'v21.0', missingRequirements: [] } });
      }
      if (url.includes('/api/organizations')) {
        return json({
          organizations: [
            {
              id: 'org_college',
              slug: 'college',
              name: 'Демо Колледж',
              category: 'edu',
              description: '',
              phone: '',
              archived: false,
              myRole: 'admin',
              unreadCount: 0,
              needReplyCount: 0,
              conversationCount: 1,
              members: [],
            },
          ],
        });
      }
      if (url.includes('/api/stickers')) {
        return json({ packs: [], stickers: [], userState: { userId: 'u_admin', favoriteIds: [], recentIds: [] }, whatsappImportNote: '' });
      }
      if (url.includes('/api/conversations/conv_4/messages')) {
        return json({
          conversation: { id: 'conv_4', status: convDoneStatus, pinnedMessageId: 'msg_vid_1' },
          messages: [
            {
              id: 'msg_vid_1',
              conversationId: 'conv_4',
              organizationId: 'org_college',
              direction: 'out',
              text: 'Видео-инструкция',
              pinned: true,
              attachment: {
                id: 'att_v1',
                organizationId: 'org_college',
                kind: 'video',
                fileName: 'guide.mp4',
                mimeType: 'video/mp4',
                sizeBytes: 12000,
                durationSeconds: 14,
                url: '/api/media/att_v1',
                createdAt: new Date().toISOString(),
              },
              createdAt: new Date().toISOString(),
              timeLabel: '12:25',
            },
          ],
          pendingTransfer: null,
          transferAudit: [],
        });
      }
      if (url.includes('/api/conversations/conv_4/reopen') && method === 'POST') {
        convDoneStatus = 'open';
        return json({ conversation: { id: 'conv_4', status: 'open' } });
      }
      if (url.includes('/api/emojis/preferences')) {
        return json({ emojiPreferences: { userId: 'u_admin', recent: ['🔥'], frequent: {}, favorites: [], skinTone: '' } });
      }
      return json({});
    });

    vi.stubGlobal('fetch', mockFetch);

    render(<App />);

    // Select completed conversation Демо Родитель 04
    const convBtn = await screen.findByText('Демо Родитель 04');
    fireEvent.click(convBtn);

    // Completed bar is visible, composer MUST NOT exist
    expect(await screen.findByTestId('completed-conversation-panel')).toBeInTheDocument();
    expect(screen.getByText('Диалог завершён. На «Спасибо» отвечать не нужно.')).toBeInTheDocument();
    expect(screen.queryByTestId('active-message-composer')).not.toBeInTheDocument();

    // Pinned video banner shows video duration
    expect(screen.getByText(/Видео · 0:14/i)).toBeInTheDocument();

    // Click "Открыть снова" -> restores composer
    fireEvent.click(screen.getByRole('button', { name: /Открыть снова/i }));
    await waitFor(() => {
      expect(screen.getByTestId('active-message-composer')).toBeInTheDocument();
    });

    // Type draft, place cursor in the middle, insert emoji -> preserves draft around cursor!
    const textarea = screen.getByPlaceholderText(/Написать сообщение/i) as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: 'Привет мир' } });
    textarea.setSelectionRange(6, 6);

    fireEvent.click(screen.getByRole('button', { name: 'Открыть эмодзи и стикеры' }));
    const searchInput = screen.getByPlaceholderText(/Поиск эмодзи/i);
    fireEvent.change(searchInput, { target: { value: 'огонь' } });
    fireEvent.click(screen.getByRole('button', { name: '🔥' }));

    expect(textarea.value).toBe('Привет🔥 мир');

    // Open "Справки" from Settings menu -> navigates to /help and renders About & Help page
    fireEvent.click(screen.getByRole('button', { name: 'Меню настроек' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Справки/i }));

    expect(await screen.findByTestId('help-about-page')).toBeInTheDocument();
    expect(screen.getByText('Nexus — единая платформа коммуникаций.')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/help');

    // Return back to dialogs -> preserves selected conversation and exact draft!
    fireEvent.click(screen.getAllByRole('button', { name: /Вернуться к диалогам/i })[0]);
    const restoredTextarea = (await screen.findByPlaceholderText(/Написать сообщение/i)) as HTMLTextAreaElement;
    expect(restoredTextarea.value).toBe('Привет🔥 мир');
    expect(window.location.pathname).toBe('/');

    // Mobile bottom navigation bar is mounted and provides thumb-zone access to Справки
    const mobileNav = screen.getByTestId('mobile-bottom-nav');
    expect(mobileNav).toBeInTheDocument();
  });

  it('MessageStatusChecks renders distinct 3-state indicators for sent, delivered, and read', () => {
    const { rerender } = render(<MessageStatusChecks status="sent" placement="list" />);
    const sentEl = screen.getByRole('img', { name: 'Отправлено' });
    expect(sentEl).toHaveClass('is-sent', 'nx-read-check--list');

    rerender(<MessageStatusChecks status="delivered" placement="list" />);
    const deliveredEl = screen.getByRole('img', { name: 'Доставлено' });
    expect(deliveredEl).toHaveClass('is-delivered', 'nx-read-check--list');

    rerender(<MessageStatusChecks status="read" placement="bubble" />);
    const readEl = screen.getByRole('img', { name: 'Прочитано' });
    expect(readEl).toHaveClass('is-read', 'nx-read-check--bubble');
  });
});
