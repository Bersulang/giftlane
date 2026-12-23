export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** 流程主动停下。message 直接给用户看。 */
export class FlowStop extends Error {
  constructor(public code: string, message: string, public detail = '') {
    super(message)
  }
}
