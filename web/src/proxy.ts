import { clerkMiddleware } from '@clerk/nextjs/server';

export const proxy = clerkMiddleware();

export default proxy;

export const config = {
  matcher: [
    /*
     * Executa o middleware do Clerk em todas as rotas de aplicação,
     * ignorando estáticos do Next.js e o proxy de API /api/v1/* (rewrites para o NestJS).
     */
    '/((?!_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt|manifest.webmanifest|sw.js|offline.html|icons/|avatars/|tv/|tv-app\\.html|\\.well-known/|api/v1|api/(?:tmdb-image|app-version)).*)',
  ],
};
