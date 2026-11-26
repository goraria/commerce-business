import dotenv from "dotenv";
dotenv.config({ path: ".env.local", override: false, quiet: true });
export const nodeEnv = process.env.NODE_ENV;
export const port = process.env.NITRO_PUBLIC_PORT;
export const serviceUrl = process.env.NITRO_PUBLIC_SERVICE_URL;
export const authUrl = process.env.NITRO_PUBLIC_AUTH_URL;
export const mediaUrl = process.env.NITRO_MEDIA_URL;
export const databaseUrl = process.env.DATABASE_URL;
export const pgPoolMax = process.env.PG_POOL_MAX;
export const oauthClientId = process.env.NITRO_OAUTH_CLIENT_ID;
export const oauthClientSecret = process.env.NITRO_OAUTH_CLIENT_SECRET;
export const oauthTokenEndpointAuthMethod =
  process.env.NITRO_OAUTH_TOKEN_ENDPOINT_AUTH_METHOD;
