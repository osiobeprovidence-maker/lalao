import React, { useState, useEffect } from 'react';
import { LalaoMascot } from '../mascot/LalaoMascot';
import { invokeSupabaseFunction, isSupabaseDataBackendEnabled } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';

interface AppIconProps {
  className?: string;
  fallbackClassName?: string;
  alt?: string;
}

export const AppIcon: React.FC<AppIconProps> = ({ 
  className = "w-8 h-8", 
  fallbackClassName = "",
  alt = "Lalao App Icon"
}) => {
  const { isAuthenticated } = useAuth();
  const [settings, setSettings] = useState<any>(undefined);
  const preferredSrc = settings?.appIconUrl || '/app-icon.png';
  
  const [currentSrc, setCurrentSrc] = useState<string>(preferredSrc);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    if (!isSupabaseDataBackendEnabled() || !isAuthenticated) {
      setSettings(undefined);
      return;
    }
    let active = true;
    invokeSupabaseFunction<any>('app-user', { operation: 'getBrandingSettings', payload: {} })
      .then((value) => { if (active) setSettings(value); })
      .catch(() => { if (active) setSettings(undefined); });
    return () => { active = false; };
  }, [isAuthenticated]);

  useEffect(() => {
    if (settings?.appIconUrl) {
      setCurrentSrc(settings.appIconUrl);
      setHasError(false);
    }
  }, [settings?.appIconUrl]);

  const handleError = () => {
    if (currentSrc !== '/app-icon.png' && currentSrc !== '/icon-192.png') {
      setCurrentSrc('/app-icon.png');
    } else {
      setHasError(true);
    }
  };

  if (hasError) {
    return (
      <div className={`flex items-center justify-center shrink-0 ${className}`}>
        <LalaoMascot className="w-full h-full" />
      </div>
    );
  }

  return (
    <img 
      src={currentSrc} 
      alt={alt}
      onError={handleError}
      className={`shrink-0 object-contain select-none ${className}`}
    />
  );
};
