## Update Notes — v1.8.100

### Novidades
- **Claquet TV+ (`TVTitleDetailModal`):** Adicionado botão e seletor D-Pad **"Coleções"** para adicionar qualquer filme/série diretamente às coleções manuais do usuário dentro do modal de detalhes.
- **Calendário (`/calendario`):** Adicionado gatilho de `QuickActionsSheet` ("Ações rápidas") diretamente nos cards de estreias.

### Correções
- **App Padrão (`QuickActionsSheet` & `/biblioteca`):**
  - `QuickActionsSheet`: renderiza o painel de confirmação de remoção de assistido também dentro de `mode="trends"`, corrigindo a remoção de títulos assistidos em `/tendencias`.
  - `/biblioteca`: busca cross-tab passa a respeitar `selectedProviderIds` em todas as abas consultadas.
- **Smart TVs (`native-tv-adapters.ts`):** Normalização de `keyCode === 461` (`GoBack` LG webOS) disparando `claquet:tv-back`.

### Arquivos Disponíveis
- `Claquet-v1.8.100-Android-Mobile.apk` (Android Mobile)
- `Claquet-TV-v1.8.100-AndroidTV.apk` (Android TV)
- `Claquet-TV-v1.8.100-LG-webOS.ipk` (LG webOS)
- `Claquet-TV-v1.8.100-Samsung-Tizen.wgt` (Samsung Tizen)
