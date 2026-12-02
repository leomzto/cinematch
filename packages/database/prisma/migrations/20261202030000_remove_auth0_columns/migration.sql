-- Remove colunas legadas do Auth0 após conclusão e validação da migração definitiva para o Clerk.
DROP INDEX IF EXISTS "User_auth0Sub_key";
ALTER TABLE "User" DROP COLUMN IF EXISTS "auth0Sub";

DROP INDEX IF EXISTS "UserAuthIdentity_auth0Sub_key";
ALTER TABLE "UserAuthIdentity" DROP COLUMN IF EXISTS "auth0Sub";
