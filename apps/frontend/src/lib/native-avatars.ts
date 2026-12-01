export interface NativeAvatarOption {
  id: string;
  label: string;
  category: string;
  url: string;
}

export const NATIVE_AVATARS: ReadonlyArray<NativeAvatarOption> = [
  { id: 'clapperboard', label: 'Claquete Noir', category: 'Produção', url: '/avatars/clapperboard.svg' },
  { id: 'popcorn-king', label: 'Pipoca Dourada', category: 'Cinema', url: '/avatars/popcorn-king.svg' },
  { id: 'film-reel', label: 'Rolo 35mm', category: 'Clássico', url: '/avatars/film-reel.svg' },
  { id: 'projector-beam', label: 'Projetor Vintage', category: 'Clássico', url: '/avatars/projector-beam.svg' },
  { id: 'neon-director', label: 'Diretor Neon', category: 'Cyberpunk', url: '/avatars/neon-director.svg' },
  { id: 'scifi-visor', label: 'Visor Sci-Fi', category: 'Cyberpunk', url: '/avatars/scifi-visor.svg' },
  { id: 'noir-detective', label: 'Detetive Noir', category: 'Suspense', url: '/avatars/noir-detective.svg' },
  { id: 'space-astronaut', label: 'Viajante Espacial', category: 'Sci-Fi', url: '/avatars/space-astronaut.svg' },
  { id: 'retro-vhs', label: 'VHS Retrô', category: 'Anos 80', url: '/avatars/retro-vhs.svg' },
  { id: 'cinema-glasses-3d', label: 'Óculos 3D Pop', category: 'Cultura Pop', url: '/avatars/cinema-glasses-3d.svg' },
  { id: 'golden-ticket', label: 'Ingresso VIP', category: 'Estreia', url: '/avatars/golden-ticket.svg' },
  { id: 'anime-star', label: 'Estrela Mecha', category: 'Animação', url: '/avatars/anime-star.svg' },
];
