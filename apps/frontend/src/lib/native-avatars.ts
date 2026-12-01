export type NativeAvatarStyle = 'croodles-neutral' | 'notionists-neutral' | 'lorelei-neutral';

export interface NativeAvatarOption {
  id: string;
  label: string;
  style: NativeAvatarStyle;
  category: string;
  url: string;
}

export const NATIVE_AVATARS: ReadonlyArray<NativeAvatarOption> = [
  // Croodles Neutral
  {
    id: 'croodles-cinefilo',
    label: 'Cinéfilo Traço',
    style: 'croodles-neutral',
    category: 'Croodles',
    url: '/avatars/croodles-cinefilo.svg',
  },
  {
    id: 'croodles-pipoca',
    label: 'Sessão Pipoca',
    style: 'croodles-neutral',
    category: 'Croodles',
    url: '/avatars/croodles-pipoca.svg',
  },
  {
    id: 'croodles-estreia',
    label: 'Noite de Estreia',
    style: 'croodles-neutral',
    category: 'Croodles',
    url: '/avatars/croodles-estreia.svg',
  },
  {
    id: 'croodles-diretor',
    label: 'Olhar Diretor',
    style: 'croodles-neutral',
    category: 'Croodles',
    url: '/avatars/croodles-diretor.svg',
  },

  // Notionists Neutral
  {
    id: 'notionists-noir',
    label: 'Noir Editorial',
    style: 'notionists-neutral',
    category: 'Notionists',
    url: '/avatars/notionists-noir.svg',
  },
  {
    id: 'notionists-oscar',
    label: 'Crítico VIP',
    style: 'notionists-neutral',
    category: 'Notionists',
    url: '/avatars/notionists-oscar.svg',
  },
  {
    id: 'notionists-roteiro',
    label: 'Roteirista',
    style: 'notionists-neutral',
    category: 'Notionists',
    url: '/avatars/notionists-roteiro.svg',
  },
  {
    id: 'notionists-claquete',
    label: 'Claquete Studio',
    style: 'notionists-neutral',
    category: 'Notionists',
    url: '/avatars/notionists-claquete.svg',
  },

  // Lorelei Neutral
  {
    id: 'lorelei-luna',
    label: 'Luna Indie',
    style: 'lorelei-neutral',
    category: 'Lorelei',
    url: '/avatars/lorelei-luna.svg',
  },
  {
    id: 'lorelei-aurora',
    label: 'Aurora Sci-Fi',
    style: 'lorelei-neutral',
    category: 'Lorelei',
    url: '/avatars/lorelei-aurora.svg',
  },
  {
    id: 'lorelei-stella',
    label: 'Stella Clássica',
    style: 'lorelei-neutral',
    category: 'Lorelei',
    url: '/avatars/lorelei-stella.svg',
  },
  {
    id: 'lorelei-orion',
    label: 'Orion Noir',
    style: 'lorelei-neutral',
    category: 'Lorelei',
    url: '/avatars/lorelei-orion.svg',
  },
];

export const DEFAULT_LEGACY_AVATAR_FALLBACK = '/avatars/notionists-noir.svg';

export const LEGACY_AVATAR_URLS = new Set<string>([
  '/avatars/clapperboard.svg',
  '/avatars/popcorn-king.svg',
  '/avatars/film-reel.svg',
  '/avatars/projector-beam.svg',
  '/avatars/neon-director.svg',
  '/avatars/scifi-visor.svg',
  '/avatars/noir-detective.svg',
  '/avatars/space-astronaut.svg',
  '/avatars/retro-vhs.svg',
  '/avatars/cinema-glasses-3d.svg',
  '/avatars/golden-ticket.svg',
  '/avatars/anime-star.svg',
]);

export function resolveAvatarUrl(avatarUrl?: string | null): string | null {
  if (!avatarUrl) return null;
  if (LEGACY_AVATAR_URLS.has(avatarUrl)) {
    return DEFAULT_LEGACY_AVATAR_FALLBACK;
  }
  return avatarUrl;
}
