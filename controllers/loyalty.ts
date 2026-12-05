import {uuid,pageInput} from "@/schemas/commerce";
import {loyaltyProgramInput,loyaltyRedeemInput,loyaltyRewardInput} from "@/schemas/loyalty";
import {rawGetLoyaltyProgram as getLoyaltyProgramServices,rawSaveLoyaltyProgram as saveLoyaltyProgramServices,rawGetMyLoyalty as getMyLoyaltyServices,rawRedeemLoyalty as redeemLoyaltyServices,rawListLoyaltyMembers as listLoyaltyMembersServices,rawListLoyaltyRewards as listLoyaltyRewardsServices,rawFulfillLoyalty as fulfillLoyaltyServices} from "@/models/loyalty-program";
import type { Event } from "@/modules/utils/interface";
const merchant=(e:Event)=>uuid.parse(e.req.param("merchantId"));
export async function actGetLoyaltyProgram(e:Event){return e.json({data:await getLoyaltyProgramServices(e.get("actor")!,merchant(e))});}
export async function actSaveLoyaltyProgram(e:Event){return e.json({data:await saveLoyaltyProgramServices(e.get("actor")!,merchant(e),loyaltyProgramInput.parse(await e.req.json()))});}
export async function actGetMyLoyalty(e:Event){return e.json({data:await getMyLoyaltyServices(e.get("actor")!,merchant(e))});}
export async function actRedeemLoyalty(e:Event){return e.json({data:await redeemLoyaltyServices(e.get("actor")!,merchant(e),loyaltyRedeemInput.parse(await e.req.json()).idempotencyKey)});}
export async function actListLoyaltyMembers(e:Event){return e.json(await listLoyaltyMembersServices(e.get("actor")!,merchant(e),pageInput.parse(Object.fromEntries(new URL(e.req.url).searchParams))));}
export async function actListLoyaltyRewards(e:Event){return e.json(await listLoyaltyRewardsServices(e.get("actor")!,merchant(e),pageInput.parse(Object.fromEntries(new URL(e.req.url).searchParams))));}
export async function actFulfillLoyalty(e:Event){return e.json({data:await fulfillLoyaltyServices(e.get("actor")!,merchant(e),uuid.parse(e.req.param("id")),loyaltyRewardInput.parse(await e.req.json()))});}

