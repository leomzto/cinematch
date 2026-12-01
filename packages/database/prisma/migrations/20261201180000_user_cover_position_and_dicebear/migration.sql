ALTER TABLE "User" ADD COLUMN "coverPositionX" INTEGER NOT NULL DEFAULT 50;
ALTER TABLE "User" ADD COLUMN "coverPositionY" INTEGER NOT NULL DEFAULT 50;

UPDATE "User"
SET "avatarUrl" = '/avatars/notionists-noir.svg'
WHERE "avatarUrl" IN (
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
  '/avatars/anime-star.svg'
);
