import React, { useEffect, useState } from 'react';
import { sanitizeMediaUrl } from '../../lib/mediaUrl';

export interface PostImageProps {
  src: string;
  alt?: string;
  width?: number;
  height?: number;
  maxHeight?: number;
  className?: string;
  onClick?: () => void;
}

export const PostImage: React.FC<PostImageProps> = ({
  src,
  alt = 'Post attachment',
  className = '',
  maxHeight,
  onClick,
}) => {
  const safeSrc = sanitizeMediaUrl(src);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [safeSrc]);

  if (!safeSrc || hasError) return null;

  const maxHeightStyle = maxHeight ? { maxHeight: `${maxHeight}px` } : {};
  return (
    <div
      className={`w-full overflow-hidden rounded-xl border border-theme-divider-light bg-theme-surface-hover ${onClick ? 'cursor-pointer' : ''} ${className}`}
      onClick={onClick}
    >
      <img
        src={safeSrc}
        alt={alt}
        referrerPolicy="no-referrer"
        loading="lazy"
        decoding="async"
        style={maxHeightStyle}
        onError={() => setHasError(true)}
        className="block w-full h-full object-cover object-center"
      />
    </div>
  );
};
