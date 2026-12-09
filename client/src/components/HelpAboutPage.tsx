import React, { Suspense, lazy } from 'react';
import {
  ArrowLeft,
  ArrowRightLeft,
  Bell,
  Building2,
  Film,
  Megaphone,
  MessageSquare,
  Pin,
  ShieldCheck,
  Smile,
} from 'lucide-react';
import type { WhatsAppStatus } from '../types';
import { PublicDemoNotice } from './PublicDemoNotice';
import { SupportAiPanel } from './SupportAiPanel';

const LazyNexusAsciiExperience = lazy(() => import('./NexusAsciiExperience'));

interface HelpAboutPageProps {
  whatsappStatus: WhatsAppStatus | null;
  onBack: () => void;
}

const CAPABILITIES = [
  {
    icon: MessageSquare,
    title: 'Управление диалогами',
    text: 'Единая очередь обращений по организациям с фильтрами «Все», «Ответить», «Мои», «Группы», поиском по сообщениям, метками и корректным закрытием завершённых чатов.',
  },
  {
    icon: ArrowRightLeft,
    title: 'Командная работа и передача',
    text: 'Передача диалога коллеге с серверным 15-секундным подтверждением, защитой от конфликтов, отображением только последнего актуального уведомления и полным журналом аудита.',
  },
  {
    icon: Megaphone,
    title: 'Рассылки',
    text: 'Изолированный раздел массовых уведомлений с фильтрами аудитории, предпросмотром, вложениями, проверкой правил WhatsApp Business и обязательным подтверждением отправки.',
  },
  {
    icon: Pin,
    title: 'Закреплённые сообщения',
    text: 'Закрепление текстовых, фото-, документных и видеосообщений с миниатюрой и длительностью. Клик по баннеру переводит точно к сообщению и подсвечивает его.',
  },
  {
    icon: Bell,
    title: 'Напоминания и контроль SLA',
    text: 'Таймеры обратного ответа (+10 мин, +20 мин, +1 час) с янтарным индикатором очереди и красным выделением просроченных диалогов.',
  },
  {
    icon: Film,
    title: 'Медиафайлы и голос',
    text: 'Отправка изображений, документов и видео до 20 секунд с проверкой длительности на клиенте и сервере, реальным воспроизведением, перемоткой (±5 сек) и скачиванием.',
  },
  {
    icon: Smile,
    title: 'Эмодзи и персональные стикеры',
    text: 'Полный каталог эмодзи с русским поиском и оттенками кожи, а также конструктор стикеров из фото (с обрезкой и удалением фона) и коротких видео (до 3 сек), избранное и импорт .webp / .wastickers.',
  },
  {
    icon: Building2,
    title: 'Организации и роли доступа',
    text: 'Переключение между организациями, создание, редактирование и безопасная архивация без удаления истории. Права Администратора, Менеджера и Сотрудника проверяются на backend.',
  },
];

const GUIDE_STEPS = [
  {
    num: '01',
    title: 'Найти и открыть диалог',
    text: 'Выберите нужную организацию в выпадающем списке сверху, используйте поле поиска или вкладки «Ответить» / «Мои» / «Группы» и нажмите на нужный чат.',
  },
  {
    num: '02',
    title: 'Отправить сообщение и медиа',
    text: 'Введите текст (Enter — отправка, Shift+Enter — перенос строки) или нажмите скрепку для прикрепления фото, документа или видео длительностью до 20 секунд. Перед отправкой вложение можно проверить и убрать.',
  },
  {
    num: '03',
    title: 'Передать диалог коллеге',
    text: 'Откройте меню «⋯» в шапке диалога и выберите сотрудника в списке «Передать коллеге». У получателя есть 15 секунд, чтобы принять или отклонить передачу; до подтверждения ответственный не меняется.',
  },
  {
    num: '04',
    title: 'Закрепить сообщение',
    text: 'Наведите на нужное сообщение (текст, фото, файл или видео) и нажмите «Закрепить». Нажатие на верхний баннер закрепления прокрутит ленту к этому сообщению и подсветит его.',
  },
  {
    num: '05',
    title: 'Завершить и снова открыть диалог',
    text: 'Нажмите «Завершить диалог» в шапке — панель ввода скроется, чтобы исключить случайные ответы на «Спасибо». Кнопка «Открыть снова» (или новое входящее сообщение) восстановит ввод и сохранит всю историю.',
  },
  {
    num: '06',
    title: 'Создать и сохранить стикеры',
    text: 'Нажмите иконку смайла в строке ввода и переключитесь на вкладку «Стикеры». Через «Создать стикер» можно сделать стикер из фото (512×512) или короткого видео (до 3 сек), а через «Импорт WA» — загрузить .webp или .wastickers.',
  },
  {
    num: '07',
    title: 'Управлять организациями',
    text: 'Раскройте селектор организации вверху сайдбара. Администраторы и менеджеры могут добавить новую организацию кнопкой «+ Добавить организацию» или открыть контекстное меню «⋯» рядом с организацией для редактирования и архивации.',
  },
  {
    num: '08',
    title: 'Изменить тему интерфейса',
    text: 'Нажмите кнопку «⋯» в правом верхнем углу сайдбара, выберите «Тема» и переключите режим: «Светлая», «Тёмная» или «Системная». Выбор сохраняется для вашей учётной записи.',
  },
];

export const HelpAboutPage: React.FC<HelpAboutPageProps> = ({ whatsappStatus, onBack }) => {
  const isLiveWa = whatsappStatus?.mode === 'live' && whatsappStatus.configured;

  return (
    <div className="nx-help-page" data-testid="help-about-page">
      <PublicDemoNotice />
      {/* Sticky Minimal Swiss Header */}
      <header className="nx-help-topbar">
        <div className="nx-help-topbar-inner">
          <button type="button" className="nx-btn nx-btn-sm" onClick={onBack}>
            <ArrowLeft size={14} />
            <span>Вернуться к диалогам</span>
          </button>

          <div className="nx-help-crumb mono">
            <span className="nx-logo" style={{ width: 22, height: 22, fontSize: 10 }}>
              NX
            </span>
            <span>NEXUS 2.0 // СПРАВКА</span>
          </div>
        </div>
      </header>

      {/* Editorial Informational Sections */}
      <article className="nx-help-article">
        {/* Hero Section */}
        <section className="nx-help-hero">
          <div className="nx-help-eyebrow mono">
            <span>SWISS TERMINAL WORKSPACE</span>
            <span>·</span>
            <span>ВЕРСИЯ 2.0</span>
          </div>
          <h1 className="nx-help-title">Nexus — единая платформа коммуникаций.</h1>
          <p className="nx-help-lead">
            Nexus объединяет студентов, родителей и сотрудников образовательных учреждений в одном удобном рабочем
            пространстве, упрощая управление диалогами, командную работу и обработку обращений.
          </p>

          <div className="nx-help-status-strip">
            <ShieldCheck size={15} style={{ flex: 'none', color: isLiveWa ? 'var(--signal-green)' : 'var(--signal-amber)' }} />
            <span>
              {isLiveWa ? (
                <>
                  <b>Интеграция WhatsApp Business Platform активна:</b> подключён официальный Meta Cloud API (
                  {whatsappStatus?.apiVersion}).
                </>
              ) : (
                <>
                  <b>Локальный режим (симуляция WhatsApp):</b> интерфейс, авторизация, хранение истории, медиафайлы,
                  передачи и стикеры работают на реальном backend. Доставка во внешний WhatsApp помечена как{' '}
                  <code>local_simulated</code> до подключения официальных ключей Meta Cloud API.
                </>
              )}
            </span>
          </div>
        </section>

        {/* AI Technical Support */}
        <section className="nx-help-section" aria-labelledby="help-support-ai-heading">
          <div className="nx-help-sec-head">
            <span className="mono nx-help-sec-index">01 // ИИ-ТЕХПОДДЕРЖКА</span>
            <h2 id="help-support-ai-heading" className="nx-help-sec-title">
              Задайте вопрос ИИ или передайте оператору в Telegram
            </h2>
          </div>

          <SupportAiPanel />
        </section>

        {/* Platform Capabilities */}
        <section className="nx-help-section" aria-labelledby="help-capabilities-heading">
          <div className="nx-help-sec-head">
            <span className="mono nx-help-sec-index">02 // ВОЗМОЖНОСТИ</span>
            <h2 id="help-capabilities-heading" className="nx-help-sec-title">
              Инструменты для ежедневной работы
            </h2>
          </div>

          <div className="nx-help-cap-grid">
            {CAPABILITIES.map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="nx-help-cap-item">
                  <div className="nx-help-cap-head">
                    <Icon size={16} className="nx-help-cap-icon" />
                    <h3>{item.title}</h3>
                  </div>
                  <p>{item.text}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Short User Guide */}
        <section className="nx-help-section" aria-labelledby="help-guide-heading">
          <div className="nx-help-sec-head">
            <span className="mono nx-help-sec-index">03 // КРАТКОЕ РУКОВОДСТВО</span>
            <h2 id="help-guide-heading" className="nx-help-sec-title">
              Основные сценарии работы
            </h2>
          </div>

          <ol className="nx-help-guide-list">
            {GUIDE_STEPS.map((step) => (
              <li key={step.num} className="nx-help-guide-row">
                <span className="mono nx-help-guide-num">{step.num}</span>
                <div className="nx-help-guide-body">
                  <h3>{step.title}</h3>
                  <p>{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      </article>

      {/* Seamless Atmospheric Gradient Transition into Cinematic Dark ASCII Stage */}
      <div className="nx-help-cinema-transition" aria-hidden="true">
        <div className="nx-help-transition-caption mono">NEXUS · СВЯЗЬ В ТОЧКЕ КАСАНИЯ</div>
      </div>

      {/* Original Interactive 3D Golden ASCII Experience (Lazy-Loaded & IntersectionObserver-controlled) */}
      <section className="nx-help-cinema-section" aria-label="Интерактивная 3D-композиция NEXUS">
        <Suspense
          fallback={
            <div className="nx-ascii-stage nx-ascii-loading">
              <span className="mono" style={{ fontSize: 12, color: 'rgba(255, 206, 134, 0.55)' }}>
                NEXUS // Инициализация ASCII-сцены...
              </span>
            </div>
          }
        >
          <LazyNexusAsciiExperience />
        </Suspense>

        <footer className="nx-help-cinema-footer">
          <div className="nx-help-cinema-footer-inner">
            <span className="mono" style={{ fontSize: 11, color: 'rgba(255, 224, 178, 0.52)' }}>
              NEXUS 2.0 · SWISS PRECISION TERMINAL
            </span>
            <button type="button" className="nx-help-back-dark" onClick={onBack}>
              <ArrowLeft size={13} />
              <span>Вернуться к диалогам</span>
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
};
