## Update Notes — v1.8.96

### Novidades
- **Tendências (`/tendencias`):** Adicionado botão "Ver mais títulos" para expandir até 48 itens por seção e indicador visual de carregamento durante a troca de filtros.
- **Claquet TV+ (`TVPlayerOverlay`):** Suporte a inspeção e troca de faixas de áudio nativas (`video.audioTracks`) em streams MP4 / HLS nativo no drawer de Fontes.

### Correções
- **App Padrão (`/busca` & `QuickActionsSheet`):**
  - `/busca`: autocomplete agora aplica `role="option"`, `aria-selected`, `aria-activedescendant`, destaque visual no item focado e navegação via `router.push` no `Enter`.
  - `QuickActionsSheet`: adicionado focus trap de teclado (`Tab` / `Shift+Tab`) dentro do dialog modal.
- **Smart TVs (`native-tv-adapters.ts` & `tv.css`):** Detecção automática de hardware limitado (`hardwareConcurrency <= 2` ou `deviceMemory <= 2`) em TVs Tizen/webOS ativando `data-tv-low-spec="true"` para remover `backdrop-filter` pesado e acelerar transições D-Pad.

### Arquivos Disponíveis
- `Claquet-v1.8.96-Android-Mobile.apk` (Android Mobile)
- `Claquet-TV-v1.8.96-AndroidTV.apk` (Android TV)
- `Claquet-TV-v1.8.96-LG-webOS.ipk` (LG webOS)
- `Claquet-TV-v1.8.96-Samsung-Tizen.wgt` (Samsung Tizen)
