import { fieldsOf, type FormId, type Values } from '../shared/forms'
import { PROVINCES } from '../shared/provinces'
import { addressToPinyin, nameToPinyin } from '../shared/pinyin'
import { validateBilling } from '../shared/validate'

// 按礼品卡所在地区自动生成当地账单地址，逻辑与原来的官网试跑一致。
const API = 'https://www.meiguodizhi.com/api/v1/dz'
const COVERED: FormId[] = ['us', 'ca', 'uk', 'de', 'fr', 'it', 'es', 'nl', 'jp', 'au', 'CN']

/** 网站还会返回假卡号、密码等，这里只取地址用得到的几项 */
interface Raw { Full_Name: string; Address: string; City: string; State: string; Zip_Code: string; Telephone: string }

const AU: Record<string, string> = { 'New South Wales': 'NSW', Victoria: 'VIC', Queensland: 'QLD', 'South Australia': 'SA', 'Western Australia': 'WA', Tasmania: 'TAS', 'Northern Territory': 'NT', 'Australian Capital Territory': 'ACT' }
const CA: Record<string, string> = { Alberta: 'AB', 'British Columbia': 'BC', Manitoba: 'MB', 'New Brunswick': 'NB', 'Newfoundland and Labrador': 'NL', 'Nova Scotia': 'NS', Ontario: 'ON', 'Prince Edward Island': 'PE', Quebec: 'QC', Saskatchewan: 'SK' }
const JP = 'ホッカイドウ北海道 アオモリケン青森県 イワテケン岩手県 ミヤギケン宮城県 アキタケン秋田県 ヤマガタケン山形県 フクシマケン福島県 イバラキケン茨城県 トチギケン栃木県 グンマケン群馬県 サイタマケン埼玉県 チバケン千葉県 トウキョウト東京都 カナガワケン神奈川県 ニイガタケン新潟県 トヤマケン富山県 イシカワケン石川県 フクイケン福井県 ヤマナシケン山梨県 ナガノケン長野県 ギフケン岐阜県 シズオカケン静岡県 アイチケン愛知県 ミエケン三重県 シガケン滋賀県 キョウトフ京都府 オオサカフ大阪府 ヒョウゴケン兵庫県 ナラケン奈良県 ワカヤマケン和歌山県 トットリケン鳥取県 シマネケン島根県 オカヤマケン岡山県 ヒロシマケン広島県 ヤマグチケン山口県 トクシマケン徳島県 カガワケン香川県 エヒメケン愛媛県 コウチケン高知県 フクオカケン福岡県 サガケン佐賀県 ナガサキケン長崎県 クマモトケン熊本県 オオイタケン大分県 ミヤザキケン宮崎県 カゴシマケン鹿児島県 オキナワケン沖縄県'
  .split(' ').map((s) => [s.replace(/[^ァ-ヿ]/g, ''), s.replace(/[ァ-ヿ]/g, '')])

function convert(form: FormId, a: Raw): Values {
  const tidy = (s: string) => (s ?? '').replace(/\s+/g, ' ').trim()
  const words = tidy(a.Full_Name).split(' ')
  const phone = tidy(a.Telephone).replace(/^\+(44|33|31|81)\s*0?/, '0').replace(/^\+(39|34|86)\s*/, '')
  if (form === 'CN') {
    const name = words.join('')
    const zh = PROVINCES.find(([, zh]) => a.State.startsWith(zh))
    return {
      lastName: nameToPinyin(name[0], true), firstName: nameToPinyin(name.slice(1)), state: zh?.[0] ?? '',
      city: addressToPinyin(tidy(a.City)), district: 'Shiqu', // 网站不给区县
      street: addressToPinyin(tidy(a.Address)), fullDaytimePhone: phone
    }
  }
  const v: Values = {
    firstName: words[0].slice(0, 14), lastName: (words.slice(1).join(' ') || words[0]).slice(0, 18),
    street: tidy(a.Address), city: tidy(a.City), postalCode: tidy(a.Zip_Code), mobilePhone: phone, fullDaytimePhone: phone, zipLookupCityState: tidy(a.City)
  }
  if (form === 'ca') v.state = CA[a.State] ?? ''
  if (form === 'au') v.state = AU[a.State] ?? ''
  if (form === 'jp') {
    // “ヒョウゴケン, コウベシニシク, タケノダイ, 252-1149”
    const [area, city, ...rest] = tidy(a.Address).split(/, ?/)
    Object.assign(v, { firstName: words[0], lastName: words[1] ?? words[0], state: JP.find(([kana]) => kana === area)?.[1] ?? '', city, street: rest.join(' ') })
    // 网站给的多半是座机，而 Apple 日本只收手机号
    if (!/^0[6-9]0/.test(phone)) v.mobilePhone = `090${phone.replace(/\D/g, '').slice(-8).padStart(8, '1')}`
  }
  return Object.fromEntries(fieldsOf(form).map((f) => [f.id, v[f.id] ?? '']))
}

/** 网站没有的国家：用市政厅等公共建筑的公开地址，电话只是格式正确 */
const PUBLIC: Partial<Record<FormId, Values>> = {
  ie: { street: 'City Hall, Dame Street', city: 'Dublin', county: 'Dublin', postalCode: 'D02 NP93', mobilePhone: '0851234567' },
  at: { street: 'Friedrich-Schmidt-Platz 1', city: 'Wien', postalCode: '1010', mobilePhone: '06641234567' },
  ch: { street: 'Stadthausquai 17', city: 'Zürich', postalCode: '8001', mobilePhone: '0791234567' },
  be: { street: 'Grote Markt 1', city: 'Brussel', postalCode: '1000', mobilePhone: '0470123456' },
  lu: { street: '42 Place Guillaume II', city: 'Luxembourg', postalCode: '1648', mobilePhone: '621123456' },
  pt: { street: 'Praça do Município 1', city: 'Lisboa', postalCode: '1149-014', mobilePhone: '912345678' },
  dk: { street: 'Rådhuspladsen 1', city: 'København V', postalCode: '1550', mobilePhone: '20123456' },
  no: { street: 'Rådhusplassen 1', city: 'Oslo', postalCode: '0037', mobilePhone: '40612345' },
  se: { street: 'Hantverkargatan 1', city: 'Stockholm', postalCode: '111 52', mobilePhone: '0701234567' },
  fi: { street: 'Pohjoisesplanadi 11', city: 'Helsinki', postalCode: '00170', mobilePhone: '0412345678' },
  pl: { street: 'Plac Bankowy 3', city: 'Warszawa', postalCode: '00-950', mobilePhone: '512345678' },
  ae: { street: '1 Sheikh Mohammed bin Rashid Blvd', street2: 'Downtown Dubai', city: 'Dubai', mobilePhone: '0501234567' }
}

/** 取一份能通过软件自身检查的当地地址。网站的数据偶尔缺位，最多换五份。 */
export async function sampleAddress(form: FormId, region: string, apiUrl = API, fetchImpl: typeof fetch = fetch): Promise<{ values: Values; source: string }> {
  if (!COVERED.includes(form)) return { values: { firstName: 'Alex', lastName: 'Martin', ...PUBLIC[form] }, source: '公共建筑' }
  const path = form === 'us' ? '/' : `/${form.toLowerCase()}-address`
  let why = ''
  for (let i = 0; i < 5; i++) {
    const res = await fetchImpl(apiUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path, method: 'address' }), signal: AbortSignal.timeout(12_000) })
    if (!res.ok) throw new Error(`地址网站返回 ${res.status}`)
    const values = convert(form, ((await res.json()) as { address: Raw }).address)
    const errors = validateBilling({ form, values }, region)
    if (!Object.keys(errors).length) return { values, source: 'meiguodizhi.com' }
    why = Object.entries(errors).map(([k, e]) => `${k}=${values[k]} ${e}`).join('；')
  }
  throw new Error(`连续五份地址都不合格：${why}`)
}
