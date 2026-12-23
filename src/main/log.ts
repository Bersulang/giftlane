import { mkdir, readdir, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const KEEP = 30
const NAME = /^stop-\d{8}-\d{6}(-\d+)?\.txt$/

/** 去掉可能认出人的内容：邮箱、数字（卡号、电话、门牌、订单号）、引号里用户填的原文 */
export const scrub = (s: string) => s.replace(/[\w.+-]+@[\w.-]+/g, '<email>').replace(/“[^”]*”/g, '“…”').replace(/\d/g, '#')

/** 每次没买成各存一份，只留最近 30 份。文件名是停下的时间。 */
export async function saveStop(dir: string, text: string, now = new Date()): Promise<string> {
  await mkdir(dir, { recursive: true })
  const two = (n: number) => String(n).padStart(2, '0')
  const base = `stop-${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`
  for (let i = 1; ; i++) {
    const file = join(dir, `${base}${i > 1 ? `-${i}` : ''}.txt`)
    try {
      await writeFile(file, text, { flag: 'wx' }) // 已有同名文件就换个名字，绝不覆盖
      const old = (await readdir(dir)).filter((f) => NAME.test(f)).sort().slice(0, -KEEP)
      await Promise.all(old.map((f) => unlink(join(dir, f)).catch(() => {})))
      return file
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST' || i > 9) throw e
    }
  }
}
