/**
 * Selos dos provedores principais no assistente de conta ("Vamos conectar sua conta").
 *
 * Mesmo padrão dos selos de "Mais provedores" (extraMailProviders.ts): iniciais sobre uma cor
 * própria do alloM@il. Nada de logotipos, desenhos ou combinações de cores de marcas de
 * terceiros (regra do AGENTS.md do desktop); o nome do provedor fica escrito ao lado do selo.
 * O alloM@il Mobile usa uma cópia idêntica deste arquivo (src/shared/providerBadges.ts).
 */

export type MainProviderId = 'gmail' | 'outlook' | 'm365' | 'locaweb' | 'terra' | 'uol' | 'icloud' | 'yahoo' | 'aol';

export interface ProviderBadge {
  /** Texto do selo (2–3 caracteres). */
  badge: string;
  /** Cor de fundo (texto branco por cima, contraste mínimo 4,5:1). */
  color: string;
}

export const MAIN_PROVIDER_BADGES: Record<MainProviderId, ProviderBadge> = {
  gmail: { badge: 'GM', color: '#dc2626' },
  outlook: { badge: 'OL', color: '#0369a1' },
  m365: { badge: '365', color: '#c2410c' },
  locaweb: { badge: 'LW', color: '#be185d' },
  terra: { badge: 'TE', color: '#b45309' },
  uol: { badge: 'UOL', color: '#15803d' },
  icloud: { badge: 'iC', color: '#475569' },
  yahoo: { badge: 'YA', color: '#7e22ce' },
  aol: { badge: 'AOL', color: '#0e7490' },
};

/** O id é de um provedor principal (que tem selo nesta lista)? */
export const isMainProviderId = (id?: string | null): id is MainProviderId =>
  !!id && Object.prototype.hasOwnProperty.call(MAIN_PROVIDER_BADGES, id);
