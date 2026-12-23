import type { FormId, Values } from './forms'
import type { RegionId } from './regions'

export interface Billing {
  form: FormId
  values: Values
}
/** 每种表单各存一份地址 */
export type Addresses = Partial<Record<FormId, Values>>

export interface Card {
  number: string
  /** MMYY */
  expiry: string
  cvv: string
}

/** 可以保存的部分。CVV 永远不在里面 */
export type SavedCard = Pick<Card, 'number' | 'expiry'>

export interface OrderInput {
  region: RegionId
  amount: number
  toName: string
  toEmail: string
  fromName: string
  fromEmail: string
  message: string
  /** Apple 发送订单确认和取消通知的邮箱 */
  contactEmail: string
  billing: Billing
}

export interface StartRequest extends OrderInput {
  card: Card
}

export const STEPS = ['open', 'gift', 'bag', 'guest', 'billing', 'place', 'confirm'] as const
export type StepId = (typeof STEPS)[number]

export type OrderStatus =
  | 'running' // 还没点下单
  | 'submitting' // 已点下单，等结果
  | 'placed' // 拿到订单号
  | 'delivered' // 用户标记：已到账
  | 'cancelled' // 用户标记：被 Apple 取消
  | 'failed' // 被拒，或下单前停下
  | 'unknown' // 点过下单，但没有结果

export interface OrderRow {
  id: number
  createdAt: number
  region: RegionId
  amount: number
  toName: string
  toEmail: string
  contactEmail: string
  brand: string
  status: OrderStatus
  orderNumber: string | null
  reason: string | null
  durationMs: number | null
  /** 上次在官网查到的状态原文，或者没查到的原因 */
  appleStatus: string | null
  checkedAt: number | null
}

export interface Contact {
  id: number
  /** 自己的邮箱，还是其他收件人的 */
  mine: boolean
  name: string
  email: string
}

export type FlowEvent =
  | { type: 'step'; step: StepId }
  | { type: 'attention'; active: boolean }
  | { type: 'refused'; active: boolean }
  | { type: 'done'; orderNumber: string }
  | { type: 'stopped'; code: string; reason: string; charged: 'no' | 'maybe' }

export interface Api {
  /** 是不是在 macOS 上运行，界面据此给红绿灯按钮让位置 */
  mac: boolean
  /** 按礼品卡地区向第三方地址服务生成一份当地账单地址，不保存 */
  generateBilling(region: RegionId): Promise<{ ok: true; billing: Billing } | { ok: false; error: string }>
  listContacts(): Promise<Contact[]>
  /** 带 id 是修改，不带是新增；同一个邮箱只留一条 */
  saveContact(c: Omit<Contact, 'id'> & { id?: number }): Promise<Contact[]>
  deleteContact(id: number): Promise<Contact[]>
  listOrders(): Promise<OrderRow[]>
  /** 到 Apple 官网查一次这一单的状态 */
  checkOrder(id: number): Promise<OrderRow[]>
  /** 后台自动查到新状态时通知界面 */
  onOrders(cb: (o: OrderRow[]) => void): () => void
  markOrder(id: number, status: OrderStatus): Promise<OrderRow[]>
  loadCard(): Promise<SavedCard | null>
  /** 传 null 是删除。系统不能加密时不保存，返回 false */
  saveCard(c: SavedCard | null): Promise<boolean>
  wipe(): Promise<void>
  start(r: StartRequest): Promise<{ ok: true } | { ok: false; errors: Record<string, string> }>
  /** 回答“Apple 退回了表单，要不要重填” */
  answer(retry: boolean): Promise<void>
  cancel(): Promise<void>
  finish(): Promise<void>
  openTerms(region: RegionId): Promise<void>
  onFlow(cb: (e: FlowEvent) => void): () => void
}
