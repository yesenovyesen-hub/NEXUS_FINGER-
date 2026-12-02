import React, { useEffect, useRef, useState } from 'react';
import { Archive, Check, ChevronDown, Edit3, MoreHorizontal, Plus } from 'lucide-react';
import type { Organization, Role } from '../types';

interface OrgSelectorProps {
  organizations: Organization[];
  activeOrgId: string;
  userGlobalRole: Role;
  onSelect: (orgId: string) => void;
  onCreateClick: () => void;
  onEditClick: (org: Organization) => void;
  onArchiveClick: (org: Organization) => void;
}

export const OrgSelector: React.FC<OrgSelectorProps> = ({
  organizations,
  activeOrgId,
  userGlobalRole,
  onSelect,
  onCreateClick,
  onEditClick,
  onArchiveClick,
}) => {
  const [open, setOpen] = useState(false);
  const [focusedIdx, setFocusedIdx] = useState(0);
  const [contextOrgId, setContextOrgId] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const activeOrg = organizations.find((o) => o.id === activeOrgId) || organizations[0];
  const canCreate = userGlobalRole === 'admin' || userGlobalRole === 'manager';

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
        setContextOrgId(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        setContextOrgId(null);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setFocusedIdx((i) => (i + 1) % Math.max(1, organizations.length));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setFocusedIdx((i) => (i - 1 + organizations.length) % Math.max(1, organizations.length));
      } else if (e.key === 'Enter' && document.activeElement?.closest('.nx-org-wrap')) {
        const target = organizations[focusedIdx];
        if (target) {
          onSelect(target.id);
          setOpen(false);
          setContextOrgId(null);
        }
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, focusedIdx, organizations, onSelect]);

  return (
    <div className="nx-org-wrap" ref={wrapRef}>
      <button
        type="button"
        className="nx-org-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Выбор организации"
        onClick={() => {
          const idx = Math.max(
            0,
            organizations.findIndex((o) => o.id === activeOrgId)
          );
          setFocusedIdx(idx);
          setContextOrgId(null);
          setOpen((v) => !v);
        }}
      >
        <span className="nx-org-trigger-main">
          <span className="nx-org-dot" />
          <span className="nx-org-name">{activeOrg ? activeOrg.name : 'Организации'}</span>
        </span>
        <ChevronDown size={16} className="nx-org-chevron" />
      </button>

      {open && (
        <div className="nx-dropdown" role="listbox" aria-label="Список организаций">
          <div className="nx-org-list">
            {organizations.map((org, idx) => {
              const isSelected = org.id === activeOrgId;
              const canEdit = org.myRole === 'admin' || org.myRole === 'manager';
              const canArchive = org.myRole === 'admin' && organizations.length > 1;
              const showCtx = contextOrgId === org.id;

              return (
                <div key={org.id}>
                  <div
                    className={`nx-org-item ${isSelected ? 'active' : ''} ${idx === focusedIdx ? 'focused' : ''}`}
                    role="option"
                    aria-selected={isSelected}
                  >
                    <button
                      type="button"
                      className="nx-org-item-btn"
                      onMouseEnter={() => setFocusedIdx(idx)}
                      onClick={() => {
                        onSelect(org.id);
                        setOpen(false);
                        setContextOrgId(null);
                      }}
                    >
                      <span style={{ width: 16, display: 'grid', placeItems: 'center', flex: 'none' }}>
                        {isSelected ? <Check size={14} /> : null}
                      </span>
                      <span className="nx-org-item-meta">
                        <span className="nx-org-item-title">{org.name}</span>
                        {org.description && <span className="nx-org-item-sub">{org.description}</span>}
                      </span>
                      {org.unreadCount > 0 && <span className="nx-unread-badge">{org.unreadCount}</span>}
                    </button>

                    {canEdit && (
                      <button
                        type="button"
                        className="nx-btn nx-btn-ghost nx-btn-icon"
                        style={{ width: 26, height: 26 }}
                        aria-label={`Управление организацией ${org.name}`}
                        title="Управление организацией"
                        onClick={(e) => {
                          e.stopPropagation();
                          setContextOrgId(showCtx ? null : org.id);
                        }}
                      >
                        <MoreHorizontal size={15} />
                      </button>
                    )}
                  </div>

                  {showCtx && canEdit && (
                    <div className="nx-org-ctx-menu">
                      <button
                        type="button"
                        className="nx-menu-item"
                        onClick={() => {
                          setOpen(false);
                          setContextOrgId(null);
                          onEditClick(org);
                        }}
                      >
                        <span className="nx-menu-item-left">
                          <Edit3 size={14} />
                          <span>Переименовать / Детали</span>
                        </span>
                      </button>
                      {canArchive && (
                        <button
                          type="button"
                          className="nx-menu-item nx-menu-item-danger"
                          onClick={() => {
                            setOpen(false);
                            setContextOrgId(null);
                            onArchiveClick(org);
                          }}
                        >
                          <span className="nx-menu-item-left">
                            <Archive size={14} />
                            <span>Архивировать организацию</span>
                          </span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {canCreate && (
            <div className="nx-dropdown-footer">
              <button
                type="button"
                className="nx-menu-item"
                style={{ fontWeight: 600 }}
                onClick={() => {
                  setOpen(false);
                  setContextOrgId(null);
                  onCreateClick();
                }}
              >
                <span className="nx-menu-item-left">
                  <Plus size={14} />
                  <span>Добавить организацию</span>
                </span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
