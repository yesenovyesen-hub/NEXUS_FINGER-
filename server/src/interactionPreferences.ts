export interface InterfacePreferences {
  mode: 'standard' | 'gestures' | 'combined';
  resize: boolean;
  gestures: boolean;
  sensitivity: 'low' | 'medium' | 'high';
  animation: 'reduced' | 'standard' | 'smooth';
  widths: { sidebar: number; inspector: number } | null;
}

export interface ReactionPreferences {
  quick: string[];
  doubleClick: boolean;
  defaultEmoji: string;
}

export interface MessageReaction {
  userId: string;
  emoji: string;
}

export type PreferencesPatch = {
  theme?: 'light' | 'dark' | 'system';
  interface?: Partial<InterfacePreferences>;
  reactions?: Partial<ReactionPreferences>;
};

export const DEFAULT_INTERFACE: InterfacePreferences = {
  mode: 'standard', resize: true, gestures: true, sensitivity: 'medium', animation: 'standard', widths: null,
};

export const DEFAULT_REACTIONS: ReactionPreferences = {
  quick: ['👍', '❤️', '🔥', '😂', '✅'], doubleClick: true, defaultEmoji: '👍',
};

const emojiSequence = /^(?:\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3|\u{1F3F4}[\u{E0061}-\u{E007A}]+\u{E007F}|\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)$/u;

export function isReactionEmoji(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 48 && emojiSequence.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

type Validator = (value: unknown) => boolean;
const bool: Validator = (value) => typeof value === 'boolean';
const oneOf = (...values: string[]): Validator => (value) => typeof value === 'string' && values.includes(value);
const width: Validator = (value) => typeof value === 'number' && Number.isInteger(value) && value >= 200 && value <= 650;
const fields = (value: unknown, validators: Record<string, Validator>): boolean =>
  isRecord(value) && Object.entries(value).every(([key, field]) => Object.hasOwn(validators, key) && validators[key](field));

export function parsePreferencesPatch(value: unknown): PreferencesPatch | null {
  if (!fields(value, {
    theme: oneOf('light', 'dark', 'system'),
    interface: (entry) => fields(entry, {
      mode: oneOf('standard', 'gestures', 'combined'), resize: bool, gestures: bool,
      sensitivity: oneOf('low', 'medium', 'high'), animation: oneOf('reduced', 'standard', 'smooth'),
      widths: (entry) => entry === null || (isRecord(entry) && Object.keys(entry).length === 2 && fields(entry, { sidebar: width, inspector: width })),
    }),
    reactions: (entry) => fields(entry, {
      doubleClick: bool, defaultEmoji: isReactionEmoji,
      quick: (entry) => Array.isArray(entry) && entry.length === 5 && entry.every(isReactionEmoji) && new Set(entry).size === 5,
    }),
  })) return null;
  return value as PreferencesPatch;
}
