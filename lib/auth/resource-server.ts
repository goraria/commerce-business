import { createResourceServerChallenge } from "@better-auth/oauth-provider";
import { oauthProviderResourceClient } from "@better-auth/oauth-provider/resource-client";
import {
  createResourceServerProtocol as createProtocol,
  type ResourceServerSdk,
} from "@gorth-com/structure/modules/auth/server/resource-server";

const resourceClient = oauthProviderResourceClient().getActions();
export const resourceServerSdk: ResourceServerSdk = {
  createChallenge: createResourceServerChallenge,
  getMetadata: (input, options) => resourceClient.getProtectedResourceMetadata(input, options),
};

export {
  readBearerResourceRequest,
  verifyBearerResourceRequest,
} from "@gorth-com/structure/modules/auth/server/resource-server";

export function createResourceServerProtocol(
  authUrl: string | undefined,
  audience: () => Promise<string>,
  scopes?: string[]
) {
  return createProtocol(resourceServerSdk, authUrl, audience, scopes);
}
