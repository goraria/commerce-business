import {getRouterParam} from "nitro/h3";
import {uuid,pageInput} from "@/schemas/commerce";
import {loyaltyProgramInput,loyaltyRedeemInput,loyaltyRewardInput} from "@/schemas/loyalty";
import {getLoyaltyProgram as getLoyaltyProgramServices,saveLoyaltyProgram as saveLoyaltyProgramServices,getMyLoyalty as getMyLoyaltyServices,redeemLoyalty as redeemLoyaltyServices,listLoyaltyMembers as listLoyaltyMembersServices,listLoyaltyRewards as listLoyaltyRewardsServices,fulfillLoyalty as fulfillLoyaltyServices} from "@/services/loyalty";
import type {AppEvent} from "@/types/auth";
const merchant=(e:AppEvent)=>uuid.parse(getRouterParam(e,"merchantId"));
export async function getLoyaltyProgram(e:AppEvent){return Response.json({data:await getLoyaltyProgramServices(e.context.actor!,merchant(e))});}
export async function saveLoyaltyProgram(e:AppEvent){return Response.json({data:await saveLoyaltyProgramServices(e.context.actor!,merchant(e),loyaltyProgramInput.parse(await e.req.json()))});}
export async function getMyLoyalty(e:AppEvent){return Response.json({data:await getMyLoyaltyServices(e.context.actor!,merchant(e))});}
export async function redeemLoyalty(e:AppEvent){return Response.json({data:await redeemLoyaltyServices(e.context.actor!,merchant(e),loyaltyRedeemInput.parse(await e.req.json()).idempotencyKey)});}
export async function listLoyaltyMembers(e:AppEvent){return Response.json(await listLoyaltyMembersServices(e.context.actor!,merchant(e),pageInput.parse(Object.fromEntries(new URL(e.req.url).searchParams))));}
export async function listLoyaltyRewards(e:AppEvent){return Response.json(await listLoyaltyRewardsServices(e.context.actor!,merchant(e),pageInput.parse(Object.fromEntries(new URL(e.req.url).searchParams))));}
export async function fulfillLoyalty(e:AppEvent){return Response.json({data:await fulfillLoyaltyServices(e.context.actor!,merchant(e),uuid.parse(getRouterParam(e,"id")),loyaltyRewardInput.parse(await e.req.json()))});}

