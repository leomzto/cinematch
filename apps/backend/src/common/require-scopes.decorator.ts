import { SetMetadata } from '@nestjs/common';

export const REQUIRED_SCOPES_KEY = 'cinematch:required_scopes';
export const REQUIRED_PERMISSIONS_KEY = 'cinematch:required_permissions';

export const RequireScopes = (...scopes: string[]) =>
  SetMetadata(REQUIRED_SCOPES_KEY, scopes);

export const RequirePermissions = (...permissions: string[]) =>
  SetMetadata(REQUIRED_PERMISSIONS_KEY, permissions);
