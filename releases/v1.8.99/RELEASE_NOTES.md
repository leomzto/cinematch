## Update Notes — v1.8.99

### Novidades
- **Watchlist (`/watchlist`):** Adicionado botão "Desfazer" após remover um título da Watchlist, permitindo restauração imediata com 1 clique.

### Correções
- **App Padrão (`/watchlist` & `QuickActionsSheet`):**
  - `/watchlist`: botão "Carregar mais" protegido com `typeTab !== 'ALERTS'` para não aparecer na aba Alertas.
  - `QuickActionsSheet`: consulta pertencimento real de coleções via `getCollectionDetail` (sem depender apenas dos 4 pôsteres de prévia) e exige confirmação antes de remover título assistido no modo `trends`.
- **Claquet TV+ (`TVPlayerOverlay`):** Inicializa `selectedInternalAudioIndex` com a faixa de áudio ativa retornada por `player.getCurrentTrackFor('audio')` ao carregar streams DASH.
- **Smart TVs (`native-tv-adapters.ts` & `MainActivity.java`):**
  - LG webOS: listener `webOSRelaunch` restaura foco espacial e notifica `claquet:tv-visible`.
  - Android TV: `onResume()` sincroniza `webView.onResume()` no flavor `tv`.

### Arquivos Disponíveis
- `Claquet-v1.8.99-Android-Mobile.apk` (Android Mobile)
- `Claquet-TV-v1.8.99-AndroidTV.apk` (Android TV)
- `Claquet-TV-v1.8.99-LG-webOS.ipk` (LG webOS)
- `Claquet-TV-v1.8.99-Samsung-Tizen.wgt` (Samsung Tizen)
