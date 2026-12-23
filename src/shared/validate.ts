import type { Billing, Card, OrderInput } from './types'
import { fieldsOf, formsFor } from './forms'
import { money, REGIONS, regionOf } from './regions'

export type Errors = Record<string, string>

export const digits = (s: string) => s.replace(/\D/g, '')

export function luhn(number: string): boolean {
  let sum = 0
  for (let i = 0; i < number.length; i++) {
    let d = Number(number[number.length - 1 - i])
    if (i % 2) d = d * 2 > 9 ? d * 2 - 9 : d * 2
    sum += d
  }
  return number.length > 0 && sum % 10 === 0
}

export function cardBrand(number: string): string {
  const n = digits(number)
  if (/^4/.test(n)) return 'Visa'
  if (/^(5[1-5]|2(22[1-9]|2[3-9]|[3-6]|7[01]|720))/.test(n)) return 'Mastercard'
  if (/^3[47]/.test(n)) return 'Amex'
  if (/^62/.test(n)) return '银联'
  if (/^(6011|65|64[4-9])/.test(n)) return 'Discover'
  return ''
}

export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
/** 中国地址的表单只收拉丁字符 */
const LATIN = /^[\x20-\x7e]*$/

export function validateGift(o: OrderInput): Errors {
  const e: Errors = {}
  const r = regionOf(o.region)
  if (!REGIONS.some((x) => x.id === o.region)) e.region = '选择地区'
  if (!Number.isFinite(o.amount) || o.amount < r.min || o.amount > r.max) e.amount = `面额要在 ${money(r.min, r.id)} 到 ${money(r.max, r.id)} 之间`
  else if (!r.cents && !Number.isInteger(o.amount)) e.amount = '这个地区只能填整数'
  else if (Math.round(o.amount * 100) !== Number((o.amount * 100).toFixed(4))) e.amount = '最多两位小数'
  if (!o.toName.trim()) e.toName = '填写收件人姓名'
  if (!EMAIL.test(o.toEmail.trim())) e.toEmail = '邮箱格式不对，例如 name@icloud.com'
  if (!o.fromName.trim()) e.fromName = '填写你的名字'
  if (!EMAIL.test(o.fromEmail.trim())) e.fromEmail = '邮箱格式不对，例如 name@icloud.com'
  if (!EMAIL.test(o.contactEmail.trim())) e.contactEmail = '邮箱格式不对，例如 name@icloud.com'
  if (o.message.length > 200) e.message = '留言最多 200 字'
  return e
}

export function validateBilling(b: Billing, region: string): Errors {
  if (!formsFor(region).includes(b.form)) return { form: '这个地区不能用这种账单地址' }
  const e: Errors = {}
  for (const f of fieldsOf(b.form)) {
    const v = (b.values[f.id] ?? '').trim()
    if (!v) {
      if (!f.optional) e[f.id] = f.options ? `选择${f.label}` : `填写${f.label}`
    } else if (f.options) {
      if (!f.options.some(([x]) => x === v)) e[f.id] = `选择${f.label}`
    } else if (b.form === 'CN' ? !LATIN.test(v) : b.form !== 'jp' && /[\u3000-\u9fff]/.test(v)) e[f.id] = '要用拼音或英文'
    else if (f.format && !f.format[0].test(v.replace(/[\s().]/g, '').replace(f.id.endsWith('Phone') ? /-/g : /$^/, ''))) e[f.id] = `格式不对，例如 ${f.format[1]}`
    else if (v.length > f.max) e[f.id] = `最多 ${f.max} 个字符，现在是 ${v.length} 个`
  }
  return e
}

export function validateCard(c: Card, now = new Date()): Errors {
  const e: Errors = {}
  const n = digits(c.number)
  if (n.length < 13 || n.length > 19 || !luhn(n)) e.number = '卡号不对，检查一下是否少输或多输'
  const m = /^(\d{2})(\d{2})$/.exec(digits(c.expiry))
  const month = m ? Number(m[1]) : 0
  if (!m || month < 1 || month > 12) e.expiry = '按 MM/YY 填写'
  else if (new Date(2000 + Number(m[2]), month, 1) <= now) e.expiry = '这张卡已过期'
  const need = cardBrand(n) === 'Amex' ? 4 : 3
  if (!new RegExp(`^\\d{${need}}$`).test(c.cvv)) e.cvv = `${need} 位数字`
  return e
}
