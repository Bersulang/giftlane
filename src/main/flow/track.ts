import { regionOf } from '../../shared/regions'
import type { OrderRow } from '../../shared/types'
import type { PageDriver } from './driver'
import { FlowStop, sleep } from './stop'

const a = (name: string) => `[data-autom="${name}"]`

export type Lookup =
  /** text 是 Apple 写的状态原文 */
  | { state: 'found'; text: string }
  /** Apple 说没有这一单。刚下单时会有一小段时间查不到 */
  | { state: 'missing' }
  /** 进了订单页，但没认出哪里是状态 */
  | { state: 'unclear' }

/** 用官网自己的游客查单页查一次：只填订单号和下单时的联系邮箱，不登录，也不点订单页里的任何东西 */
export async function lookupOrder(d: PageDriver, o: OrderRow, origin: string, wait = 25_000): Promise<Lookup> {
  const until = async (test: () => Promise<unknown>, ms = wait) => {
    const end = Date.now() + ms
    while (Date.now() < end) {
      if (await test()) return true
      await sleep(200)
    }
    return false
  }
  const fill = async (selector: string, value: string) => {
    for (let i = 0; i < 4; i++) {
      if (await d.peek('focus', selector)) {
        await d.type(value)
        await sleep(300)
        if ((await d.peek<string>('value', selector))?.trim().toLowerCase() === value.toLowerCase()) return
      }
      await sleep(400)
    }
    throw new FlowStop('field', '官网的查单页填不进去')
  }
  await d.open(`${origin}${regionOf(o.region).path}/shop/order/list`)
  const number = a('order-lookup-order-number')
  if (!(await until(() => d.peek('enabled', number)))) throw new FlowStop('layout', '没有找到官网的查单页')
  await until(async () => d.isQuiet(500), 5000)
  await fill(number, o.orderNumber!)
  await fill(a('order-lookup-email'), o.contactEmail)
  // 只提交一次，查不到也不反复试
  await d.call('click', a('order-lookup-submit-button'))

  type Page = { status: string } | null
  let page: Page | undefined
  let missing = false
  await until(async () => {
    if (!d.onTrustedPage) return false
    page = await d.peek<Page>('orderPage')
    if (page) return true
    missing = !!(await d.peek('exists', '.form-alert.is-error')) && !!(await d.peek('exists', number))
    return missing
  })
  if (page && !page.status) {
    // 订单页是分段加载的，再等等状态
    await until(async () => (page = (await d.peek<Page>('orderPage')) ?? page)?.status, 8000)
  }
  if (page?.status) return { state: 'found', text: page.status }
  if (page) return { state: 'unclear' }
  if (missing) return { state: 'missing' }
  throw new FlowStop('lookup', '官网没有返回订单')
}
