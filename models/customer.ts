import { sql } from "drizzle-orm"
import { type Executor, database } from "@/database"
import { type Actor } from "@/utils/interface"
import { rawRows } from "@/models/index"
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
      await rawRows(
        sql`UPDATE commerce.customer SET phone=${p.phone},preferences=${JSON.stringify(p.preferences)}::jsonb WHERE id=${c.id}::uuid RETURNING *`,
        tx,
      )
    )[0];
  });
}

export async function rawListAddress(actor: Actor) {
  return database.transaction(async (tx) => {
    const c = await rawEnsureCustomerByActor(actor, tx);
    return rawRows(
      sql`SELECT * FROM commerce.address WHERE customer_id=${c.id}::uuid ORDER BY is_default DESC,id LIMIT 100`,
      tx,
    );
  });
}

export async function rawSaveAddress(
  actor: Actor,
  id: string | null,
  p: z.infer<typeof addressInput>,
) {
  return database.transaction(async (tx) => {
    const c = await rawEnsureCustomerByActor(actor, tx);
    await tx.execute(
      sql`SELECT id FROM commerce.customer WHERE id=${c.id}::uuid FOR UPDATE`,
    );
    if (
      id &&
      !(
        await rawRows(
          sql`SELECT id FROM commerce.address WHERE id=${id}::uuid AND customer_id=${c.id}::uuid`,
          tx,
        )
      ).length
    )
      fail(404, "address_not_found");
    if (p.isDefault)
      await tx.execute(
        sql`UPDATE commerce.address SET is_default=false WHERE customer_id=${c.id}::uuid`,
      );
    const [address] = id
      ? await rawRows(
          sql`UPDATE commerce.address SET recipient=${p.recipient},phone=${p.phone},line1=${p.line1},city=${p.city},country=${p.country},postal_code=${p.postalCode},is_default=${p.isDefault} WHERE id=${id}::uuid AND customer_id=${c.id}::uuid RETURNING *`,
          tx,
        )
      : await rawRows(
          sql`INSERT INTO commerce.address(customer_id,recipient,phone,line1,city,country,postal_code,is_default) VALUES(${c.id}::uuid,${p.recipient},${p.phone},${p.line1},${p.city},${p.country},${p.postalCode},${p.isDefault}) RETURNING *`,
          tx,
        );
    return address;
  });
}

export async function rawDeleteAddress(actor: Actor, id: string) {
  return database.transaction(async (tx) => {
    const c = await rawEnsureCustomerByActor(actor, tx);
    const r = await rawRows(
      sql`DELETE FROM commerce.address WHERE id=${id}::uuid AND customer_id=${c.id}::uuid RETURNING id`,
      tx,
    );
    if (!r.length) fail(404, "address_not_found");
    return { deleted: true };
  });
}

export async function rawEnsureCustomerByActor(actor: Actor, tx: Executor) {
  const [c] = await rawRows(
    sql`INSERT INTO commerce.customer(user_id) VALUES(${actor.id}::uuid) ON CONFLICT(user_id) DO UPDATE SET user_id=EXCLUDED.user_id RETURNING *`,
    tx,
  );
  return c!;
}
