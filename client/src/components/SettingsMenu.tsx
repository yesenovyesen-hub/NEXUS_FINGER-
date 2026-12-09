import React, { useEffect, useRef, useState } from 'react';
import { Bell, BellOff, BookOpen, Check, ChevronRight, Monitor, Moon, MoreVertical, Palette, SlidersHorizontal, SmilePlus, Sun } from 'lucide-react';
import type { ThemeAccent, ThemePreference } from '../types';
import type { PushSupportState } from '../utils/pushNotifications';

interface SettingsMenuProps {
  theme: ThemePreference;
  onChangeTheme: (theme: ThemePreference) => void;
  themeAccent?: ThemeAccent;
  onChangeThemeAccent?: (accent: ThemeAccent) => void;
  onOpenHelp: () => void;
  onOpenInteraction: (section: 'interface' | 'reactions') => void;
  pushState?: PushSupportState;
  onTogglePush?: () => void;
}

const THEME_OPTIONS: Array<{ value: ThemePreference; label: string; icon: React.ReactNode }> = [
  { value: 'light', label: 'Светлая', icon: <Sun size={14} /> },
  { value: 'dark', label: 'Тёмная', icon: <Moon size={14} /> },
  { value: 'system', label: 'Системная', icon: <Monitor size={14} /> },
];

const ACCENT_OPTIONS: Array<{ value: ThemeAccent; label: string; swatch: string }> = [
  { value: 'default', label: 'Стандарт', swatch: 'linear-gradient(135deg, #161719 50%, #e5e5de 50%)' },
  { value: 'ocean', label: 'Океан', swatch: 'linear-gradient(135deg, #1d4ed8 50%, #93c5fd 50%)' },
  { value: 'emerald', label: 'Изумруд', swatch: 'linear-gradient(135deg, #047857 50%, #6ee7b7 50%)' },
];

export const SettingsMenu: React.FC<SettingsMenuProps> = ({
  theme,
  onChangeTheme,
  themeAccent = 'default',
  onChangeThemeAccent,
  onOpenHelp,
  onOpenInteraction,
  pushState,
  onTogglePush,
}) => {
  const [open, setOpen] = useState(false);
  const [themeExpanded, setThemeExpanded] = useState(false);
  const [accentsExpanded, setAccentsExpanded] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
        setThemeExpanded(false);
        setAccentsExpanded(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        setThemeExpanded(false);
        setAccentsExpanded(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const currentThemeLabel = THEME_OPTIONS.find((t) => t.value === theme)?.label ?? 'Системная';
  const currentAccentLabel = ACCENT_OPTIONS.find((a) => a.value === themeAccent)?.label ?? 'Стандарт';

  return (
    <div ref={rootRef} style={{ position: 'relative' }}>
      <button
        type="button"
        className={`nx-btn nx-btn-ghost nx-btn-icon ${open ? 'active' : ''}`}
        aria-label="Меню настроек"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Настройки"
        onClick={() => {
          setOpen((v) => !v);
          setThemeExpanded(false);
          setAccentsExpanded(false);
        }}
      >
        <MoreVertical size={17} />
      </button>

      {open && (
        <div className="nx-dropdown nx-dropdown-right" role="menu" aria-label="Настройки Nexus">
          <div style={{ padding: 4, display: 'flex', flexDirection: 'column', gap: 2 }}>
            {/* Option 1: Тема */}
            <button
              type="button"
              role="menuitem"
              className="nx-menu-item"
              onClick={() => setThemeExpanded((v) => !v)}
            >
              <span className="nx-menu-item-left">
                {theme === 'dark' ? <Moon size={15} /> : theme === 'light' ? <Sun size={15} /> : <Monitor size={15} />}
                <span>Тема</span>
              </span>
              <span className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                {themeAccent !== 'default' ? `${currentThemeLabel} · ${currentAccentLabel}` : currentThemeLabel}
              </span>
            </button>

            {themeExpanded && (
              <div
                style={{
                  padding: '4px 4px 6px 14px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2,
                  borderLeft: '2px solid var(--border)',
                  marginLeft: 12,
                  marginBottom: 4,
                }}
              >
                {THEME_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={theme === opt.value}
                    className="nx-menu-item"
                    onClick={() => {
                      onChangeTheme(opt.value);
                      setOpen(false);
                      setThemeExpanded(false);
                      setAccentsExpanded(false);
                    }}
                  >
                    <span className="nx-menu-item-left">
                      {opt.icon}
                      <span>{opt.label}</span>
                    </span>
                    {theme === opt.value && <Check size={14} />}
                  </button>
                ))}

                {onChangeThemeAccent && (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      className="nx-menu-item"
                      onClick={() => setAccentsExpanded((v) => !v)}
                      style={{ marginTop: 2 }}
                    >
                      <span className="nx-menu-item-left">
                        <Palette size={14} />
                        <span>Цветные темы</span>
                      </span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--ink-muted)', fontSize: 11 }} className="mono">
                        <span>{currentAccentLabel}</span>
                        <ChevronRight size={13} style={{ transform: accentsExpanded ? 'rotate(90deg)' : 'none', transition: 'transform 160ms ease' }} />
                      </span>
                    </button>

                    {accentsExpanded && (
                      <div
                        style={{
                          padding: '3px 2px 4px 12px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 2,
                          borderLeft: '2px solid var(--border)',
                          marginLeft: 10,
                        }}
                      >
                        {ACCENT_OPTIONS.map((acc) => (
                          <button
                            key={acc.value}
                            type="button"
                            role="menuitemradio"
                            aria-checked={themeAccent === acc.value}
                            className="nx-menu-item"
                            onClick={() => {
                              onChangeThemeAccent(acc.value);
                            }}
                          >
                            <span className="nx-menu-item-left">
                              <span
                                aria-hidden="true"
                                style={{
                                  width: 13,
                                  height: 13,
                                  borderRadius: '50%',
                                  background: acc.swatch,
                                  border: '1px solid var(--border-strong)',
                                  flex: 'none',
                                }}
                              />
                              <span>{acc.label}</span>
                            </span>
                            {themeAccent === acc.value && <Check size={14} />}
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            <button type="button" role="menuitem" className="nx-menu-item" onClick={() => { setOpen(false); onOpenInteraction('interface'); }}>
              <span className="nx-menu-item-left"><SlidersHorizontal size={15} />Управление интерфейсом</span>
            </button>
            <button type="button" role="menuitem" className="nx-menu-item" onClick={() => { setOpen(false); onOpenInteraction('reactions'); }}>
              <span className="nx-menu-item-left"><SmilePlus size={15} />Реакции на сообщения</span>
            </button>

            {onTogglePush && pushState && pushState !== 'unsupported' && (
              <button
                type="button"
                role="menuitem"
                className="nx-menu-item"
                onClick={() => {
                  setOpen(false);
                  onTogglePush();
                }}
              >
                <span className="nx-menu-item-left">
                  {pushState === 'enabled' ? <Bell size={15} /> : <BellOff size={15} />}
                  <span>Уведомления</span>
                </span>
                <span className="mono" style={{ fontSize: 11, color: pushState === 'enabled' ? 'var(--signal-green)' : 'var(--ink-muted)' }}>
                  {pushState === 'enabled'
                    ? 'Вкл'
                    : pushState === 'denied'
                      ? 'Блок'
                      : pushState === 'ios_needs_pwa'
                        ? 'PWA'
                        : 'Выкл'}
                </span>
              </button>
            )}

            {/* Option 2: Справки (About & Help page with interactive ASCII experience) */}
            <button
              type="button"
              role="menuitem"
              className="nx-menu-item"
              onClick={() => {
                setOpen(false);
                setThemeExpanded(false);
                setAccentsExpanded(false);
                onOpenHelp();
              }}
            >
              <span className="nx-menu-item-left">
                <BookOpen size={15} />
                <span>Справки</span>
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
