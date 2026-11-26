import { sql } from "drizzle-orm";
import { database } from "@/database";
import {
  rows,
  checkStoreMember,
  checkOrgMember,
  checkStore,
  fail,
  emit,
  syncTeamMemberCount,
} from "@/services/helper";
import { storeCapabilities } from "@/schemas/membership";
import type { storeMemberInput, storeAccessQuery } from "@/schemas/membership";
import type { pageInput } from "@/schemas/commerce";
import type { z } from "@gorth-com/structure/cores/zod";
import type { Actor } from "@/types/auth";
export async function getStoreAccess(
  a: Actor,
  orgId: string,
  storeId: string,
  permission: z.infer<typeof storeAccessQuery>["permission"],
) {
  return database.transaction((tx) =>
    checkStoreMember(a, orgId, storeId, storeCapabilities[permission], tx),
  );
}
export async function listStoreMembers(
  a: Actor,
  orgId: string,
  storeId: string,
  p: z.infer<typeof pageInput>,
) {
  return database.transaction(async (tx) => {
    await checkStoreMember(a, orgId, storeId, [], tx);
    const from = sql`FROM commerce.team_member sm JOIN commerce."user" u ON u.id=sm.user_id WHERE sm.organization_id=${orgId}::uuid AND sm.team_id=${storeId}::uuid AND (u.name ILIKE ${"%" + p.q + "%"} OR u.email ILIKE ${"%" + p.q + "%"})`;
    const data = await rows(
      sql`SELECT sm.id,sm.organization_id,sm.team_id,sm.user_id,sm.role,sm.created_at,u.name,u.email ${from} ORDER BY u.name,sm.user_id LIMIT ${p.limit} OFFSET ${p.offset}`,
      tx,
    );
    const [count] = await rows<{ total: number }>(
      sql`SELECT count(*)::int total ${from}`,
      tx,
    );
    return {
      data,
      pagination: {
        total: count!.total,
        limit: p.limit,
        offset: p.offset,
        hasMore: p.offset + data.length < count!.total,
      },
    };
  });
}
export async function setStoreMember(
  a: Actor,
  orgId: string,
  storeId: string,
  p: z.infer<typeof storeMemberInput>,
) {
  return database.transaction(async (tx) => {
    const caller = await checkStoreMember(a, orgId, storeId, [], tx);
    await checkStore(storeId, orgId, tx);
    const [target] = await rows<{ role: string }>(
      sql`SELECT om.role FROM commerce.member om JOIN commerce."user" u ON u.id=om.user_id WHERE om.organization_id=${orgId}::uuid AND om.user_id=${p.userId}::uuid AND u.status='active' FOR UPDATE OF om`,
      tx,
    );
    if (!target) fail(404, "org_member_not_found");
    if (target.role !== "member")
      fail(409, "org_admin_requires_no_store_assignment");
    const [old] = await rows<{ role: string }>(
      sql`SELECT role FROM commerce.team_member WHERE organization_id=${orgId}::uuid AND team_id=${storeId}::uuid AND user_id=${p.userId}::uuid FOR UPDATE`,
      tx,
    );
    if (
      caller.orgRole === "member" &&
      (p.userId === a.id || p.role === "manager" || old?.role === "manager")
    )
      fail(403, "org_admin_required_for_manager_assignment");
    if (p.role === null)
      await tx.execute(
        sql`DELETE FROM commerce.team_member WHERE organization_id=${orgId}::uuid AND team_id=${storeId}::uuid AND user_id=${p.userId}::uuid`,
      );
    else
      await tx.execute(
        sql`INSERT INTO commerce.team_member(organization_id,team_id,user_id,role) VALUES(${orgId}::uuid,${storeId}::uuid,${p.userId}::uuid,${p.role}) ON CONFLICT(team_id,user_id) DO UPDATE SET role=EXCLUDED.role`,
      );
    await syncTeamMemberCount(orgId, tx);
    await emit(tx, orgId, "commerce.store.member.changed", p.userId, {
      storeId,
      role: p.role,
    });
    return { saved: true };
  });
}
