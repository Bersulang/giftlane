import { app } from 'electron'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { PageDriver } from '../../src/main/flow/driver'
import { runOrder } from '../../src/main/flow/run'
import type { FormId } from '../../src/shared/forms'
import { money, REGIONS } from '../../src/shared/regions'
import type { StartRequest } from '../../src/shared/types'
import { sampleAddress } from './address'

// 在真实的 Apple 官网走到填银行卡之前就停。没有卡信息，也不会点“继续”或“下单”。
// 用法：npm run test:live              22 个地区的当地地址
//       npm run test:live -- us jp     只跑这几个
//       npm run test:live -- de-cn     德国区配中国地址
const out = resolve(__dirname, '../../test-artifacts/live')
mkdirSync(out, { recursive: true })
app.setPath('userData', join(out, 'profile'))
app.on('window-all-closed', () => {})
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const REACHED = 'REACHED_CARD'
const MAIL = 'k7qw2x9m4p@outlook.com'

async function one(tag: string): Promise<boolean> {
  const region = REGIONS.find((r) => r.id === tag.split('-')[0])!
  const form: FormId = tag.endsWith('-cn') ? 'CN' : region.id
  const t0 = Date.now()
  const say = (ok: boolean, text: string) => {
    console.log(`${ok ? '通过' : '失败'}  ${tag.padEnd(6)} ${((Date.now() - t0) / 1000).toFixed(0).padStart(3)}s  ${text}`)
    return ok
  }
  let sample
  try {
    sample = await sampleAddress(form, region.id)
  } catch (e) {
    return say(false, `取地址失败：${(e as Error).message}`)
  }
  const d = new PageDriver((u) => u.protocol === 'https:' && u.hostname.endsWith('.apple.com'), tag)
  const order = {
    region: region.id, amount: region.presets[0], toName: 'Test Person', toEmail: MAIL, fromName: 'Test Person', fromEmail: MAIL,
    message: '', contactEmail: MAIL, billing: { form, values: sample.values },
    // 一读到卡号就中断，保证后面的步骤不可能执行
    card: { get number(): string { throw new Error(REACHED) }, expiry: '', cvv: '' }
  } as StartRequest
  let refused = 0
  let end = ''
  try {
    await runOrder(d, order, 'https://www.apple.com', {
      signal: new AbortController().signal, step() {}, attention() {},
      refused: async () => ++refused < 2,
      submitting() { throw new Error('试跑不允许下单') }
    })
  } catch (e) {
    end = (e as Error).message
  }
  await sleep(700)
  const js = <T>(code: string) => d.win.webContents.executeJavaScript(code) as Promise<T>
  const values = await js<Record<string, string>>(`Object.fromEntries([...document.querySelectorAll('input[data-autom^=form-field],select[data-autom^=form-field]')].map(e=>[e.dataset.autom.slice(11),e.value]))`)
  const errors = await js<string[]>(`[...document.querySelectorAll('[aria-invalid=true]')].map(e=>(e.name||e.id)+' '+(document.getElementById((e.getAttribute('aria-describedby')||'').split(' ')[0])?.innerText||'')).concat([...document.querySelectorAll('.form-message-error,.is-error')].map(e=>e.innerText.trim()).filter(Boolean))`)
  writeFileSync(join(out, `${tag}.png`), (await d.win.webContents.capturePage()).toPNG())
  d.destroy()
  // 填进去的和取到的逐项比对，忽略 Apple 自动加的格式
  const plain = (s = '') => s.replace(/[\s()+,.-]/g, '').toLowerCase()
  const wrong = Object.entries(sample.values).filter(([k, v]) => v && !(k === 'zipLookupCityState' ? plain(values[k]).startsWith(plain(v)) : plain(`${k === 'mobilePhone' ? values.mobilePhoneAreaCode ?? '' : ''}${values[k]}`).endsWith(plain(v)))).map(([k, v]) => `${k}: 要填 ${v}，页面是 ${values[k]}`)
  const shown = Object.values(sample.values).filter(Boolean).join(' | ')
  const note = refused ? `（被退回 ${refused} 次）` : ''
  const problems = [...(end === REACHED ? [] : [end]), ...errors, ...wrong]
  return say(!problems.length, `${money(order.amount, region.id)}${note} ${sample.source}：${shown}${problems.length ? `\n      问题：${problems.join('；')}` : ''}`)
}

void app.whenReady().then(async () => {
  const known = REGIONS.flatMap((r) => [r.id, ...(r.china ? [`${r.id}-cn`] : [])]) as string[]
  const asked = process.argv.slice(2).filter((a) => known.includes(a))
  const tags = asked.length ? asked : REGIONS.map((r) => r.id as string)
  let bad = 0
  // 一次三个，批次之间歇一会儿，避免给两边网站添负担
  for (let i = 0; i < tags.length; i += 3) {
    if (i) await sleep(8000)
    bad += (await Promise.all(tags.slice(i, i + 3).map(one))).filter((ok) => !ok).length
  }
  console.log(`共 ${tags.length} 个，失败 ${bad} 个。截图在 test-artifacts/live`)
  app.exit(bad ? 1 : 0)
})
