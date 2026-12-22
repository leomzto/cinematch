## Update Notes — v1.8.98

### Novidades
- **Claquet TV+ (`TVPlayerOverlay`):** Adicionado suporte completo a streams DASH (`.mpd` via `dashjs`) com inspeção e troca de faixas de áudio internas, além de auto-fallback inteligente pulando fontes marcadas como indisponíveis pelo `probeStreamSource`.

### Correções
- **App Padrão (`/watchlist`, `/coop/[code]`, `/colecoes/[id]`, `/descoberta`, `/conteudo/[id]`, `/perfil`):**
  - `/watchlist`: botão "Carregar mais" movido para fora do ternário `LIST`/`GRID`, funcionando em ambos os modos.
  - `/coop/[code]`: adicionada região `aria-live="polite"` no card ativo de votação.
  - `/colecoes/[id]`: confirmação via `<Modal>` antes de rotacionar link público já ativo.
  - `/descoberta` e `/conteudo/[id]`: skeletons estruturais no carregamento inicial.
  - `/perfil`: `useEffect` de `editProfileOpen` com dependências completas sem `eslint-disable`.
- **Smart TVs (`native-tv-adapters.ts` & `MainActivity.java`):**
  - Samsung Tizen: tecla `Exit` (`10182`) encerra a aplicação nativamente.
  - Android TV: `onStop()` pausa o WebView quando `isFinishing()` evitando áudio residual ao sair.

### Arquivos Disponíveis
- `Claquet-v1.8.98-Android-Mobile.apk` (Android Mobile)
- `Claquet-TV-v1.8.98-AndroidTV.apk` (Android TV)
- `Claquet-TV-v1.8.98-LG-webOS.ipk` (LG webOS)
- `Claquet-TV-v1.8.98-Samsung-Tizen.wgt` (Samsung Tizen)
