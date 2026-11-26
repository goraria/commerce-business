import { QueueClient } from "@vercel/queue"
const queue = new QueueClient({ telemetry: { isEnabled: false } })
export async function enqueueBackgroundJob(kind: "drain" | "maintenance" = "drain") {
  await queue.send("commerce-jobs", { kind })
}
async function drainBackgroundJobs() {
    const { rawExpireReservations: expireReservations } = await import("@/services/maintenance")
    await expireReservations()
    const { rawDispatchOutbox: dispatchOutbox } = await import("@/services/outbox")
    const result = await dispatchOutbox()
    if (result.failed) throw new Error("commerce_outbox_retry_required")
    if (result.more) await enqueueBackgroundJob()
}
export async function processBackgroundJob(message: unknown) {
  const kind = message && typeof message === "object" ? (message as { kind?: unknown }).kind : undefined
  if (kind === "maintenance") {
    await drainBackgroundJobs()
    return
  }
  if (kind !== "drain") throw new Error("Invalid background job")
  await drainBackgroundJobs()
}
