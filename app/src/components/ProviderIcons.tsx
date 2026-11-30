import React from 'react';
import { findExtraProvider } from '@/shared/extraMailProviders';
import { MAIN_PROVIDER_BADGES, isMainProviderId } from '@/shared/providerBadges';
import type { ProviderId } from '@/utils/accountSetup';

/**
 * Ícones dos provedores no assistente de conta — os mesmos selos do alloM@il Desktop:
 * iniciais sobre cor própria, sem logotipos de marcas de terceiros (regra do AGENTS.md do desktop).
 * "sm": lista de provedores; "lg": cabeçalho do formulário.
 */
export const ProviderIcon: React.FC<{ id: ProviderId; size?: 'sm' | 'lg' }> = ({ id, size = 'sm' }) => {
  const lg = size === 'lg';
  if (id === 'manual') {
    const box = lg ? 'w-8 h-8' : 'w-5 h-5';
    return (
      <div className={`${box} rounded-full border-2 border-blue-600 flex items-center justify-center shrink-0`}>
        <span className={`text-blue-500 font-bold ${lg ? 'text-sm' : 'text-xs'} leading-none`}>@</span>
      </div>
    );
  }
  if (isMainProviderId(id)) {
    const { badge, color } = MAIN_PROVIDER_BADGES[id];
    return <ExtraBadge badge={badge} color={color} size={lg ? 'lg' : 'sm'} />;
  }
  const ex = findExtraProvider(id);
  if (!ex) return null;
  return <ExtraBadge badge={ex.badge} color={ex.color} size={lg ? 'lg' : 'grid'} />;
};

/**
 * Selo de provedor: iniciais sobre cor própria, sem logotipos de marcas.
 * "sm": lista principal; "grid": "Mais provedores"; "lg": cabeçalho do formulário.
 */
export const ExtraBadge: React.FC<{ badge: string; color: string; size: 'sm' | 'grid' | 'lg' }> = ({ badge, color, size }) => {
  const box = size === 'lg' ? 'w-8 h-8 rounded-lg' : size === 'grid' ? 'w-6 h-6 rounded-md' : 'w-5 h-5 rounded-md';
  const text =
    size === 'lg' ? 'text-[10px]' : size === 'grid' ? 'text-[8.5px]' : badge.length > 2 ? 'text-[8px]' : 'text-[9px]';
  return (
    <span aria-hidden className={`${box} flex items-center justify-center shrink-0 shadow-sm`} style={{ backgroundColor: color }}>
      <span className={`text-white ${text} font-black tracking-tight leading-none`}>{badge}</span>
    </span>
  );
};
