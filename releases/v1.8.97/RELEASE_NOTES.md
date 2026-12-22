## Update Notes — v1.8.97

### Novidades
- **Claquet TV+ (`TVPlayerOverlay`):** Background probing automático (`probeStreamSource`) para fontes alternativas no drawer de Fontes, sinalizando fontes indisponíveis em tempo real e unificando o cabeçalho "Faixas de Áudio" para HLS e áudio nativo.

### Correções
- **App Padrão (`/busca`, `/calendario`, `/historico`):**
  - `/busca`: observa `effectiveSearchParams.toString()` para re-hidratar filtros (`genreIds`, `type`, `page`) em navegações internas via URL.
  - `/calendario`: feedback visual (`opacity-60`) durante recarregamento de filtros/período.
  - `/historico`: substitui `window.confirm` na exclusão do diário por `<Modal>` acessível.
- **Smart TVs (`MainActivity.java` & `native-tv-adapters.ts`):**
  - Android TV: `onStop()` dispara `claquet:tv-flush-progress` garantindo salvamento do progresso ao sair do app para o launcher.
  - Samsung Tizen: registra tecla `Exit` no `tvinputdevice`.

### Arquivos Disponíveis
- `Claquet-v1.8.97-Android-Mobile.apk` (Android Mobile)
- `Claquet-TV-v1.8.97-AndroidTV.apk` (Android TV)
- `Claquet-TV-v1.8.97-LG-webOS.ipk` (LG webOS)
- `Claquet-TV-v1.8.97-Samsung-Tizen.wgt` (Samsung Tizen)
