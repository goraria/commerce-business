import { and, desc, eq } from "drizzle-orm"
import { type Executor, database } from "@/database"
import { addresses, customers } from "@/database/schema"
import { type Actor } from "@/utils/interface"
import { rawDatabaseColumns } from "@/models/index"
import { fail } from "@/lib/errors"
import { type customerInput, type addressInput } from "@/schemas/commerce"
import { type z } from "@gorth-com/structure/cores/zod"

export async function rawGetCustomer(actor: Actor) {
  return database.transaction((tx) => rawEnsureCustomerByActor(actor, tx));
}

export async function rawUpdateCustomer(
  actor: Actor,
  p: z.infer<typeof customerInput>,
) {
  return database.transaction(async (tx) => {
    const c = await rawEnsureCustomerByActor(actor, tx);
    return (
      await tx.update(customers).set({ phone: p.phone ?? null, preferences: p.preferences })
        .where(eq(customers.id, c.id)).returning(rawDatabaseColumns(customers))
    )[0];
  });
}

export async function rawListAddress(actor: Actor) {
  return database.transaction(async (tx) => {
    const c = await rawEnsureCustomerByActor(actor, tx);
    return tx.select(rawDatabaseColumns(addresses)).from(addresses).where(eq(addresses.customerId, c.id))
      .orderBy(desc(addresses.isDefault), addresses.id).limit(100);
  });
}

export async function rawSaveAddress(
  actor: Actor,
  id: string | null,
  p: z.infer<typeof addressInput>,
) {
  return database.transaction(async (tx) => {
    const c = await rawEnsureCustomerByActor(actor, tx);
    await tx.select({ id: customers.id }).from(customers).where(eq(customers.id, c.id)).for("update");
    if (
      id &&
      !(
        await tx.select({ id: addresses.id }).from(addresses)
          .where(and(eq(addresses.id, id), eq(addresses.customerId, c.id)))
      ).length
    )
      fail(404, "address_not_found");
    if (p.isDefault)
      await tx.update(addresses).set({ isDefault: false }).where(eq(addresses.customerId, c.id));
    const values = { recipient: p.recipient, phone: p.phone, line1: p.line1, city: p.city,
      country: p.country, postalCode: p.postalCode, isDefault: p.isDefault };
    const [address] = id
      ? await tx.update(addresses).set(values).where(and(eq(addresses.id, id), eq(addresses.customerId, c.id)))
        .returning(rawDatabaseColumns(addresses))
      : await tx.insert(addresses).values({ customerId: c.id, ...values }).returning(rawDatabaseColumns(addresses));
    return address;
  });
}

export async function rawDeleteAddress(actor: Actor, id: string) {
  return database.transaction(async (tx) => {
    const c = await rawEnsureCustomerByActor(actor, tx);
    const r = await tx.delete(addresses).where(and(eq(addresses.id, id), eq(addresses.customerId, c.id)))
      .returning({ id: addresses.id });
    if (!r.length) fail(404, "address_not_found");
    return { deleted: true };
  });
}

export async function rawEnsureCustomerByActor(actor: Actor, tx: Executor) {
  const [c] = await tx.insert(customers).values({ userId: actor.id })
    .onConflictDoUpdate({ target: customers.userId, set: { userId: actor.id } })
    .returning({ ...rawDatabaseColumns(customers), id: customers.id });
  return c!;
}
