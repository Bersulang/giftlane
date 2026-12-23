import { describe, expect, it, vi } from 'vitest'
import { sampleAddress } from '../../src/main/address'
import { validateBilling } from '../../src/shared/validate'
import type { FormId } from '../../src/shared/forms'

const reply = (address: Record<string, string>, status = 200) => new Response(JSON.stringify({ address }), { status, headers: { 'content-type': 'application/json' } })

const US = { Full_Name: 'John Smith', Address: '1 Infinite Loop', City: 'Cupertino', State: 'California', Zip_Code: '95014', Telephone: '(408) 555-0100' }

describe('自动账单地址', () => {
  it('按礼品卡地区请求对应国家的接口并转成当地表单格式', async () => {
    const bodies: unknown[] = []
    const fake = vi.fn(async (_url: unknown, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)))
      return reply(US)
    }) as unknown as typeof fetch
    const { values, source } = await sampleAddress('us', 'us', 'https://example.test/dz', fake)
    expect(bodies).toEqual([{ path: '/', method: 'address' }])
    expect(source).toBe('meiguodizhi.com')
    expect(values).toMatchObject({ firstName: 'John', lastName: 'Smith', street: '1 Infinite Loop', postalCode: '95014', zipLookupCityState: 'Cupertino', fullDaytimePhone: '(408) 555-0100' })
    expect(validateBilling({ form: 'us', values }, 'us')).toEqual({})

    const caFake = vi.fn(async () => reply({ ...US, Full_Name: 'Lei Li', City: 'Toronto', State: 'Ontario', Zip_Code: 'M5V2T6', Telephone: '4165550100' })) as unknown as typeof fetch
    const ca = await sampleAddress('ca', 'ca', 'https://example.test/dz', caFake)
    expect(ca.values).toMatchObject({ state: 'ON', postalCode: 'M5V2T6' })
    expect(validateBilling({ form: 'ca', values: ca.values }, 'ca')).toEqual({})
  })

  it('日本地址用汉字都道府县并保证手机号格式', async () => {
    const fake = vi.fn(async () => reply({
      Full_Name: '花子 山田', Address: 'トウキョウト, 千代田区, 千代田1-1', City: '', State: '', Zip_Code: '100-0001', Telephone: '03-1234-5678'
    })) as unknown as typeof fetch
    const { values } = await sampleAddress('jp', 'jp', 'https://example.test/dz', fake)
    expect(values).toMatchObject({ firstName: '花子', lastName: '山田', state: '東京都', city: '千代田区', street: '千代田1-1', postalCode: '100-0001', mobilePhone: '09012345678' })
    expect(validateBilling({ form: 'jp', values }, 'jp')).toEqual({})
  })

  it('数据缺位时最多重试换五份，全部不合格则报错；HTTP 错误立即抛出', async () => {
    const bad = { ...US, Telephone: '123' }
    let n = 0
    const flaky = vi.fn(async () => ++n < 3 ? reply(bad) : reply(US)) as unknown as typeof fetch
    const ok = await sampleAddress('us', 'us', 'https://example.test/dz', flaky)
    expect(ok.values.street).toBe('1 Infinite Loop')
    expect(flaky).toHaveBeenCalledTimes(3)

    const alwaysBad = vi.fn(async () => reply(bad)) as unknown as typeof fetch
    await expect(sampleAddress('us', 'us', 'https://example.test/dz', alwaysBad)).rejects.toThrow('连续五份地址都不合格')
    expect(alwaysBad).toHaveBeenCalledTimes(5)

    const down = vi.fn(async () => reply(US, 503)) as unknown as typeof fetch
    await expect(sampleAddress('us', 'us', 'https://example.test/dz', down)).rejects.toThrow('地址网站返回 503')
    expect(down).toHaveBeenCalledTimes(1)
  })

  it('网站未覆盖的地区沿用公共建筑兜底地址，且能通过校验', async () => {
    const fake = vi.fn() as unknown as typeof fetch
    for (const form of ['ie', 'at', 'ch', 'be', 'lu', 'pt', 'dk', 'no', 'se', 'fi', 'pl', 'ae'] as FormId[]) {
      const { values, source } = await sampleAddress(form, form, 'https://example.test/dz', fake)
      expect(source).toBe('公共建筑')
      expect(validateBilling({ form, values }, form), form).toEqual({})
    }
    expect(fake).not.toHaveBeenCalled()
  })
})
