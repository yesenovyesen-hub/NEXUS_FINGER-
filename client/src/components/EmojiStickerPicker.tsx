import React, { useMemo, useState } from 'react';
import { Edit2, FolderPlus, Plus, Search, Star, Trash2, Upload, X } from 'lucide-react';
import {
  EMOJI_CATEGORIES,
  EMOJI_DATASET,
  SKIN_TONES,
  applySkinTone,
  type EmojiCategoryId,
} from '../data/emojis';
import { resolveAssetUrl } from '../api/client';
import type { EmojiPreferences, Sticker, StickerPack, UserStickerState } from '../types';

interface EmojiStickerPickerProps {
  emojiPrefs: EmojiPreferences;
  packs: StickerPack[];
  stickers: Sticker[];
  stickerState: UserStickerState;
  currentUserId: string;
  onSelectEmoji: (emoji: string) => void;
  onToggleFavoriteEmoji: (emoji: string) => void;
  onChangeSkinTone: (tone: string) => void;
  onSendSticker: (sticker: Sticker) => void;
  onToggleFavoriteSticker: (stickerId: string) => void;
  onDeleteSticker: (stickerId: string) => void;
  onCreatePack: (name: string) => Promise<void>;
  onRenamePack: (packId: string, name: string) => Promise<void>;
  onDeletePack: (packId: string) => Promise<void>;
  onOpenCreateSticker: () => void;
  onOpenImportWhatsApp: () => void;
  onClose: () => void;
}

type StickerTab = 'recent' | 'favorites' | 'mine' | 'packs';

export const EmojiStickerPicker: React.FC<EmojiStickerPickerProps> = ({
  emojiPrefs,
  packs,
  stickers,
  stickerState,
  currentUserId,
  onSelectEmoji,
  onToggleFavoriteEmoji,
  onChangeSkinTone,
  onSendSticker,
  onToggleFavoriteSticker,
  onDeleteSticker,
  onCreatePack,
  onRenamePack,
  onDeletePack,
  onOpenCreateSticker,
  onOpenImportWhatsApp,
  onClose,
}) => {
  const [mode, setMode] = useState<'emoji' | 'sticker'>('emoji');
  const [search, setSearch] = useState('');
  const [activeCat, setActiveCat] = useState<EmojiCategoryId | 'all'>('all');
  const [stickerTab, setStickerTab] = useState<StickerTab>('packs');
  const [selectedPackId, setSelectedPackId] = useState<string | null>(null);
  const [newPackName, setNewPackName] = useState('');
  const [showNewPack, setShowNewPack] = useState(false);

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

  const stickerMap = useMemo(() => new Map(stickers.map((s) => [s.id, s])), [stickers]);

  const visibleStickers = useMemo(() => {
    if (stickerTab === 'recent') {
      return stickerState.recentIds.map((id) => stickerMap.get(id)).filter((s): s is Sticker => Boolean(s));
    }
    if (stickerTab === 'favorites') {
      return stickerState.favoriteIds.map((id) => stickerMap.get(id)).filter((s): s is Sticker => Boolean(s));
    }
    if (stickerTab === 'mine') {
      return stickers.filter((s) => {
        const pack = packs.find((p) => p.id === s.packId);
        return s.userId === currentUserId && pack?.source !== 'builtin';
      });
    }
    if (selectedPackId) {
      return stickers.filter((s) => s.packId === selectedPackId);
    }
    return stickers;
  }, [stickerTab, stickerState, stickerMap, stickers, packs, currentUserId, selectedPackId]);

  const renderStickerTile = (s: Sticker) => {
    const isFav = stickerState.favoriteIds.includes(s.id);
    const pack = packs.find((p) => p.id === s.packId);
    const canDelete = s.userId === currentUserId && pack?.source !== 'builtin';
    const src = resolveAssetUrl(s.url);

    return (
      <div key={s.id} className="nx-sticker-tile" title={s.name}>
        <button
          type="button"
          style={{ width: '100%', height: '100%', display: 'grid', placeItems: 'center' }}
          onClick={() => onSendSticker(s)}
          aria-label={`Отправить стикер ${s.name}`}
        >
          {s.mimeType === 'video/webm' ? (
            <video src={src} autoPlay loop muted playsInline />
          ) : (
            <img src={src} alt={s.name} loading="lazy" />
          )}
        </button>

        <button
          type="button"
          className={`nx-sticker-fav-btn ${isFav ? 'active' : ''}`}
          title={isFav ? 'Убрать из избранного' : 'В избранное'}
          aria-label={isFav ? 'Убрать стикер из избранного' : 'Добавить стикер в избранное'}
          onClick={(e) => {
            e.stopPropagation();
            onToggleFavoriteSticker(s.id);
          }}
        >
          <Star size={11} fill={isFav ? 'currentColor' : 'none'} />
        </button>

        {canDelete && (
          <button
            type="button"
            className="nx-sticker-fav-btn"
            style={{ top: 'auto', bottom: 4, right: 4, color: 'var(--signal-red)' }}
            title="Удалить стикер"
            aria-label={`Удалить стикер ${s.name}`}
            onClick={(e) => {
              e.stopPropagation();
              onDeleteSticker(s.id);
            }}
          >
            <Trash2 size={11} />
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="nx-picker-pop" role="dialog" aria-label="Эмодзи и стикеры">
      <div className="nx-picker-top">
        <div className="nx-picker-mode-tabs">
          <button
            type="button"
            className={`nx-picker-mode-btn ${mode === 'emoji' ? 'active' : ''}`}
            onClick={() => setMode('emoji')}
          >
            Эмодзи
          </button>
          <button
            type="button"
            className={`nx-picker-mode-btn ${mode === 'sticker' ? 'active' : ''}`}
            onClick={() => setMode('sticker')}
          >
            Стикеры
          </button>
        </div>
        <button type="button" className="nx-btn nx-btn-ghost nx-btn-icon" style={{ width: 28, height: 28 }} onClick={onClose} aria-label="Закрыть панель">
          <X size={15} />
        </button>
      </div>

      {mode === 'emoji' ? (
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
      ) : (
        <>
          <div className="nx-sticker-subtabs">
            <button
              type="button"
              className={`nx-sticker-tab ${stickerTab === 'recent' ? 'active' : ''}`}
              onClick={() => setStickerTab('recent')}
            >
              Недавние
            </button>
            <button
              type="button"
              className={`nx-sticker-tab ${stickerTab === 'favorites' ? 'active' : ''}`}
              onClick={() => setStickerTab('favorites')}
            >
              Избранные
            </button>
            <button
              type="button"
              className={`nx-sticker-tab ${stickerTab === 'mine' ? 'active' : ''}`}
              onClick={() => setStickerTab('mine')}
            >
              Мои стикеры
            </button>
            <button
              type="button"
              className={`nx-sticker-tab ${stickerTab === 'packs' ? 'active' : ''}`}
              onClick={() => {
                setStickerTab('packs');
                setSelectedPackId(null);
              }}
            >
              Наборы
            </button>
          </div>

          <div style={{ display: 'flex', gap: 6, padding: '6px 10px', borderBottom: '1px solid var(--border)' }}>
            <button type="button" className="nx-btn nx-btn-primary nx-btn-sm" style={{ flex: 1 }} onClick={onOpenCreateSticker}>
              <Plus size={13} />
              <span>Создать стикер</span>
            </button>
            <button type="button" className="nx-btn nx-btn-sm" style={{ flex: 1 }} onClick={onOpenImportWhatsApp}>
              <Upload size={13} />
              <span>Импорт WA</span>
            </button>
            <button
              type="button"
              className="nx-btn nx-btn-sm"
              title="Создать набор стикеров"
              onClick={() => setShowNewPack((v) => !v)}
            >
              <FolderPlus size={13} />
            </button>
          </div>

          {showNewPack && (
            <div style={{ display: 'flex', gap: 6, padding: '6px 10px', background: 'var(--bg-elevated)', borderBottom: '1px solid var(--border)' }}>
              <input
                type="text"
                className="nx-input"
                style={{ height: 28, fontSize: 12 }}
                placeholder="Название нового набора..."
                value={newPackName}
                onChange={(e) => setNewPackName(e.target.value)}
              />
              <button
                type="button"
                className="nx-btn nx-btn-primary nx-btn-sm"
                onClick={async () => {
                  if (!newPackName.trim()) return;
                  await onCreatePack(newPackName.trim());
                  setNewPackName('');
                  setShowNewPack(false);
                }}
              >
                Ок
              </button>
            </div>
          )}

          <div className="nx-picker-scroll">
            {stickerTab === 'packs' && !selectedPackId ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {packs.map((pack) => {
                  const packStickers = stickers.filter((s) => s.packId === pack.id);
                  const isCustom = pack.source !== 'builtin' && pack.userId === currentUserId;
                  return (
                    <div key={pack.id}>
                      <div className="nx-picker-sec-title">
                        <button
                          type="button"
                          style={{ fontWeight: 600, color: 'var(--ink)', fontSize: 11.5 }}
                          onClick={() => setSelectedPackId(pack.id)}
                        >
                          {pack.name} ({packStickers.length})
                        </button>
                        {isCustom && (
                          <div style={{ display: 'flex', gap: 4 }}>
                            <button
                              type="button"
                              title="Переименовать набор"
                              onClick={() => {
                                const next = window.prompt('Новое название набора:', pack.name);
                                if (next && next.trim()) void onRenamePack(pack.id, next.trim());
                              }}
                            >
                              <Edit2 size={12} />
                            </button>
                            <button
                              type="button"
                              title="Удалить набор"
                              style={{ color: 'var(--signal-red)' }}
                              onClick={() => {
                                if (window.confirm(`Удалить набор «${pack.name}» и все его стикеры?`)) {
                                  void onDeletePack(pack.id);
                                }
                              }}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        )}
                      </div>
                      {packStickers.length === 0 ? (
                        <div style={{ fontSize: 12, color: 'var(--ink-muted)', padding: '4px 0' }}>
                          Набор пока пуст. Создайте стикер и выберите этот набор.
                        </div>
                      ) : (
                        <div className="nx-sticker-grid">{packStickers.map(renderStickerTile)}</div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <>
                {selectedPackId && (
                  <button
                    type="button"
                    className="nx-btn nx-btn-ghost nx-btn-sm"
                    style={{ marginBottom: 8 }}
                    onClick={() => setSelectedPackId(null)}
                  >
                    ← Все наборы
                  </button>
                )}
                {visibleStickers.length === 0 ? (
                  <div style={{ textAlign: 'center', color: 'var(--ink-muted)', padding: 26, fontSize: 12.5 }}>
                    В этом разделе пока нет стикеров. Нажмите «Создать стикер» или добавьте стикер звёздочкой в избранное.
                  </div>
                ) : (
                  <div className="nx-sticker-grid">{visibleStickers.map(renderStickerTile)}</div>
                )}
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
};
