# CineMatch no Android (APK via TWA)

O CineMatch já é um **PWA instalável**. O APK é só uma "casca" (TWA — Trusted Web Activity) que abre o site hospedado na Vercel. Por isso **cada deploy atualiza o app sozinho**, sem gerar APK novo.

## O que já está pronto no repositório
- `apps/frontend/public/manifest.webmanifest` — nome, cores, ícones e atalhos.
- `apps/frontend/public/icons/*.png` — ícones 192, 512, maskable e Apple.
- `apps/frontend/public/sw.js` — service worker: páginas sempre pela rede (nunca ficam velhas), cache só de arquivos com hash em `/_next/static`, API/Clerk/socket nunca interceptados.
- `apps/frontend/public/offline.html` — tela exibida sem internet.
- `apps/frontend/src/components/layout/PwaRegister.tsx` — registra o service worker (somente em produção).
- `apps/frontend/src/proxy.ts` — manifest, `sw.js`, ícones e `/.well-known/` ficam fora do middleware do Clerk.

## Gerar o APK (uma vez)
Pré-requisitos: Node 22, JDK 17 e Android SDK (o Bubblewrap oferece instalar).

```powershell
npm i -g @bubblewrap/cli
mkdir cinematch-android; cd cinematch-android
bubblewrap init --manifest=https://SEU-DOMINIO/manifest.webmanifest
bubblewrap build
```

O `init` pergunta o pacote (ex.: `br.com.cinematch.app`) e cria a chave de assinatura (`android.keystore`). **Guarde o keystore e a senha em local seguro** — sem eles não é possível publicar atualizações do app na Play Store.

## Digital Asset Links (remove a barra do navegador no app)
1. Pegue o SHA-256 da chave: `bubblewrap fingerprint` (ou `keytool -list -v -keystore android.keystore`).
2. Crie `apps/frontend/public/.well-known/assetlinks.json`:

```json
[
  {
    "relation": ["delegate_permission/common.handle_all_urls"],
    "target": {
      "namespace": "android_app",
      "package_name": "br.com.cinematch.app",
      "sha256_cert_fingerprints": ["AA:BB:...:FF"]
    }
  }
]
```

3. Faça o deploy. Se usar a Play Store, adicione também o fingerprint da chave de assinatura do Play App Signing.

## Quando é preciso gerar um APK novo
Só para mudanças no "casco": ícone, nome, cores da barra, permissões ou troca de domínio. Mudanças de telas e funcionalidades chegam por deploy.

## Pontos de atenção
- **Login (Clerk):** teste login por e-mail e Google no aparelho. O TWA usa o Chrome, então costuma funcionar melhor que um WebView.
- **CineStream:** embeds de terceiros podem se comportar diferente no app. Fontes diretas (HLS/MP4) funcionam no player nativo.
- **Play Store:** exige política de privacidade, classificação etária e conta de desenvolvedor. Distribuir o APK diretamente também funciona.
- **Domínio:** o TWA só funciona em HTTPS no domínio de produção definitivo.
