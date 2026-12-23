import type { OrderRow } from './types'

// 重音字母不算 \b 的单词字符，所以法语词尾用 \p{L} 判断
/** 各地官网表示“已取消”“已送达”的词。只认完成时的说法，免得把“取消订单”按钮当成状态 */
const CANCELLED = /\bcancell?ed\b|storniert|annulée?(?!\p{L})|annullat[oa]|cancelad[oa]|geannuleerd|annulleret|kansellert|avbruten|annullerad|peruutettu|peruttu|anulowan|キャンセル(済|され)/iu
const DELIVERED = /\bdelivered\b|\bsent\b|\bemailed\b|zugestellt|geliefert|gesendet|livrée?(?!\p{L})|envoyée?(?!\p{L})|consegnat[oa]|inviat[oa]|entregad[oa]|entregue|enviad[oa]|bezorgd|geleverd|verzonden|leveret|levert\b|sendt\b|levererad|skickad|toimitettu|lähetetty|dostarczon|wysłan|配達済|お届け済|送信済/iu
/** “预计送达”“尚未送达”这类说法不能算已经送达 */
const NOT_YET = /\bnot\b|\bwill\b|\bto be\b|estimated|expected|\bby\b|nicht|voraussichtlich|pas encore|prévu|non ancora|previst|nog niet|verwacht|ikke|forventet|inte|beräknad|ei vielä|arvioitu|jeszcze|przewidywan|予定/i

/** Apple 帮助页列出的状态名（apple.com/shop/help/viewing_changing_orders，2026-12-23），配上中文 */
const NAMES: [RegExp, string][] = [
  [/^(order )?(placed|received)$|^payment received$/i, '已收到订单'],
  [/^processing$|^open$/i, '处理中'],
  [/^preparing (to ship|for shipment)$/i, '准备发送'],
  [/^(partially )?shipped$/i, '已发出'],
  [/^(electronically )?delivered$|^sent$|^emailed$/i, '已送达'],
  [/^cancell?ed$/i, '已取消'],
  [/^action required$/i, '需要处理']
]
/** 认得的状态名翻成中文，其他原样返回空 */
export const statusName = (text: string) => NAMES.find(([re]) => re.test(text.trim()))?.[1]

export function readStatus(text: string): 'cancelled' | 'delivered' | null {
  if (CANCELLED.test(text) && !/\bnot\b|nicht|ikke|inte\b|non\b/i.test(text)) return 'cancelled'
  if (DELIVERED.test(text) && !NOT_YET.test(text)) return 'delivered'
  return null
}

const MIN = 60_000
const HOUR = 60 * MIN

/** 下次自动查询的时间；null 表示不再自动查。越久远查得越稀，七天后只能手动查。 */
export function nextCheck(o: Pick<OrderRow, 'status' | 'orderNumber' | 'createdAt' | 'checkedAt'>, now = Date.now(), first = 3 * MIN): number | null {
  const age = now - o.createdAt
  if (o.status !== 'placed' || !o.orderNumber || age > 7 * 24 * HOUR) return null
  if (!o.checkedAt) return o.createdAt + first
  return o.checkedAt + (age < HOUR ? 10 * MIN : age < 24 * HOUR ? 2 * HOUR : 12 * HOUR)
}
