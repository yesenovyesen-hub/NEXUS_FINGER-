import React, { useState } from 'react';
import { LogIn, UserPlus } from 'lucide-react';
import { api, setStoredToken } from '../api/client';

interface AuthScreenProps {
  onAuthenticated: () => Promise<void>;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [identifier, setIdentifier] = useState('');
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode === 'login') {
        const res = await api.login({ identifier: identifier.trim(), password });
        setStoredToken(res.token);
      } else {
        const cleanUsername = username.trim().replace(/^@/, '').toLowerCase();
        const res = await api.register({
          name: name.trim(),
          username: cleanUsername,
          email: email.trim().toLowerCase(),
          password,
        });
        setStoredToken(res.token);
      }
      await onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось выполнить вход.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="nx-auth-shell">
      <div className="nx-auth-card">
        <div className="nx-auth-brand">
          <span className="nx-logo" style={{ width: 34, height: 34, fontSize: 13 }}>
            NX
          </span>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className="nx-brand-name" style={{ fontSize: 16 }}>
                NEXUS
              </span>
              <span className="nx-brand-ver">2.0</span>
            </div>
            <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
              Мессенджер в реальном времени
            </div>
          </div>
        </div>

        <div className="nx-auth-tabs" role="tablist" aria-label="Авторизация">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            className={`nx-auth-tab ${mode === 'login' ? 'active' : ''}`}
            onClick={() => {
              setMode('login');
              setError('');
            }}
          >
            <LogIn size={14} />
            <span>Вход</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'register'}
            className={`nx-auth-tab ${mode === 'register' ? 'active' : ''}`}
            onClick={() => {
              setMode('register');
              setError('');
            }}
          >
            <UserPlus size={14} />
            <span>Регистрация</span>
          </button>
        </div>

        {error && (
          <div className="nx-alert nx-alert-red" role="alert">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="nx-auth-form">
          {mode === 'login' ? (
            <div className="nx-field">
              <label htmlFor="nx-auth-identifier">Email или @username</label>
              <input
                id="nx-auth-identifier"
                className="nx-input"
                type="text"
                autoComplete="username"
                placeholder="name@example.com или @alex"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                required
                autoFocus
              />
            </div>
          ) : (
            <>
              <div className="nx-field">
                <label htmlFor="nx-auth-name">Ваше имя</label>
                <input
                  id="nx-auth-name"
                  className="nx-input"
                  type="text"
                  autoComplete="name"
                  placeholder="Например: Алексей"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  minLength={2}
                  maxLength={60}
                  required
                  autoFocus
                />
              </div>
              <div className="nx-field">
                <label htmlFor="nx-auth-username">Юзернейм (для поиска людьми)</label>
                <input
                  id="nx-auth-username"
                  className="nx-input"
                  type="text"
                  autoComplete="username"
                  placeholder="alex_2026"
                  value={username}
                  onChange={(e) => setUsername(e.target.value.replace(/[^a-zA-Z0-9_@]/g, ''))}
                  minLength={3}
                  maxLength={25}
                  required
                />
              </div>
              <div className="nx-field">
                <label htmlFor="nx-auth-email">Email</label>
                <input
                  id="nx-auth-email"
                  className="nx-input"
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
            </>
          )}

          <div className="nx-field">
            <label htmlFor="nx-auth-password">Пароль</label>
            <input
              id="nx-auth-password"
              className="nx-input"
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              placeholder={mode === 'register' ? 'Минимум 8 символов' : 'Введите пароль'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={mode === 'register' ? 8 : 1}
              required
            />
          </div>

          <button type="submit" className="nx-btn nx-btn-primary nx-auth-submit" disabled={busy}>
            {busy ? 'Подождите...' : mode === 'login' ? 'Войти в NEXUS' : 'Создать аккаунт'}
          </button>
        </form>
      </div>
    </div>
  );
};
