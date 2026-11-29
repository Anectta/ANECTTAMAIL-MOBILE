import React from 'react';
import { findExtraProvider } from '@/shared/extraMailProviders';
import type { ProviderId } from '@/utils/accountSetup';

/**
 * Ícones dos provedores no assistente de conta — os mesmos desenhos do alloM@il Desktop.
 * "sm": lista de provedores; "lg": cabeçalho do formulário.
 */
export const ProviderIcon: React.FC<{ id: ProviderId; size?: 'sm' | 'lg' }> = ({ id, size = 'sm' }) => {
  const lg = size === 'lg';
  const box = lg ? 'w-8 h-8' : 'w-5 h-5';
  switch (id) {
    case 'gmail':
      return (
        <svg viewBox="0 0 24 24" className={`${box} shrink-0`} aria-hidden>
          <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
          <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24Z" />
          <path fill="#FBBC05" d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.17 0 9.99 0 12s.45 3.83 1.25 5.42l4.03-3.15Z" />
          <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.93 6.72-4.93Z" />
        </svg>
      );
    case 'outlook':
      return (
        <svg viewBox="0 0 48 48" className={`${box} shrink-0`} aria-hidden>
          <path fill="#0078D4" d="M26 6h16a2 2 0 0 1 2 2v32a2 2 0 0 1-2 2H26V6z" />
          <path fill="#28A8EA" d="M35 15l-9 7 9 7 9-7-9-7z" />
          <path fill="#0078D4" d="M44 22v18a2 2 0 0 1-2 2H26V29l9-7 9 7z" />
          <path fill="#106EBE" d="M26 6v36H8a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h18z" />
          <circle cx="17" cy="24" r="8" fill="#fff" />
          <circle cx="17" cy="24" r="5" fill="#106EBE" />
        </svg>
      );
    case 'm365':
      return (
        <svg viewBox="0 0 48 48" className={`${box} shrink-0`} aria-hidden>
          <path fill="#EA3E23" d="M38 12.5 25.5 5 13 12.5v23L25.5 43 38 35.5v-23Z" />
          <path fill="#D83B01" d="M25.5 5v19.5L38 32V12.5L25.5 5Z" />
          <path fill="#FF6A39" d="M25.5 24.5 13 32v3.5L25.5 43V24.5Z" />
          <path fill="#F25022" d="M13 12.5 25.5 20v23L13 35.5v-23Z" />
        </svg>
      );
    case 'locaweb':
      return (
        <div className={`${box} ${lg ? 'rounded-lg' : 'rounded-md'} bg-[#f0142f] flex items-center justify-center shrink-0 shadow-sm`}>
          <span className={`text-white ${lg ? 'text-xs' : 'text-[9px]'} font-black tracking-tight leading-none`}>LW</span>
        </div>
      );
    case 'terra':
      return (
        <div className={`${box} ${lg ? 'rounded-lg' : 'rounded-md'} bg-gradient-to-br from-[#ff6700] to-[#e04f00] flex items-center justify-center shrink-0 shadow-sm`}>
          <svg
            viewBox="0 0 24 24"
            className={`${lg ? 'w-5 h-5' : 'w-3.5 h-3.5'} text-white`}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            aria-hidden
          >
            <circle cx="12" cy="12" r="8" />
            <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
            <line x1="2" y1="12" x2="22" y2="12" />
          </svg>
        </div>
      );
    case 'uol':
      return (
        <div className={`${box} rounded-full bg-[#f26f21] flex items-center justify-center shrink-0 shadow-sm`}>
          <div className={`${lg ? 'w-5 h-5' : 'w-3 h-3'} rounded-full bg-[#ffcc00] flex items-center justify-center`}>
            <div className={`${lg ? 'w-2.5 h-2.5' : 'w-1.5 h-1.5'} rounded-full bg-slate-900`} />
          </div>
        </div>
      );
    case 'icloud':
      // No desktop o desenho é escuro sobre fundo branco; aqui acompanha a cor do texto do tema
      return (
        <svg viewBox="0 0 24 24" className={`${box} shrink-0 fill-current text-text-primary`} aria-hidden>
          <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 6.37c.56-.73.94-1.74.83-2.77-.85.04-1.89.58-2.5 1.29-.53.62-.99 1.63-.87 2.63.95.07 1.94-.49 2.54-1.15Z" />
        </svg>
      );
    case 'yahoo':
      return (
        <svg viewBox="0 0 48 48" className={`${box} shrink-0`} aria-hidden>
          <rect width="48" height="48" rx="8" fill="#6001d2" />
          <path
            fill="#fff"
            d="M14 13l6.5 13.5V35h4.5v-8.5L31.5 13h-4.8l-4.5 10.2L17.8 13H14zM34.5 28.5c-1.4 0-2.5 1.1-2.5 2.5s1.1 2.5 2.5 2.5 2.5-1.1 2.5-2.5-1.1-2.5-2.5-2.5z"
          />
        </svg>
      );
    case 'aol':
      return (
        <div className={`${box} rounded-lg bg-amber-500 flex items-center justify-center shrink-0`}>
          <span className={`text-white font-extrabold ${lg ? 'text-sm' : 'text-[10px]'} tracking-tight`}>Aol.</span>
        </div>
      );
    case 'manual':
      return (
        <div className={`${box} rounded-full border-2 border-blue-600 flex items-center justify-center shrink-0`}>
          <span className={`text-blue-500 font-bold ${lg ? 'text-sm' : 'text-xs'} leading-none`}>@</span>
        </div>
      );
    default: {
      const ex = findExtraProvider(id);
      if (!ex) return null;
      return <ExtraBadge badge={ex.badge} color={ex.color} size={lg ? 'lg' : 'grid'} />;
    }
  }
};

/** Selo dos provedores de "Mais provedores" (iniciais e cores próprias, sem logotipos de marcas). */
export const ExtraBadge: React.FC<{ badge: string; color: string; size: 'grid' | 'lg' }> = ({ badge, color, size }) => (
  <span
    className={`${size === 'lg' ? 'w-8 h-8 rounded-lg' : 'w-6 h-6 rounded-md'} flex items-center justify-center shrink-0 shadow-sm`}
    style={{ backgroundColor: color }}
  >
    <span className={`text-white ${size === 'lg' ? 'text-[10px]' : 'text-[8.5px]'} font-black tracking-tight leading-none`}>{badge}</span>
  </span>
);
