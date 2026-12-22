## Update Notes — v1.8.101

### Novidades
- **App Padrão (`PosterCard`):** Títulos provenientes de listagens externas com `id <= 0` agora são sincronizados sob demanda via TMDB ao clicar, abrindo diretamente a ficha `/conteudo/[id]`.

### Correções
- **Claquet TV+ (`TVSearchView` & `TVTitleDetailModal`):**
  - `TVSearchView`: filtro de áudio `PT-BR` agora envia parâmetro `language=pt` real para `/search`.
  - `TVTitleDetailModal`: lista de coleções manuais envolvida em `data-tv-nav-row="detail-collections"` e `data-tv-nav-wrap="true"` para navegação D-Pad por linha garantida.
- **Smart TVs (`native-tv-adapters.ts` & `MainActivity.java`):**
  - Tizen/webOS: restauração de foco em `visibilitychange` agendada via `requestAnimationFrame`.
  - Android: `NativeAppBridge` expõe `@JavascriptInterface isTv()`.

### Arquivos Disponíveis
- `Claquet-v1.8.101-Android-Mobile.apk` (Android Mobile)
- `Claquet-TV-v1.8.101-AndroidTV.apk` (Android TV)
- `Claquet-TV-v1.8.101-LG-webOS.ipk` (LG webOS)
- `Claquet-TV-v1.8.101-Samsung-Tizen.wgt` (Samsung Tizen)
