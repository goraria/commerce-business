import { createBackgroundQueue } from "@/modules/principle/queue";

export const {
  enqueueBackgroundJob,
  processBackgroundJob,
  plugin: backgroundQueuePlugin,
} = createBackgroundQueue("commerce-jobs", {
  drain: drainBackgroundJobs,
  maintenance: drainBackgroundJobs,
});

async function drainBackgroundJobs() {
    const { rawExpireReservations: expireReservations } = await import("@/services/maintenance")
    await expireReservations()
    const { rawDispatchOutbox: dispatchOutbox } = await import("@/services/outbox")
    const result = await dispatchOutbox()
    if (result.failed) throw new Error("commerce_outbox_retry_required")
    if (result.more) await enqueueBackgroundJob()
}
