## Update Notes — v1.8.102

### Novidades
- **Diário (`/historico`):** Vínculo de título na criação de entrada do diário agora usa autocomplete por nome (`getSearchSuggestions`) em vez de ID numérico manual.
- **Claquet TV+ (`TVProfileView`):** Sorteio TV+ ganhou modal D-Pad com filtros de **Formato** (Todos/Filmes/Séries) e **Classificação Indicativa** (Qualquer/12+/16+).

### Correções
- **Biblioteca (`/biblioteca`):** Busca cross-tab agora pagina até 500 itens por aba, evitando truncamento em bibliotecas maiores que 100 títulos.
- **Smart TVs (`native-tv-adapters.ts` & `MainActivity.java`):**
  - Tizen/webOS: evento `lowmemory` limpa fontes de `<video>` pausados para liberar memória.
  - Android: `onLowMemory()` encaminha para `onTrimMemory(TRIM_MEMORY_RUNNING_CRITICAL)`.

### Arquivos Disponíveis
- `Claquet-v1.8.102-Android-Mobile.apk` (Android Mobile)
- `Claquet-TV-v1.8.102-AndroidTV.apk` (Android TV)
- `Claquet-TV-v1.8.102-LG-webOS.ipk` (LG webOS)
- `Claquet-TV-v1.8.102-Samsung-Tizen.wgt` (Samsung Tizen)
