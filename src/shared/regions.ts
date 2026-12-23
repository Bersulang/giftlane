export type RegionId =
  | 'us' | 'ca'
  | 'uk' | 'ie' | 'de' | 'at' | 'ch' | 'fr' | 'be' | 'nl' | 'lu' | 'it' | 'es' | 'pt' | 'dk' | 'no' | 'se' | 'fi' | 'pl'
  | 'jp' | 'au' | 'ae'

export interface Region {
  id: RegionId
  name: string
  /** apple.com 后面的地区路径 */
  path: string
  /** 显示金额时的前缀 */
  symbol: string
  presets: [number, number, number]
  min: number
  max: number
  /** 官网用小数点的地区可以填到分；用小数逗号或没有小数的地区只收整数 */
  cents: boolean
  /** “中国”在这个地区账单国家列表里的写法。没有表示只能填当地地址 */
  china?: string
}

const at = (id: RegionId, name: string, symbol: string, presets: [number, number, number], min: number, max: number, more: Partial<Region> = {}): Region =>
  ({ id, name, path: `/${id}`, symbol, presets, min, max, cents: false, ...more })

/** 只列官网有电子礼品卡、并且能充 App Store 余额的地区。2026-12-23 逐个核对。 */
export const GROUPS: [string, Region[]][] = [
  ['北美', [
    at('us', '美国', '$', [25, 50, 100], 10, 2000, { path: '', cents: true, china: 'China' }),
    at('ca', '加拿大', 'C$', [25, 50, 100], 10, 2000, { cents: true, china: 'China' })
  ]],
  ['亚太和中东', [
    at('jp', '日本', '¥', [3000, 5000, 10000], 1000, 250000),
    at('au', '澳大利亚', 'A$', [30, 50, 100], 10, 3000, { cents: true }),
    at('ae', '阿联酋', 'AED ', [100, 250, 500], 50, 5000, { cents: true })
  ]],
  ['欧洲', [
    at('uk', '英国', '£', [25, 50, 100], 10, 500, { cents: true, china: 'China' }),
    at('ie', '爱尔兰', '€', [25, 50, 100], 10, 250, { cents: true, china: 'China' }),
    at('de', '德国', '€', [25, 50, 100], 10, 250, { china: 'China' }),
    at('fr', '法国', '€', [25, 50, 100], 10, 150, { china: 'Chine' }),
    at('it', '意大利', '€', [25, 50, 100], 10, 250, { china: 'Cina' }),
    at('es', '西班牙', '€', [25, 50, 100], 10, 250, { china: 'China' }),
    at('nl', '荷兰', '€', [25, 50, 100], 10, 250, { china: 'China' }),
    at('be', '比利时', '€', [25, 50, 100], 10, 250, { path: '/be-nl', china: 'China' }),
    at('lu', '卢森堡', '€', [25, 50, 100], 10, 250, { china: 'Chine' }),
    at('at', '奥地利', '€', [25, 50, 100], 10, 250, { china: 'China' }),
    at('ch', '瑞士', 'CHF ', [25, 50, 100], 10, 250, { path: '/ch-de', cents: true, china: 'China' }),
    at('pt', '葡萄牙', '€', [25, 50, 100], 10, 250, { china: 'China' }),
    at('dk', '丹麦', 'DKK ', [250, 500, 1000], 10, 2000, { china: 'Kina' }),
    at('no', '挪威', 'NOK ', [250, 500, 1000], 10, 2500, { china: 'Kina' }),
    at('se', '瑞典', 'SEK ', [250, 500, 1000], 10, 5000, { china: 'Kina' }),
    at('fi', '芬兰', '€', [25, 50, 100], 10, 250, { china: 'Kiina' }),
    at('pl', '波兰', 'PLN ', [100, 200, 300], 10, 1000, { china: 'Chiny' })
  ]]
]
export const REGIONS: Region[] = GROUPS.flatMap(([, list]) => list)

/** 买不了的地区和原因 */
export const UNAVAILABLE: [string, string][] = [
  ['土耳其、韩国、新加坡、印度、墨西哥、巴西', '官网不卖电子礼品卡'],
  ['沙特', '城市要在官网上搜索选择，暂时没适配'],
  ['香港、台湾、新西兰、泰国、马来西亚、菲律宾、捷克、匈牙利、智利', '官网的卡不能充 App Store']
]

export const regionOf = (id: string): Region => REGIONS.find((r) => r.id === id) ?? REGIONS[0]

export const money = (n: number, region: string) =>
  `${regionOf(region).symbol}${n.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`
