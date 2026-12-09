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
      'Сверху над списком чатов есть выбор организации, поиск по сообщениям и вкладки «Все», «Ответить», «Мои» и «Группы»\nЕсли общение закончено, нажми «Завершить диалог» в шапке, чтобы скрыть поле ввода\nВернуть чат можно в любой момент кнопкой «Открыть снова» или новым входящим сообщением',
  },
  {
    id: 'transfers',
    category: 'transfers',
    title: 'Передача диалога коллеге',
    keywords: ['передать', 'передача', 'коллеге', 'сотруднику', '15 секунд', 'принять', 'отклонить', 'ответственный'],
    answer:
      'Открой меню «⋯» в шапке чата и выбери коллегу в пункте «Передать коллеге»\nУ него будет 15 секунд, чтобы принять передачу, а до подтверждения ответственный не поменяется',
  },
  {
    id: 'pins',
    category: 'dialogs',
    title: 'Закреплённые сообщения',
    keywords: ['закрепить', 'закреп', 'баннер', 'pin', 'открепить'],
    answer:
      'Наведи на нужное сообщение (текст, фото, файл или видео) и нажми «Закрепить»\nСверху появится баннер, по клику на него лента сразу прокрутится к этому сообщению и подсветит его',
  },
  {
    id: 'sla-reminders',
    category: 'dialogs',
    title: 'Напоминания и контроль SLA',
    keywords: ['напоминание', 'таймер', 'sla', 'просрочен', '10 мин', '20 мин', '1 час', 'очередь'],
    answer:
      'В чате можно поставить таймер обратного ответа на +10 мин, +20 мин или +1 час\nДиалоги в ожидании подсвечиваются янтарным, а просроченные красным',
  },
  {
    id: 'media-limits',
    category: 'media',
    title: 'Отправка фото, документов, голоса и видео',
    keywords: ['медиа', 'фото', 'видео', 'файл', 'документ', 'кружок', 'голос', 'голосовое', '20 сек', '25 мб', 'лимит', 'размер', 'скрепка'],
    answer:
      'Нажми на скрепку в поле ввода, чтобы прикрепить фото, документ или видео\nВидео можно отправлять до 20 секунд, а файлы до 25 МБ\nГолосовые и видеокружки тоже поддерживаются',
  },
  {
    id: 'stickers-emoji',
    category: 'stickers',
    title: 'Эмодзи и создание стикеров',
    keywords: ['стикер', 'эмодзи', 'смайл', 'wastickers', 'webp', 'импорт', 'фон', 'создать стикер'],
    answer:
      'Нажми на смайл в строке ввода\nВ «Эмодзи» есть поиск на русском и выбор оттенка кожи, а в «Стикерах» можно нажать «Создать стикер» (из фото 512×512 с удалением фона или видео до 3 сек) либо «Импорт WA» для .webp и .wastickers',
  },
  {
    id: 'broadcasts',
    category: 'broadcasts',
    title: 'Массовые рассылки',
    keywords: ['рассылка', 'рассылки', 'массовая', 'аудитория', 'whatsapp'],
    answer:
      'В разделе «Рассылки» можно собрать нужную аудиторию, прикрепить вложение и посмотреть предпросмотр\nПеред отправкой система проверит правила WhatsApp Business и попросит подтвердить запуск',
  },
  {
    id: 'organizations-roles',
    category: 'orgs',
    title: 'Организации и роли доступа',
    keywords: ['организация', 'организации', 'роль', 'права', 'админ', 'менеджер', 'сотрудник', 'архив', 'добавить организацию'],
    answer:
      'Переключать организации можно в списке сверху сайдбара\nАдмины и менеджеры могут добавлять новые организации кнопкой «+ Добавить организацию», редактировать их или убирать в архив без потери истории',
  },
  {
    id: 'theme-settings',
    category: 'settings',
    title: 'Смена темы и настройки интерфейса',
    keywords: ['тема', 'тему', 'темы', 'темн', 'светл', 'системн', 'настройк', 'интерфейс', 'оформлен', 'уведомлен', 'push'],
    answer:
      'Нажми «⋯» в правом верхнем углу сайдбара, открой «Тема» и выбери светлую, тёмную или системную\nВыбор сохранится за твоим аккаунтом, а рядом в настройках можно включить push-уведомления и реакции',
  },
  {
    id: 'auth-profile',
    category: 'auth',
    title: 'Вход, Google-аккаунт и профиль',
    keywords: ['вход', 'войти', 'логин', 'пароль', 'google', 'аватар', 'профиль', 'username', 'ник', 'регистрация'],
    answer:
      'Войти можно по почте с паролем или через Google\nИмя, @username и аватар меняются в настройках профиля, а по @username коллеги смогут быстро тебя найти',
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
