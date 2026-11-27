import { sql } from "drizzle-orm";
import { database, type Executor } from "@/database";
import { rawRows, rawMerchantCommand } from "@/models/index"
import { rawRequireMerchantProfileById } from "@/models/merchant-profile"
import { rawEnsureCustomerByActor } from "@/models/customer"
import { fail } from "@/lib/errors"
import { rawEmit } from "@/models/outbox"
import type { Actor } from "@/utils/interface";
import type { z } from "@gorth-com/structure/cores/zod";
import type { pageInput } from "@/schemas/commerce";
import type {
  loyaltyProgramInput,
  loyaltyRewardInput,
} from "@/schemas/loyalty";
async function balance(
  tx: Executor,
  m: string,
  customer: string,
  p: { starts_at: Date; spend_minor_per_point: number },
) {
  const [charged] = await rawRows<{ earned: string }>(
    sql`SELECT floor(coalesce(sum(greatest(total_minor-refunded_minor,0)),0)/${p.spend_minor_per_point})::text AS earned FROM commerce."order" WHERE merchant_id=${m}::uuid AND customer_id=${customer}::uuid AND created_at>=${p.starts_at} AND payment_status IN('paid','partially_refunded','refunded')`,
    tx,
  );
  const [used] = await rawRows<{ used: string }>(
    sql`SELECT coalesce(sum(points),0)::text AS used FROM commerce.loyalty_reward WHERE merchant_id=${m}::uuid AND customer_id=${customer}::uuid AND status<>'cancelled'`,
    tx,
  );
  const earned = Number(charged!.earned),
    spent = Number(used!.used);
  if (!Number.isSafeInteger(earned) || !Number.isSafeInteger(spent))
    fail(409, "loyalty_balance_limit");
  return { earned, spent, balance: earned - spent };
}
export async function rawGetLoyaltyProgram(a: Actor, m: string) {
  return database.transaction(async (tx) => {
    await rawRequireMerchantProfileById(m, tx);
    const [p] = await rawRows(
      sql`SELECT name,spend_minor_per_point,reward_points,reward_label,active,starts_at,version FROM commerce.loyalty_program WHERE merchant_id=${m}::uuid`,
      tx,
    );
    return p ?? null;
  });
}
export async function rawSaveLoyaltyProgram(
  a: Actor,
  m: string,
  p: z.infer<typeof loyaltyProgramInput>,
) {
  return rawMerchantCommand(a, m, ["finance"], async (tx) => {
    const [old] = await rawRows(
      sql`SELECT * FROM commerce.loyalty_program WHERE merchant_id=${m}::uuid FOR UPDATE`,
      tx,
    );
    if (old) {
      if (old.version !== p.version) fail(409, "version_conflict");
      if (Number(old.spend_minor_per_point) !== p.spendMinorPerPoint) {
        const existing = await rawRows(
          sql`SELECT id FROM commerce."order" WHERE merchant_id=${m}::uuid AND created_at>=${old.starts_at} AND payment_status<>'unpaid' LIMIT 1`,
          tx,
        );
        if (existing.length) fail(409, "earning_rate_immutable_after_payment");
      }
      return (
        await rawRows(
          sql`UPDATE commerce.loyalty_program SET name=${p.name},spend_minor_per_point=${p.spendMinorPerPoint},reward_points=${p.rewardPoints},reward_label=${p.rewardLabel},active=${p.active},version=version+1 WHERE merchant_id=${m}::uuid RETURNING *`,
          tx,
        )
      )[0];
    }
    if (p.version) fail(409, "version_conflict");
    return (
      await rawRows(
        sql`INSERT INTO commerce.loyalty_program(merchant_id,name,spend_minor_per_point,reward_points,reward_label,active) VALUES(${m}::uuid,${p.name},${p.spendMinorPerPoint},${p.rewardPoints},${p.rewardLabel},${p.active}) RETURNING *`,
        tx,
      )
    )[0];
  });
}
export async function rawGetMyLoyalty(a: Actor, m: string) {
  return database.transaction(async (tx) => {
    await rawRequireMerchantProfileById(m, tx);
    const c = await rawEnsureCustomerByActor(a, tx),
      [p] = await rawRows(
        sql`SELECT * FROM commerce.loyalty_program WHERE merchant_id=${m}::uuid`,
        tx,
      );
    if (!p)
      return { program: null, balance: 0, earned: 0, spent: 0, rewards: [] };
    const rewards = await rawRows(
      sql`SELECT id,points,label,status,created_at,version FROM commerce.loyalty_reward WHERE merchant_id=${m}::uuid AND customer_id=${c.id}::uuid ORDER BY created_at DESC,id LIMIT 100`,
      tx,
    );
    return { program: p, ...(await balance(tx, m, c.id, p as never)), rewards };
  });
}
export async function rawRedeemLoyalty(a: Actor, m: string, key: string) {
  return database.transaction(async (tx) => {
    await rawRequireMerchantProfileById(m, tx);
    const c = await rawEnsureCustomerByActor(a, tx),
      [p] = await rawRows(
        sql`SELECT * FROM commerce.loyalty_program WHERE merchant_id=${m}::uuid FOR UPDATE`,
        tx,
      );
    const [old] = await rawRows(
      sql`SELECT id,points,label,status,version FROM commerce.loyalty_reward WHERE merchant_id=${m}::uuid AND customer_id=${c.id}::uuid AND command_key=${key}`,
      tx,
    );
    if (old) return old;
    if (!p?.active) fail(409, "loyalty_not_active");
    const b = await balance(tx, m, c.id, p as never);
    if (b.balance < Number(p.reward_points))
      fail(409, "insufficient_loyalty_points");
    const [reward] = await rawRows(
      sql`INSERT INTO commerce.loyalty_reward(merchant_id,customer_id,points,label,command_key) VALUES(${m}::uuid,${c.id}::uuid,${p.reward_points},${p.reward_label},${key}) RETURNING id,points,label,status,version`,
      tx,
    );
    await rawEmit(tx, m, "commerce.loyalty.redeemed", String(reward!.id));
    return reward;
  });
}
export async function rawListLoyaltyMembers(
  a: Actor,
  m: string,
  p: z.infer<typeof pageInput>,
) {
  return rawMerchantCommand(a, m, ["support", "finance"], async (tx) => {
    const [program] = await rawRows(
      sql`SELECT * FROM commerce.loyalty_program WHERE merchant_id=${m}::uuid`,
      tx,
    );
    const from = sql`FROM commerce.customer c JOIN commerce."user" u ON u.id=c.user_id WHERE EXISTS(SELECT 1 FROM commerce."order" o WHERE o.merchant_id=${m}::uuid AND o.customer_id=c.id) AND coalesce(u.name,'') ILIKE ${"%" + p.q + "%"}`;
    const customers = await rawRows(
        sql`SELECT c.id,u.name ${from} ORDER BY c.id LIMIT ${p.limit} OFFSET ${p.offset}`,
        tx,
      ),
      [count] = await rawRows<{ total: number }>(
        sql`SELECT count(*)::int total ${from}`,
        tx,
      );
    const data = [];
    for (const customer of customers)
      data.push({
        ...customer,
        ...(program
          ? await balance(tx, m, String(customer.id), program as never)
          : { balance: 0, earned: 0, spent: 0 }),
      });
    return { data, total: count!.total, program };
  });
}
export async function rawListLoyaltyRewards(
  a: Actor,
  m: string,
  p: z.infer<typeof pageInput>,
) {
  return rawMerchantCommand(
    a,
    m,
    ["fulfillment", "support", "finance"],
    async (tx) => {
      const data = await rawRows(
        sql`SELECT r.id,r.customer_id,u.name,r.points,r.label,r.status,r.version,r.created_at FROM commerce.loyalty_reward r JOIN commerce.customer c ON c.id=r.customer_id JOIN commerce."user" u ON u.id=c.user_id WHERE r.merchant_id=${m}::uuid AND (r.label ILIKE ${"%" + p.q + "%"} OR coalesce(u.name,'') ILIKE ${"%" + p.q + "%"}) ORDER BY r.created_at DESC,r.id LIMIT ${p.limit} OFFSET ${p.offset}`,
        tx,
      );
      return { data };
    },
  );
}
export async function rawFulfillLoyalty(
  a: Actor,
  m: string,
  id: string,
  p: z.infer<typeof loyaltyRewardInput>,
) {
  return rawMerchantCommand(
    a,
    m,
    ["fulfillment", "support", "finance"],
    async (tx) => {
      const [r] = await rawRows(
        sql`UPDATE commerce.loyalty_reward SET status=${p.status},version=version+1 WHERE id=${id}::uuid AND merchant_id=${m}::uuid AND status='pending' AND version=${p.version} RETURNING id,status,version`,
        tx,
      );
      if (!r) fail(409, "version_conflict");
      return r;
    },
  );
}
