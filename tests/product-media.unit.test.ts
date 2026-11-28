import {it,expect,vi,afterEach} from "vitest";
vi.mock("@/modules/structure/sso-directory", () => ({
  getServiceOrigin: async (key: string) => {
    const origins: Record<string, string> = {"media":"https://media.fixture.test"};
    if (!origins[key]) throw new Error("Unregistered fixture service");
    return origins[key];
  },
  getApplicationOrigin: async (key: string) => {
    const origins: Record<string, string> = {"media":"https://media.fixture.test"};
    if (!origins[key]) throw new Error("Unregistered fixture application");
    return origins[key];
  },
}));
vi.mock("@/utils/environment",()=>({mediaUrl:"https://media.fixture.test",nodeEnv:"production"}));
vi.mock("@/database",()=>({database:{}}));
import { rawVerifyProductImages } from "@/services/product-media"
const actor={id:crypto.randomUUID(),subject:"fixture",application:"restaurant"};
const id=crypto.randomUUID(),asset=crypto.randomUUID();
afterEach(()=>vi.unstubAllGlobals());
it("does not require Media for existing products without images",async()=>{const fetch=vi.fn();vi.stubGlobal("fetch",fetch);await rawVerifyProductImages(actor,{id,mediaAssetIds:[]},"");expect(fetch).not.toHaveBeenCalled();});
it("queries only ready public images owned by the caller and bound to this product",async()=>{const fetch=vi.fn().mockResolvedValue(Response.json({data:[{id:asset}]}));vi.stubGlobal("fetch",fetch);await rawVerifyProductImages(actor,{id,mediaAssetIds:[asset]},"server-token");const [url,options]=fetch.mock.calls[0]!;const u=new URL(String(url));expect(u.origin).toBe("https://media.fixture.test");expect(Object.fromEntries(u.searchParams)).toMatchObject({owner:"me",resourceType:"restaurant-product",resourceId:id,status:"ready",visibility:"public",type:"image"});expect(options.headers.Authorization).toBe("Bearer server-token");expect(options.redirect).toBe("error");});
it("rejects an asset missing from the scoped Media response",async()=>{vi.stubGlobal("fetch",vi.fn().mockResolvedValue(Response.json({data:[]})));await expect(rawVerifyProductImages(actor,{id,mediaAssetIds:[asset]},"server-token")).rejects.toMatchObject({status:422});});
it("fails closed when Media cannot verify ownership",async()=>{vi.stubGlobal("fetch",vi.fn().mockRejectedValue(Error("offline")));await expect(rawVerifyProductImages(actor,{id,mediaAssetIds:[asset]},"server-token")).rejects.toMatchObject({status:503});});
