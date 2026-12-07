import React, { useEffect, useState } from 'react';
import { resolveAssetUrl } from '../api/client';

interface UserAvatarProps {
  initials: string;
  avatarUrl?: string | null;
  isGroup?: boolean;
  online?: boolean;
  size?: number;
  fontSize?: number;
  className?: string;
}

export const UserAvatar: React.FC<UserAvatarProps> = ({
  initials,
  avatarUrl,
  isGroup = false,
  online = false,
  size,
  fontSize,
  className = '',
}) => {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [avatarUrl]);

  const resolvedUrl = avatarUrl && !imgError ? resolveAssetUrl(avatarUrl) : '';

  return (
    <div
      className={`nx-avatar ${isGroup ? 'group' : ''} ${className}`.trim()}
      style={{
        position: 'relative',
        ...(size ? { width: size, height: size } : {}),
        ...(fontSize ? { fontSize } : {}),
      }}
    >
      {resolvedUrl ? (
        <img
          src={resolvedUrl}
          alt={initials}
          referrerPolicy="no-referrer"
          className="nx-avatar-img"
          onError={() => setImgError(true)}
        />
      ) : (
        initials
      )}
      {online && <span className="nx-online-dot" title="В сети" />}
    </div>
  );
};
