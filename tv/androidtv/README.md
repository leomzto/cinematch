# Claquet Android TV

O projeto nativo Android TV vive em `mobile/android` utilizando o flavor `tv` (`applicationId`: `br.com.claquet.tv`).

Os assets web empacotados do app `/tv` consumidos pelo build Android TV são gerados via `npm run build:tv` (executando `scripts/build-tv-bundle.mjs` com `tv/core/vite.config.ts`) e copiados para:

`mobile/android/app/src/tv/assets/public`
