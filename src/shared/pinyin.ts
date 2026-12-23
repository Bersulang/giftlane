import { pinyin } from 'pinyin-pro'

export const hasChinese = (s: string) => /[\u3400-\u9fff]/.test(s)

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const spell = (s: string, surname = false) =>
  cap(pinyin(s, { toneType: 'none', type: 'array', v: true, ...(surname ? { surname: 'head' as const } : {}) }).join('').replace(/ü/g, 'v'))

/** 姓名：整体连写，首字母大写 */
export const nameToPinyin = (s: string, surname = false) => (hasChinese(s) ? spell(s.replace(/\s/g, ''), surname) : s)

/** 地址：按 路/街/号/栋 等断开。“建国路88号” → “Jianguo Lu 88 Hao” */
export function addressToPinyin(s: string): string {
  if (!hasChinese(s)) return s
  const parts = s.match(/[\u3400-\u9fff]+|[^\u3400-\u9fff]+/g) ?? []
  return parts
    .flatMap((p) => {
      if (!hasChinese(p)) return [p.replace(/[，、。；：（）【】]/g, ' ').trim()]
      return (p.match(/街道|单元|小区|大道|大厦|花园|[省市区县镇乡村路街巷弄号栋幢楼层室座]|[^省市区县镇乡村路街巷弄号栋幢楼层室座单小大花]+|./g) ?? []).map((w) => spell(w))
    })
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
}
