export interface CompressImageOptions {
  maxWidth: number;
  maxHeight: number;
  quality?: number;
}

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
]);

const MAX_INPUT_BYTES = 8 * 1024 * 1024;

/**
 * Validates, resizes, and compresses an image File in the browser into a
 * lightweight data URL ready for preview and PostgreSQL persistence.
 */
export async function compressImageFile(
  file: File,
  options: CompressImageOptions,
): Promise<string> {
  if (!ALLOWED_IMAGE_MIME_TYPES.has(file.type)) {
    throw new Error('Formato não suportado. Envie uma imagem PNG, JPG ou WebP.');
  }
  if (file.size > MAX_INPUT_BYTES) {
    throw new Error('A imagem selecionada excede 8 MB.');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Não foi possível ler o arquivo de imagem.'));
      }
    };
    reader.onerror = () => reject(new Error('Erro ao ler o arquivo de imagem.'));
    reader.readAsDataURL(file);
  });

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return rawDataUrl;
  }

  return new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const ratio = Math.min(
        1,
        options.maxWidth / Math.max(1, img.width),
        options.maxHeight / Math.max(1, img.height),
      );
      const targetWidth = Math.max(1, Math.round(img.width * ratio));
      const targetHeight = Math.max(1, Math.round(img.height * ratio));

      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(rawDataUrl);
        return;
      }

      ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
      const quality = options.quality ?? 0.82;
      const output = canvas.toDataURL('image/webp', quality);
      resolve(output.startsWith('data:image/webp') ? output : canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => reject(new Error('Não foi possível carregar a imagem selecionada.'));
    img.src = rawDataUrl;
  });
}
