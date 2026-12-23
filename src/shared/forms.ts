import { AE_CITIES, AU_STATES, JP_PREFECTURES } from './options'
import { PROVINCES } from './provinces'
import { regionOf, type RegionId } from './regions'

/** 账单地址用哪张表：中国地址，或者某个地区的当地地址 */
export type FormId = 'CN' | RegionId
export type Values = Record<string, string>

export interface FieldSpec {
  /** Apple 页面上的字段名 */
  id: string
  label: string
  max: number
  optional?: boolean
  /** [提交的值, 显示的字] */
  options?: [string, string][]
  /** 去掉空格后要匹配的格式，以及示例 */
  format?: [RegExp, string]
  wide?: boolean
  /** 中文自动转拼音的方式 */
  pinyin?: 'surname' | 'name' | 'address'
}

const same = (list: string[]): [string, string][] => list.map((v) => [v, v])
const first: FieldSpec = { id: 'firstName', label: '名', max: 14, pinyin: 'name' }
const last: FieldSpec = { id: 'lastName', label: '姓', max: 20, pinyin: 'surname' }
const street = (max = 35): FieldSpec => ({ id: 'street', label: '街道和门牌号', max, wide: true, pinyin: 'address' })
const street2 = (max = 35): FieldSpec => ({ id: 'street2', label: '楼层、房间（可以不写）', max, optional: true, wide: true, pinyin: 'address' })
const city: FieldSpec = { id: 'city', label: '城市', max: 30, pinyin: 'address' }
const zip = (re: RegExp, sample: string): FieldSpec => ({ id: 'postalCode', label: '邮编', max: 10, format: [re, sample] })
const mobile = (max = 17): FieldSpec => ({ id: 'mobilePhone', label: '手机号', max, format: [/^\+?\d{6,15}$/, '当地手机号'] })

/** 大多数欧洲地区的表单都一样，只有邮编格式不同 */
const plain = (re: RegExp, sample: string, phone = mobile()) => [last, first, street(), street2(), zip(re, sample), city, phone]

const LOCAL: Record<RegionId, FieldSpec[]> = {
  us: [last, first, street(30), street2(30), zip(/^\d{5}$/, '95014'), { id: 'zipLookupCityState', label: '城市', max: 40, pinyin: 'address' }, { id: 'fullDaytimePhone', label: '电话', max: 17, format: [/^\+?1?\d{10}$/, '10 位美国电话'] }],
  ca: [last, first, street(30), street2(30), city, { id: 'state', label: '省份缩写', max: 2, format: [/^(AB|BC|MB|NB|NL|NS|NT|NU|ON|PE|QC|SK|YT)$/i, 'ON'] }, zip(/^[a-z]\d[a-z]\d[a-z]\d$/i, 'M5V 2T6'), { ...mobile(), format: [/^\+?1?\d{10}$/, '10 位加拿大手机号'] }],
  uk: [last, first, street(), street2(), city, zip(/^[a-z]{1,2}\d[a-z\d]?\d[a-z]{2}$/i, 'SW1A 1AA'), mobile()],
  ie: [last, first, street(), street2(), city, { id: 'county', label: '郡', max: 20 }, { ...zip(/^[a-z\d]{7}$/i, 'D02 X285'), label: '邮编（可以不写）', optional: true }, mobile()],
  de: plain(/^\d{5}$/, '10115'),
  at: plain(/^\d{4}$/, '1010'),
  ch: plain(/^\d{4}$/, '8001'),
  fr: plain(/^\d{5}$/, '75001'),
  be: plain(/^\d{4}$/, '1000'),
  nl: plain(/^\d{4}[a-z]{2}$/i, '1012 AB', { ...mobile(), format: [/^0\d{9}$/, '0612345678'] }),
  lu: plain(/^\d{4}$/, '1009'),
  it: plain(/^\d{5}$/, '00118'),
  es: plain(/^\d{5}$/, '28001'),
  pt: plain(/^\d{4}-?\d{3}$/, '1000-001', { ...mobile(9), format: [/^\d{9}$/, '9 位手机号'] }),
  dk: plain(/^\d{4}$/, '1050'),
  no: plain(/^\d{4}$/, '0150'),
  se: plain(/^\d{5}$/, '111 20'),
  fi: plain(/^\d{5}$/, '00100'),
  pl: plain(/^\d{2}-?\d{3}$/, '00-001'),
  // 日本的表单要用日文或汉字，不转拼音
  jp: [
    { id: 'lastName', label: '姓', max: 16 }, { id: 'firstName', label: '名', max: 16 }, zip(/^\d{3}-?\d{4}$/, '100-0001'),
    { id: 'state', label: '都道府县', max: 10, options: same(JP_PREFECTURES) }, { id: 'city', label: '市区町村', max: 22 },
    { id: 'street', label: '番地', max: 34, wide: true }, { id: 'street2', label: '建筑名、房间号（可以不写）', max: 34, optional: true, wide: true },
    { ...mobile(), format: [/^(\+81|0)[6-9]0\d{8}$/, '09012345678'] }
  ],
  au: [{ ...last, max: 18 }, first, street(), street2(), { ...city, label: '区（Suburb）' }, { id: 'state', label: '州', max: 10, options: same(AU_STATES) }, zip(/^\d{4}$/, '2000'), mobile()],
  ae: [last, first, street(), { id: 'street2', label: '区域（Area）', max: 35, pinyin: 'address' }, { id: 'city', label: '城市', max: 40, options: same(AE_CITIES) }, mobile()]
}

const CN: FieldSpec[] = [
  last, first,
  { id: 'state', label: '省份', max: 40, options: PROVINCES }, city,
  // 美国官网可以不填，欧洲各国官网必填，统一要求填写
  { id: 'district', label: '区县', max: 35, pinyin: 'address' },
  { id: 'fullDaytimePhone', label: '手机号', max: 17, format: [/^1\d{10}$/, '11 位手机号'] },
  { id: 'street', label: '街道', max: 35, wide: true, pinyin: 'address' },
  { id: 'street2', label: '楼栋门牌（可以不写）', max: 35, optional: true, wide: true, pinyin: 'address' }
]

export const fieldsOf = (form: FormId): FieldSpec[] => (form === 'CN' ? CN : LOCAL[form])
/** 这个地区能用的账单地址，第一个是默认 */
export const formsFor = (region: string): FormId[] => {
  const r = regionOf(region)
  return r.china ? ['CN', r.id] : [r.id]
}
export const formName = (form: FormId) => (form === 'CN' ? '中国' : regionOf(form).name)

/** 邮编的分隔位置。荷兰少了空格会被 Apple 拒绝，所以统一补成标准写法。 */
const SPLIT: Partial<Record<FormId, [RegExp, string]>> = {
  nl: [/^(\d{4})([A-Z]{2})$/, '$1 $2'], uk: [/^([A-Z\d]{2,4})(\d[A-Z]{2})$/, '$1 $2'], ca: [/^([A-Z]\d[A-Z])(\d[A-Z]\d)$/, '$1 $2'],
  ie: [/^([A-Z\d]{3})([A-Z\d]{4})$/, '$1 $2'], se: [/^(\d{3})(\d{2})$/, '$1 $2'], pl: [/^(\d{2})(\d{3})$/, '$1-$2'],
  pt: [/^(\d{4})(\d{3})$/, '$1-$2'], jp: [/^(\d{3})(\d{4})$/, '$1-$2']
}
export function postcode(form: FormId, v: string): string {
  const plain = v.replace(/[\s-]/g, '').toUpperCase()
  const rule = SPLIT[form]
  return rule?.[0].test(plain) ? plain.replace(rule[0], rule[1]) : v
}

/** 核对时显示的一行地址 */
export const addressLine = (form: FormId, v: Values) =>
  fieldsOf(form).filter((f) => !/Name|Phone/.test(f.id)).map((f) => v[f.id]).filter(Boolean).join(', ')
