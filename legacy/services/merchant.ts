import { sql } from "drizzle-orm";
import { database } from "@/database";
import {
  checkMember,
  checkMerchant,
  rows,
  fail,
  merchantWrite,
  emit,
  memberRead,
  checkOrgMember,
  checkStoreMember,
  storeAccessPredicate,
  syncTeamMemberCount,
} from "@/services/helper";
import type { Actor } from "@/types/auth";
import type {
  merchantInput,
  memberInput,
  storeInput,
  pageInput,
} from "@/schemas/commerce";
import type { z } from "@gorth-com/structure/cores/zod";
export async function createMerchant(
  actor: Actor,
  p: z.infer<typeof merchantInput>,
) {
  return database.transaction(async (tx) => {
    const [m] = await rows(
      sql`INSERT INTO commerce.organization(owner_user_id,name,currency,business_kind) VALUES(${actor.id}::uuid,${p.name},${p.currency},${p.businessKind ?? (actor.application === "restaurant" ? "restaurant" : "retail")}) RETURNING *`,
      tx,
    );
    await tx.execute(
      sql`INSERT INTO commerce.member(organization_id,user_id,role) VALUES(${m!.id}::uuid,${actor.id}::uuid,'owner')`,
    );
    return m;
  });
}
export async function listMerchant(actor: Actor) {
  return rows(
    sql`SELECT m.*,mb.role FROM commerce.organization m JOIN commerce.member mb ON mb.organization_id=m.id JOIN commerce."user" u ON u.id=mb.user_id AND u.status='active' WHERE mb.user_id=${actor.id}::uuid ORDER BY m.created_at,m.id LIMIT 100`,
  );
}
export async function editMerchant(
  a: Actor,
  m: string,
  p: z.infer<typeof merchantInput>,
) {
  return merchantWrite(a, m, [], async (tx) => {
    const old = await checkMerchant(m, tx);
    if (old.currency !== p.currency) fail(409, "merchant_currency_immutable");
    return (
      await rows(
        sql`UPDATE commerce.organization SET name=${p.name},business_kind=${p.businessKind ?? old.business_kind} WHERE id=${m}::uuid RETURNING *`,
        tx,
      )
    )[0];
  });
}
export async function editStore(
  a: Actor,
  m: string,
  id: string,
  p: z.infer<typeof storeInput>,
) {
  return memberRead(a, m, async (tx) => {
    await checkStoreMember(a, m, id, [], tx);
    const r = await rows(
      sql`UPDATE commerce.team SET name=${p.name},code=${p.code},address=${JSON.stringify(p.address)}::jsonb,delivery_fee_minor=${p.deliveryFeeMinor},updated_at=now() WHERE id=${id}::uuid AND organization_id=${m}::uuid RETURNING *`,
      tx,
    );
    if (!r.length) fail(404, "store_not_found");
    return r[0];
  });
}
export async function setMember(
  actor: Actor,
  mid: string,
  p: z.infer<typeof memberInput>,
) {
  return database.transaction(async (tx) => {
    const m = await checkMerchant(mid, tx);
    const caller = await checkMember(actor, mid, [], tx);
    const [old] = await rows<{ role: string }>(
      sql`SELECT role FROM commerce.member WHERE organization_id=${mid}::uuid AND user_id=${p.userId}::uuid FOR UPDATE`,
      tx,
    );
    if (p.userId === m.owner_user_id || p.role === "owner")
      fail(409, "owner_role_immutable");
    if (
      caller.role !== "owner" &&
      (p.role === "admin" || old?.role === "admin")
    )
      fail(403, "owner_required_for_admin_assignment");
    if (![null, "admin", "member"].includes(p.role))
      fail(422, "invalid_org_role");
    const [u] = await rows(
      sql`SELECT id FROM commerce."user" WHERE id=${p.userId}::uuid AND status='active'`,
      tx,
    );
    if (!u) fail(404, "user_not_found");
    if (p.role === null)
      await tx.execute(
        sql`DELETE FROM commerce.member WHERE organization_id=${mid}::uuid AND user_id=${p.userId}::uuid`,
      );
    else
      await tx.execute(
        sql`INSERT INTO commerce.member(organization_id,user_id,role) VALUES(${mid}::uuid,${p.userId}::uuid,${p.role}) ON CONFLICT(organization_id,user_id) DO UPDATE SET role=EXCLUDED.role`,
      );
    if (p.role === "admin")
      await tx.execute(
        sql`DELETE FROM commerce.team_member WHERE organization_id=${mid}::uuid AND user_id=${p.userId}::uuid`,
      );
    await syncTeamMemberCount(mid, tx);
    await emit(tx, mid, "commerce.member.changed", p.userId);
    return { saved: true };
  });
}
export async function listMember(actor: Actor, mid: string) {
  return merchantWrite(actor, mid, ["viewer"], (tx) =>
    rows(
      sql`SELECT mb.id,mb.organization_id,mb.user_id,mb.role,mb.created_at,u.name,u.email FROM commerce.member mb JOIN commerce."user" u ON u.id=mb.user_id WHERE mb.organization_id=${mid}::uuid ORDER BY mb.user_id LIMIT 100`,
      tx,
    ),
  );
}
export async function createStore(
  actor: Actor,
  mid: string,
  p: z.infer<typeof storeInput>,
) {
  return merchantWrite(
    actor,
    mid,
    [],
    async (tx) =>
      (
        await rows(
          sql`INSERT INTO commerce.team(organization_id,name,code,address,delivery_fee_minor) VALUES(${mid}::uuid,${p.name},${p.code},${JSON.stringify(p.address)}::jsonb,${p.deliveryFeeMinor}) RETURNING *`,
          tx,
        )
      )[0],
  );
}
export async function listStore(
  actor: Actor,
  mid: string,
  p: z.infer<typeof pageInput>,
) {
  return database.transaction(async (tx) => {
    await checkOrgMember(actor, mid, tx);
    return rows(
      sql`SELECT s.id,s.name,s.code,s.address,s.delivery_fee_minor,s.active FROM commerce.team s WHERE s.organization_id=${mid}::uuid AND s.active AND ${storeAccessPredicate(actor, sql`s.organization_id`, sql`s.id`)} AND s.name ILIKE ${"%" + p.q + "%"} ORDER BY s.id LIMIT ${p.limit} OFFSET ${p.offset}`,
      tx,
    );
  });
}
