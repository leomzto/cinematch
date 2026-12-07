import type {
  CineStreamNativeAddonHandler,
  StremioManifest,
} from '@cinematch/cinestream-addon-types';

/**
 * Define um add-on nativo compatível com o CineStream Add-on Platform.
 * Mantém o contrato compatível com manifestos Stremio sem acoplamento a forks externos.
 */
export function defineCineStreamAddon(
  handler: CineStreamNativeAddonHandler,
): CineStreamNativeAddonHandler {
  const issues = validateManifestShape(handler.manifest);
  if (issues.length > 0) {
    throw new Error(`Manifesto CineStream Add-on inválido: ${issues.join('; ')}`);
  }
  return handler;
}

export function validateManifestShape(manifest: StremioManifest): string[] {
  const errors: string[] = [];
  if (!manifest || typeof manifest !== 'object') {
    return ['manifesto deve ser um objeto JSON'];
  }
  if (!manifest.id || typeof manifest.id !== 'string' || manifest.id.trim().length < 3) {
    errors.push('campo "id" obrigatório');
  }
  if (!manifest.name || typeof manifest.name !== 'string') {
    errors.push('campo "name" obrigatório');
  }
  if (!manifest.version || typeof manifest.version !== 'string') {
    errors.push('campo "version" obrigatório');
  }
  if (!Array.isArray(manifest.types) || manifest.types.length === 0) {
    errors.push('campo "types" deve listar ao menos um tipo');
  }
  if (!Array.isArray(manifest.resources)) {
    errors.push('campo "resources" deve ser um array');
  }
  if (!Array.isArray(manifest.catalogs)) {
    errors.push('campo "catalogs" deve ser um array');
  }
  return errors;
}

export type { CineStreamNativeAddonHandler, StremioManifest };
