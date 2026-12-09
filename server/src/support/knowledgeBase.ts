export interface KnowledgeArticle {
  id: string;
  category: 'dialogs' | 'transfers' | 'broadcasts' | 'media' | 'stickers' | 'orgs' | 'settings' | 'auth' | 'general';
  title: string;
  keywords: string[];
  answer: string;
}

export const NEXUS_SUPPORT_KB: KnowledgeArticle[] = [
  {
    id: 'dialogs-overview',
    category: 'dialogs',
    title: 'Поиск, фильтры и закрытие диалогов',
    keywords: ['диалог', 'чат', 'фильтр', 'поиск', 'завершить', 'закрыть', 'открыть снова', 'вкладки', 'мои', 'ответить', 'группы'],
    answer:
      'В верхней части списка диалогов доступны выбор организации, поиск по сообщениям и фильтры «Все», «Ответить», «Мои» и «Группы». Чтобы завершить обращение, нажмите «Завершить диалог» в шапке — поле ввода скроется, а при необходимости его можно вернуть кнопкой «Открыть снова» или новым входящим сообщением.',
  },
  {
    id: 'transfers',
    category: 'transfers',
    title: 'Передача диалога коллеге',
    keywords: ['передать', 'передача', 'коллеге', 'сотруднику', '15 секунд', 'принять', 'отклонить', 'ответственный'],
    answer:
      'Чтобы передать диалог коллеге, откройте меню «⋯» в шапке чата и выберите сотрудника в списке «Передать коллеге». У получателя есть 15 секунд на подтверждение — до его согласия ответственный не меняется, а все действия фиксируются в журнале аудита.',
  },
  {
    id: 'pins',
    category: 'dialogs',
    title: 'Закреплённые сообщения',
    keywords: ['закрепить', 'закреп', 'баннер', 'pin', 'открепить'],
    answer:
      'Наведите курсор на сообщение (текст, фото, файл или видео) и нажмите «Закрепить». В верхней части чата появится баннер — клик по нему прокрутит ленту точно к закреплённому сообщению и подсветит его.',
  },
  {
    id: 'sla-reminders',
    category: 'dialogs',
    title: 'Напоминания и контроль SLA',
    keywords: ['напоминание', 'таймер', 'sla', 'просрочен', '10 мин', '20 мин', '1 час', 'очередь'],
    answer:
      'В диалоге можно установить таймер обратного ответа (+10 мин, +20 мин, +1 час). Диалоги с активным ожиданием подсвечиваются янтарным индикатором, а просроченные — красным.',
  },
  {
    id: 'media-limits',
    category: 'media',
    title: 'Отправка фото, документов, голоса и видео',
    keywords: ['медиа', 'фото', 'видео', 'файл', 'документ', 'кружок', 'голос', 'голосовое', '20 сек', '25 мб', 'лимит', 'размер', 'скрепка'],
    answer:
      'Нажмите иконку скрепки в поле ввода, чтобы прикрепить фото, документ или видео. Максимальная длительность видео — 20 секунд, максимальный размер файла — 25 МБ. Также доступны запись голосовых сообщений и видеокружков.',
  },
  {
    id: 'stickers-emoji',
    category: 'stickers',
    title: 'Эмодзи и создание стикеров',
    keywords: ['стикер', 'эмодзи', 'смайл', 'wastickers', 'webp', 'импорт', 'фон', 'создать стикер'],
    answer:
      'Нажмите на иконку смайла в строке ввода. На вкладке «Эмодзи» работает поиск на русском и выбор оттенка кожи. На вкладке «Стикеры» можно нажать «Создать стикер» (из фото 512×512 с удалением фона или видео до 3 сек) либо «Импорт WA» для загрузки .webp и .wastickers.',
  },
  {
    id: 'broadcasts',
    category: 'broadcasts',
    title: 'Массовые рассылки',
    keywords: ['рассылка', 'рассылки', 'массовая', 'аудитория', 'whatsapp'],
    answer:
      'Раздел «Рассылки» позволяет отправлять массовые уведомления с фильтрацией аудитории, предпросмотром и вложениями. Перед отправкой система проверяет правила WhatsApp Business и запрашивает явное подтверждение.',
  },
  {
    id: 'organizations-roles',
    category: 'orgs',
    title: 'Организации и роли доступа',
    keywords: ['организация', 'организации', 'роль', 'права', 'админ', 'менеджер', 'сотрудник', 'архив', 'добавить организацию'],
    answer:
      'Переключать организации можно в выпадающем списке вверху сайдбара. Администраторы и менеджеры могут создавать новые организации («+ Добавить организацию»), редактировать их или отправлять в архив без удаления истории переписки.',
  },
  {
    id: 'theme-settings',
    category: 'settings',
    title: 'Смена темы и настройки интерфейса',
    keywords: ['тема', 'тему', 'темы', 'темн', 'светл', 'системн', 'настройк', 'интерфейс', 'оформлен', 'уведомлен', 'push'],
    answer:
      'Чтобы переключить тему, нажмите «⋯» в правом верхнем углу сайдбара → «Тема» и выберите «Светлая», «Тёмная» или «Системная». Настройка сохраняется для вашей учётной записи. Там же в настройках можно управлять push-уведомлениями и реакциями.',
  },
  {
    id: 'auth-profile',
    category: 'auth',
    title: 'Вход, Google-аккаунт и профиль',
    keywords: ['вход', 'войти', 'логин', 'пароль', 'google', 'аватар', 'профиль', 'username', 'ник', 'регистрация'],
    answer:
      'В NEXUS можно войти по email и паролю или через Google Sign-In. Имя, @username и аватар редактируются в меню профиля. По @username коллеги могут быстро найти вас и начать личный чат.',
  },
];

const ESCALATION_TRIGGERS = [
  'оператор',
  'человек',
  'менеджер',
  'живой',
  'поддержка',
  'связаться с',
  'позови',
  'переключи',
  'ошибка 500',
  'ошибка 403',
  'ошибка 401',
  'не работает',
  'сломал',
  'баг',
  'упал',
  'краш',
  'оплат',
  'счёт',
  'счет',
  'тариф',
  'деньги',
  'возврат',
  'взлом',
  'удалил',
  'потерял доступ',
  'заблокир',
];

export function formatKnowledgeBaseForPrompt(): string {
  return NEXUS_SUPPORT_KB.map(
    (item) => `- [${item.id}] (${item.title}): ${item.answer}`
  ).join('\n');
}

function normalizeRussianText(input: string): string {
  return input
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .trim();
}

export function hasExplicitEscalationIntent(text: string): boolean {
  const normalized = normalizeRussianText(text);
  return ESCALATION_TRIGGERS.some((trigger) => normalized.includes(normalizeRussianText(trigger)));
}

export interface FaqMatchResult {
  matched: boolean;
  article?: KnowledgeArticle;
  confidence: number;
}

export function matchFaqLocally(question: string): FaqMatchResult {
  const normalized = normalizeRussianText(question);
  if (!normalized || normalized.length < 3) {
    return { matched: false, confidence: 0 };
  }

  // If the user explicitly asks for a human or reports a critical/billing/bug issue, escalate
  if (hasExplicitEscalationIntent(normalized)) {
    return { matched: false, confidence: 0.2 };
  }

  const tokens = normalized.split(/\s+/).filter((t) => t.length >= 2);
  let bestArticle: KnowledgeArticle | undefined;
  let bestScore = 0;

  for (const article of NEXUS_SUPPORT_KB) {
    let score = 0;
    for (const rawKw of article.keywords) {
      const kw = normalizeRussianText(rawKw);
      if (normalized.includes(kw)) {
        score += kw.includes(' ') ? 3 : 2;
      } else if (
        kw.length >= 4 &&
        tokens.some((tok) => tok.length >= 4 && (kw.startsWith(tok.slice(0, 4)) || tok.startsWith(kw.slice(0, 4))))
      ) {
        score += 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestArticle = article;
    }
  }

  if (bestArticle && bestScore >= 2) {
    const confidence = Math.min(0.92, 0.65 + bestScore * 0.06);
    return { matched: true, article: bestArticle, confidence };
  }

  return { matched: false, confidence: 0.25 };
}
