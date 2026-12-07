import React, { useMemo, useState } from 'react';
import { Search, Star } from 'lucide-react';
import {
  EMOJI_CATEGORIES,
  EMOJI_DATASET,
  SKIN_TONES,
  applySkinTone,
  type EmojiCategoryId,
} from '../data/emojis';
import type { EmojiPreferences } from '../types';

interface EmojiLibraryProps {
  emojiPrefs: EmojiPreferences;
  onSelectEmoji: (emoji: string) => void;
  onToggleFavoriteEmoji: (emoji: string) => void;
  onChangeSkinTone: (tone: string) => void;
}

export function EmojiLibrary({ emojiPrefs, onSelectEmoji, onToggleFavoriteEmoji, onChangeSkinTone }: EmojiLibraryProps) {
  const [search, setSearch] = useState('');
  const [activeCat, setActiveCat] = useState<EmojiCategoryId | 'all'>('all');
  const skinTone = emojiPrefs.skinTone || '';

  const frequentList = useMemo(() => {
    return Object.entries(emojiPrefs.frequent || {})
      .sort((a, b) => b[1] - a[1])
      .slice(0, 16)
      .map(([ch]) => ch);
  }, [emojiPrefs.frequent]);

  const filteredEmojis = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) {
      return activeCat === 'all' ? EMOJI_DATASET : EMOJI_DATASET.filter((e) => e.category === activeCat);
    }
    return EMOJI_DATASET.filter((e) => e.keywords.includes(q) || e.char.includes(q));
  }, [search, activeCat]);

  return (
    <>
      <div className="nx-emoji-search-row">
        <div className="nx-search-box" style={{ flex: 1 }}>
          <Search size={13} className="nx-search-icon" />
          <input
            type="text"
            className="nx-input nx-input-search"
            style={{ height: 30, fontSize: 12.5 }}
            placeholder="Поиск эмодзи (рус / eng)..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="nx-skin-row" title="Оттенок кожи">
          {SKIN_TONES.map((t) => (
            <button
              key={t.label}
              type="button"
              className={`nx-skin-btn ${skinTone === t.id ? 'active' : ''}`}
              style={{ background: t.swatch }}
              title={t.label}
              aria-label={`Оттенок кожи: ${t.label}`}
              onClick={() => onChangeSkinTone(t.id)}
            />
          ))}
        </div>
      </div>

      {!search.trim() && (
        <div className="nx-emoji-catbar">
          <button
            type="button"
            className={`nx-emoji-cat-btn ${activeCat === 'all' ? 'active' : ''}`}
            title="Все категории"
            onClick={() => setActiveCat('all')}
          >
            ★
          </button>
          {EMOJI_CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`nx-emoji-cat-btn ${activeCat === c.id ? 'active' : ''}`}
              title={c.label}
              onClick={() => setActiveCat(c.id)}
            >
              {c.icon}
            </button>
          ))}
        </div>
      )}

      <div className="nx-picker-scroll">
        {!search.trim() && activeCat === 'all' && (
          <>
            {emojiPrefs.recent.length > 0 && (
              <>
                <div className="nx-picker-sec-title">
                  <span>Недавние</span>
                  <span>ПКМ — в избранное</span>
                </div>
                <div className="nx-emoji-grid">
                  {emojiPrefs.recent.slice(0, 16).map((ch) => (
                    <button
                      key={`rec-${ch}`}
                      type="button"
                      className="nx-emoji-btn"
                      onClick={() => onSelectEmoji(ch)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        onToggleFavoriteEmoji(ch);
                      }}
                    >
                      {ch}
                    </button>
                  ))}
                </div>
              </>
            )}

            {frequentList.length > 0 && (
              <>
                <div className="nx-picker-sec-title">Часто используемые</div>
                <div className="nx-emoji-grid">
                  {frequentList.map((ch) => (
                    <button
                      key={`freq-${ch}`}
                      type="button"
                      className="nx-emoji-btn"
                      onClick={() => onSelectEmoji(ch)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        onToggleFavoriteEmoji(ch);
                      }}
                    >
                      {ch}
                    </button>
                  ))}
                </div>
              </>
            )}

            {emojiPrefs.favorites.length > 0 && (
              <>
                <div className="nx-picker-sec-title">Избранные</div>
                <div className="nx-emoji-grid">
                  {emojiPrefs.favorites.map((ch) => (
                    <button
                      key={`fav-${ch}`}
                      type="button"
                      className="nx-emoji-btn"
                      title="Нажмите ПКМ, чтобы убрать из избранного"
                      onClick={() => onSelectEmoji(ch)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        onToggleFavoriteEmoji(ch);
                      }}
                    >
                      {ch}
                    </button>
                  ))}
                </div>
              </>
            )}
          </>
        )}

        {search.trim() ? (
          <>
            <div className="nx-picker-sec-title">Найдено: {filteredEmojis.length}</div>
            {filteredEmojis.length === 0 ? (
              <div style={{ textAlign: 'center', color: 'var(--ink-muted)', padding: 24, fontSize: 12.5 }}>
                Ничего не найдено по запросу «{search}»
              </div>
            ) : (
              <div className="nx-emoji-grid">
                {filteredEmojis.map((item) => {
                  const rendered = applySkinTone(item, skinTone);
                  return (
                    <button
                      key={`${item.category}-${item.char}`}
                      type="button"
                      className="nx-emoji-btn"
                      title={`${item.nameRu} (ПКМ — в избранное)`}
                      onClick={() => onSelectEmoji(rendered)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        onToggleFavoriteEmoji(rendered);
                      }}
                    >
                      {rendered}
                    </button>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          EMOJI_CATEGORIES.filter((c) => activeCat === 'all' || activeCat === c.id).map((cat) => {
            const list = EMOJI_DATASET.filter((item) => item.category === cat.id);
            return (
              <div key={cat.id}>
                <div className="nx-picker-sec-title">{cat.label}</div>
                <div className="nx-emoji-grid">
                  {list.map((item) => {
                    const rendered = applySkinTone(item, skinTone);
                    return (
                      <button
                        key={`${cat.id}-${item.char}`}
                        type="button"
                        className="nx-emoji-btn"
                        title={`${item.nameRu} (ПКМ — в избранное)`}
                        onClick={() => onSelectEmoji(rendered)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          onToggleFavoriteEmoji(rendered);
                        }}
                      >
                        {rendered}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>
    </>
  );
}
