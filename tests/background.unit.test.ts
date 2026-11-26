import { beforeEach, expect, it, vi } from "vitest"
const state = vi.hoisted(() => ({ run: vi.fn(), send: vi.fn(), policy: vi.fn() }))
vi.mock("@vercel/queue", () => ({
  QueueClient: class {
    send = state.send
    handleCallback = (handler: unknown) => handler
  },
  registerDevConsumer: vi.fn(),
}))
vi.mock("@/services/maintenance", () => ({ rawExpireReservations: state.run }))
vi.mock("@/services/outbox", () => ({ rawDispatchOutbox: state.policy }))

import { processBackgroundJob } from "@/services/background"
beforeEach(() => {
  state.run.mockReset().mockResolvedValue({"renewed":0,"expired":0})
  state.send.mockReset().mockResolvedValue({ messageId: "fixture" })
  state.policy.mockReset().mockResolvedValue({ staged: 0, delivered: 0, failed: 0, more: false })
})
it("rejects an unknown queue payload before accessing domain state", async () => {
  await expect(processBackgroundJob({ kind: "execute-arbitrary" })).rejects.toThrow("Invalid background job")
  expect(state.run).not.toHaveBeenCalled()
})
it("drains durable work without calling its own HTTP/OAuth endpoint", async () => {
  await processBackgroundJob({ kind: "drain" })
  expect(state.run).toHaveBeenCalledTimes(1)
  expect(state.run).toHaveBeenCalledWith()
})
it("propagates storage failure so the native Queue consumer retries", async () => {
  state.run.mockRejectedValueOnce(new Error("fixture storage offline"))
  await expect(processBackgroundJob({ kind: "drain" })).rejects.toThrow("fixture storage offline")
})
it("uses the same durable dispatcher for scheduled recovery and propagates delivery failure", async () => {
  state.policy.mockResolvedValueOnce({ failed: 1, more: false })
  await expect(processBackgroundJob({ kind: "maintenance" })).rejects.toThrow("commerce_outbox_retry_required")
  expect(state.policy).toHaveBeenCalledOnce()
})
it("enqueues another bounded batch only while durable work remains", async () => {
  state.policy.mockResolvedValueOnce({ failed: 0, more: true })
  await processBackgroundJob({ kind: "drain" })
  expect(state.send).toHaveBeenCalledWith("commerce-jobs", { kind: "drain" })
})
