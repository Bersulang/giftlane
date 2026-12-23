import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { addressToPinyin, nameToPinyin } from '../../src/shared/pinyin'
import type { Billing, OrderInput } from '../../src/shared/types'
import { fieldsOf, postcode } from '../../src/shared/forms'
import { REGIONS, type RegionId } from '../../src/shared/regions'
import { nextCheck, readStatus, statusName } from '../../src/shared/track'
import { cardBrand, luhn, validateBilling, validateCard, validateGift } from '../../src/shared/validate'

const cn = { lastName: 'Zhang', firstName: 'San', state: 'Shanghai', city: 'Shanghai', district: 'Xuhui Qu', street: 'Ceshi Lu 1 Hao', fullDaytimePhone: '13800000000' }
const billing: Billing = { form: 'CN', values: cn }
const us = { lastName: 'Zhang', firstName: 'San', street: '1 Test St', postalCode: '95014', zipLookupCityState: 'Cupertino', fullDaytimePhone: '(408) 555-0100' }
const order: OrderInput = { region: 'us', amount: 50, toName: 'A', toEmail: 'a@b.co', fromName: 'A', fromEmail: 'a@b.co', message: '', contactEmail: 'a@b.co', billing }
/** 页面工具是注入到浏览器里的脚本，这里单独取出读金额的函数 */
const kitMoney = () => runInNewContext(`${readFileSync('src/main/flow/kit.js', 'utf8')};__gl.money`) as (s: string) => number | null
const now = new Date(2026, 11, 23)

describe('银行卡', () => {
  it('校验位和卡种', () => {
    expect(luhn('4242424242424242')).toBe(true)
    expect(luhn('4242424242424241')).toBe(false)
    expect(['4242', '5555', '2221', '2720', '2721', '3782', '6212', '6011', '9'].map(cardBrand)).toEqual(['Visa', 'Mastercard', 'Mastercard', 'Mastercard', '', 'Amex', '银联', 'Discover', ''])
  })
  it('有效期当月仍可用，上月不行', () => {
    const c = (expiry: string) => validateCard({ number: '4242 4242 4242 4242', expiry, cvv: '123' }, now)
    expect(c('12/26')).toEqual({})
    expect(c('1126')).toHaveProperty('expiry')
    expect(c('1327')).toHaveProperty('expiry')
  })
  it('CVV 位数跟卡种走', () => {
    expect(validateCard({ number: '378282246310005', expiry: '0130', cvv: '123' }, now)).toHaveProperty('cvv')
    expect(validateCard({ number: '378282246310005', expiry: '0130', cvv: '1234' }, now)).toEqual({})
  })
})

describe('订单信息', () => {
  it('面额边界', () => {
    const amount = (n: number) => 'amount' in validateGift({ ...order, amount: n })
    expect([9.99, 10, 19.99, 2000, 2000.01, 30.123, NaN].map(amount)).toEqual([true, false, false, false, true, true, true])
  })
  it('各地区的上限不同，用小数逗号的地区只收整数', () => {
    const amount = (region: RegionId, n: number) => 'amount' in validateGift({ ...order, region, amount: n })
    expect([amount('uk', 500), amount('uk', 501), amount('fr', 150), amount('fr', 151), amount('jp', 1000), amount('jp', 999), amount('de', 25.5), amount('ie', 25.5)]).toEqual([false, true, false, true, false, true, true, false])
  })
  it('中国地址要用拉丁字符，并遵守 Apple 的长度', () => {
    expect(validateBilling(billing, 'us')).toEqual({})
    expect(Object.keys(validateBilling({ form: 'CN', values: { ...cn, city: '上海', street: 'x'.repeat(36), fullDaytimePhone: '123', state: 'Nowhere' } }, 'de')).sort()).toEqual(['city', 'fullDaytimePhone', 'state', 'street'])
  })
  it('当地地址只能用在自己的地区，日本不能用中国地址', () => {
    expect(validateBilling({ form: 'us', values: us }, 'us')).toEqual({})
    expect(validateBilling({ form: 'us', values: us }, 'uk')).toHaveProperty('form')
    expect(validateBilling(billing, 'jp')).toHaveProperty('form')
  })
  it('每个地区的邮编示例都能通过自己的格式检查', () => {
    for (const r of REGIONS) {
      const f = fieldsOf(r.id).find((x) => x.id === 'postalCode')
      if (f) expect(f.format![0].test(f.format![1].replace(/\s/g, '')), r.id).toBe(true)
    }
  })
})

describe('邮编', () => {
  it('补成当地的标准写法，看不懂的原样保留', () => {
    expect([postcode('nl', '1012ab'), postcode('uk', 'sw1a1aa'), postcode('uk', 'M11AE'), postcode('ca', 'm5v2t6'), postcode('pl', '00001'), postcode('jp', '1000001'), postcode('se', '11152'), postcode('de', '10115'), postcode('nl', '99')])
      .toEqual(['1012 AB', 'SW1A 1AA', 'M1 1AE', 'M5V 2T6', '00-001', '100-0001', '111 52', '10115', '99'])
  })
})

describe('地区', () => {
  it('没有重复，面额在限额内，中国地址的写法齐全', () => {
    expect(new Set(REGIONS.map((r) => r.path)).size).toBe(REGIONS.length)
    for (const r of REGIONS) expect(r.presets.every((n) => n >= r.min && n <= r.max), r.id).toBe(true)
    expect(REGIONS.filter((r) => !r.china).map((r) => r.id)).toEqual(['jp', 'au', 'ae'])
  })
  it('读得懂各地官网的金额写法', () => {
    const money = kitMoney()
    const read = ['Show Order Summary: $1,050.00', 'Voir le récapitulatif de la commande : 25,00\u00a0€', 'Mostra riepilogo: € 1.250,00', '注文内容を表示： 3,000円', 'Vis bestillingssammendrag: kr 1\u00a0000,00', 'Vis ordreoversigt: 250,00 kr.', 'CHF 1’000.50', 'AED 100.00', '100,00 zł', '30.5', ''].map(money)
    expect(read).toEqual([1050, 25, 1250, 3000, 1000, 250, 1000.5, 100, 100, 30.5, null])
  })
})

describe('拼音', () => {
  it('姓氏多音字', () => expect([nameToPinyin('单', true), nameToPinyin('小明'), nameToPinyin('吕', true), nameToPinyin('Li')]).toEqual(['Shan', 'Xiaoming', 'Lv', 'Li']))
  it('地址按路和号断开', () => {
    expect(addressToPinyin('建国路88号')).toBe('Jianguo Lu 88 Hao')
    expect(addressToPinyin('3栋2单元501室')).toBe('3 Dong 2 Danyuan 501 Shi')
    expect(addressToPinyin('朝阳区')).toBe('Chaoyang Qu')
    expect(addressToPinyin('小营花园')).not.toMatch(/[\u3400-\u9fff]/)
  })
})

describe('Apple 订单状态', () => {
  it('只认已经发生的结果', () => {
    const read = ['Delivered', 'Canceled', 'Your order was cancelled', 'Storniert', 'Livré', 'Annulée', 'Entregado', 'キャンセル済み'].map(readStatus)
    expect(read).toEqual(['delivered', 'cancelled', 'cancelled', 'cancelled', 'delivered', 'cancelled', 'delivered', 'cancelled'])
    for (const t of ['Processing', 'Preparing to Ship', 'Cancel order', 'Annuler la commande', 'Not delivered yet', 'Estimated to be delivered', 'Will be sent within 4 hours', 'Noch nicht geliefert', 'In Bearbeitung', 'お届け予定']) expect(readStatus(t), t).toBeNull()
  })
  it('官网列出的状态都有中文，不认得的不乱翻', () => {
    expect(['Order Placed', 'Processing', 'Preparing to Ship', 'Shipped', 'Delivered', 'Canceled', 'In Bearbeitung'].map(statusName)).toEqual(['已收到订单', '处理中', '准备发送', '已发出', '已送达', '已取消', undefined])
  })
  it('越久查得越稀，到账、取消或超过七天就不再查', () => {
    const H = 3_600_000
    const o = { status: 'placed' as const, orderNumber: 'W1', createdAt: 0, checkedAt: null }
    expect(nextCheck(o, 1000)).toBe(180_000)
    expect(nextCheck({ ...o, checkedAt: H / 2 }, H / 2)).toBe(H / 2 + 600_000)
    expect(nextCheck({ ...o, checkedAt: 5 * H }, 5 * H)).toBe(7 * H)
    expect(nextCheck({ ...o, checkedAt: 48 * H }, 48 * H)).toBe(60 * H)
    expect([nextCheck(o, 169 * H), nextCheck({ ...o, status: 'delivered' as never }, H), nextCheck({ ...o, orderNumber: null }, H)]).toEqual([null, null, null])
  })
})
