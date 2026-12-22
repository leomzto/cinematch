## Update Notes — v1.8.95

### Correções Críticas
- **Backend / Vercel Serverless (`AddonStreamService`):** Adicionado `@Inject(forwardRef(() => AddonManagerService))` para resolver dependência circular bidirecional entre `AddonManagerService` e `AddonStreamService`, corrigindo o erro `HTTP 500` na inicialização da API em produção (Web, Mobile e TVs).
- **App Padrão & TV+ (`web/src/lib/api.ts`):** `parseErrorResponse` agora detecta e sanitiza respostas HTML (`text/html` / `<!DOCTYPE html>`) exibindo mensagem amigável ao usuário em vez de despejar código HTML bruto na interface.

### Melhorias Nativas (Smart TVs)
- **Android TV (`MainActivity.java`):** `onTrimMemory` agora notifica o WebView com o evento `claquet:tv-low-memory` no flavor `tv` para liberação preventiva de memória.
- **Samsung Tizen & LG webOS (`native-tv-adapters.ts`):** Ao ocultar/suspender o app (`visibilitychange` / `webkitvisibilitychange`), pausa vídeos em reprodução além de disparar `claquet:tv-flush-progress`.

### Arquivos Disponíveis
- `Claquet-v1.8.95-Android-Mobile.apk` (Android Mobile)
- `Claquet-TV-v1.8.95-AndroidTV.apk` (Android TV)
- `Claquet-TV-v1.8.95-LG-webOS.ipk` (LG webOS)
- `Claquet-TV-v1.8.95-Samsung-Tizen.wgt` (Samsung Tizen)
