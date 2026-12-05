import { and, count, desc, eq, exists, gte, ilike, inArray, ne, or, sql } from "drizzle-orm";
import { database, type Executor } from "@/database";
import { customers, loyaltyPrograms as programs, loyaltyRewards as rewards, orders, users } from "@/database/schema";
import { rawDatabaseColumns, rawMerchantCommand } from "@/models/index";
import { rawRequireMerchantProfileById } from "@/models/merchant-profile";
import { rawEnsureCustomerByActor } from "@/models/customer";
import { fail } from "@/lib/errors";
import { rawEmit } from "@/models/outbox";
import type { Actor } from "@/utils/interface";
import type { z } from "@gorth-com/structure/cores/zod";
import type { pageInput } from "@/schemas/commerce";
import type { loyaltyProgramInput, loyaltyRewardInput } from "@/schemas/loyalty";

const programSelection = {
  name: programs.name, spend_minor_per_point: sql<string>`${programs.spendMinorPerPoint}::text`,
  reward_points: programs.rewardPoints, reward_label: programs.rewardLabel,
  active: programs.active, starts_at: programs.startsAt, version: programs.version,
};
const rewardSelection = { id: rewards.id, points: rewards.points, label: rewards.label, status: rewards.status, version: rewards.version };

function programQuery(tx: Executor, merchantId: string) {
  return tx.select({ ...rawDatabaseColumns(programs), ...programSelection })
    .from(programs).where(eq(programs.merchantId, merchantId));
}

async function balance(tx: Executor, merchantId: string, customerId: string, program: {
  starts_at: Date; spend_minor_per_point: string;
}) {
  const [charged] = await tx.select({
    earned: sql<string>`floor(coalesce(sum(greatest(${orders.totalMinor}-${orders.refundedMinor},0)),0)/${program.spend_minor_per_point}::numeric)::text`,
  }).from(orders).where(and(
    eq(orders.merchantId, merchantId), eq(orders.customerId, customerId), gte(orders.createdAt, program.starts_at),
    inArray(orders.paymentStatus, ["paid", "partially_refunded", "refunded"]),
  ));
  const [used] = await tx.select({ used: sql<string>`coalesce(sum(${rewards.points}),0)::text` })
    .from(rewards).where(and(eq(rewards.merchantId, merchantId), eq(rewards.customerId, customerId), ne(rewards.status, "cancelled")));
  const earned = Number(charged!.earned), spent = Number(used!.used);
  if (!Number.isSafeInteger(earned) || !Number.isSafeInteger(spent)) fail(409, "loyalty_balance_limit");
  return { earned, spent, balance: earned - spent };
}

export async function rawGetLoyaltyProgram(a: Actor, m: string) {
  return database.transaction(async (tx) => {
    await rawRequireMerchantProfileById(m, tx);
    const [program] = await tx.select(programSelection).from(programs).where(eq(programs.merchantId, m));
    return program ?? null;
  });
}

export async function rawSaveLoyaltyProgram(a: Actor, m: string, p: z.infer<typeof loyaltyProgramInput>) {
  return rawMerchantCommand(a, m, ["finance"], async (tx) => {
    const [old] = await programQuery(tx, m).for("update");
    const values = {
      name: p.name, spendMinorPerPoint: p.spendMinorPerPoint,
      rewardPoints: p.rewardPoints, rewardLabel: p.rewardLabel, active: p.active,
    };
    if (old) {
      if (old.version !== p.version) fail(409, "version_conflict");
      if (Number(old.spend_minor_per_point) !== p.spendMinorPerPoint) {
        const [existing] = await tx.select({ id: orders.id }).from(orders).where(and(
          eq(orders.merchantId, m), gte(orders.createdAt, old.starts_at), ne(orders.paymentStatus, "unpaid"),
        )).limit(1);
        if (existing) fail(409, "earning_rate_immutable_after_payment");
      }
      const [program] = await tx.update(programs).set({ ...values, version: sql`${programs.version}+1` })
        .where(eq(programs.merchantId, m)).returning(rawDatabaseColumns(programs));
      return program;
    }
    if (p.version) fail(409, "version_conflict");
    const [program] = await tx.insert(programs).values({ merchantId: m, ...values }).returning(rawDatabaseColumns(programs));
    return program;
  });
}

export async function rawGetMyLoyalty(a: Actor, m: string) {
  return database.transaction(async (tx) => {
    await rawRequireMerchantProfileById(m, tx);
    const customer = await rawEnsureCustomerByActor(a, tx);
    const [program] = await programQuery(tx, m);
    if (!program) return { program: null, balance: 0, earned: 0, spent: 0, rewards: [] };
    const recent = await tx.select({ ...rewardSelection, created_at: rewards.createdAt }).from(rewards)
      .where(and(eq(rewards.merchantId, m), eq(rewards.customerId, customer.id)))
      .orderBy(desc(rewards.createdAt), rewards.id).limit(100);
    return { program, ...await balance(tx, m, customer.id, program), rewards: recent };
  });
}

export async function rawRedeemLoyalty(a: Actor, m: string, key: string) {
  return database.transaction(async (tx) => {
    await rawRequireMerchantProfileById(m, tx);
    const customer = await rawEnsureCustomerByActor(a, tx);
    const [program] = await programQuery(tx, m).for("update");
    const [old] = await tx.select(rewardSelection).from(rewards).where(and(
      eq(rewards.merchantId, m), eq(rewards.customerId, customer.id), eq(rewards.commandKey, key),
    ));
    if (old) return old;
    if (!program?.active) fail(409, "loyalty_not_active");
    const current = await balance(tx, m, customer.id, program);
    if (current.balance < Number(program.reward_points)) fail(409, "insufficient_loyalty_points");
    const [reward] = await tx.insert(rewards).values({
      merchantId: m, customerId: customer.id, points: program.reward_points, label: program.reward_label, commandKey: key,
    }).returning(rewardSelection);
    await rawEmit(tx, m, "commerce.loyalty.redeemed", reward!.id);
    return reward;
  });
}

export async function rawListLoyaltyMembers(a: Actor, m: string, p: z.infer<typeof pageInput>) {
  return rawMerchantCommand(a, m, ["support", "finance"], async (tx) => {
    const [program] = await programQuery(tx, m);
    const matchingOrder = tx.select({ id: orders.id }).from(orders)
      .where(and(eq(orders.merchantId, m), eq(orders.customerId, customers.id)));
    const filter = and(exists(matchingOrder), ilike(sql`coalesce(${users.name},'')`, "%" + p.q + "%"));
    const members = await tx.select({ id: customers.id, name: users.name }).from(customers)
      .innerJoin(users, eq(users.id, customers.userId)).where(filter).orderBy(customers.id).limit(p.limit).offset(p.offset);
    const [summary] = await tx.select({ total: count() }).from(customers)
      .innerJoin(users, eq(users.id, customers.userId)).where(filter);
    const data = [];
    for (const member of members)
      data.push({ ...member, ...(program
        ? await balance(tx, m, member.id, program)
        : { balance: 0, earned: 0, spent: 0 }) });
    return { data, total: summary!.total, program };
  });
}

export async function rawListLoyaltyRewards(a: Actor, m: string, p: z.infer<typeof pageInput>) {
  return rawMerchantCommand(a, m, ["fulfillment", "support", "finance"], async (tx) => {
    const pattern = "%" + p.q + "%";
    const data = await tx.select({
      ...rewardSelection, customer_id: rewards.customerId, name: users.name, created_at: rewards.createdAt,
    }).from(rewards).innerJoin(customers, eq(customers.id, rewards.customerId))
      .innerJoin(users, eq(users.id, customers.userId))
      .where(and(eq(rewards.merchantId, m), or(ilike(rewards.label, pattern), ilike(sql`coalesce(${users.name},'')`, pattern))))
      .orderBy(desc(rewards.createdAt), rewards.id).limit(p.limit).offset(p.offset);
    return { data };
  });
}

export async function rawFulfillLoyalty(a: Actor, m: string, id: string, p: z.infer<typeof loyaltyRewardInput>) {
  return rawMerchantCommand(a, m, ["fulfillment", "support", "finance"], async (tx) => {
    const [reward] = await tx.update(rewards).set({ status: p.status, version: sql`${rewards.version}+1` })
      .where(and(eq(rewards.id, id), eq(rewards.merchantId, m), eq(rewards.status, "pending"), eq(rewards.version, p.version)))
      .returning({ id: rewards.id, status: rewards.status, version: rewards.version });
    if (!reward) fail(409, "version_conflict");
    return reward;
  });
}
