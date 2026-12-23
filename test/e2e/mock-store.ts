import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

export type Scenario = 'ok' | 'no-total' | 'foreign-error' | 'refused' | 'refused-once' | 'declined' | 'bounced' | 'bounced-text' | 'silent' | 'wrong-total' | 'bag-mismatch' | 'bad-card' | 'bank-frame' | 'bank-redirect' | 'layout-changed'

/** 各地区官网的差异，按真实页面抄录 */
interface Shop {
  presets: number[]
  /** 先选寄送方式，还是先选款式 */
  mail?: boolean
  show(n: number): string
  item: string
  home: string
  china?: string
  local: string[]
  place: string
  thanks: string
}
const PLAIN = ['firstName', 'lastName', 'street', 'street2', 'postalCode', 'city', 'emailAddress', 'mobilePhone']
const en = { presets: [25, 50, 100], item: 'Apple Gift Card by Email', china: 'China', local: PLAIN, place: 'Place Your Order', thanks: 'Thank you for your order.' }
const comma = (n: number) => n.toFixed(2).replace('.', ',')
const SHOPS: Record<string, Shop> = {
  '': { ...en, mail: true, show: (n) => `$${n.toFixed(2)}`, home: 'United States', local: ['firstName', 'lastName', 'street', 'street2', 'postalCode', 'zipLookupCityState', 'emailAddress', 'fullDaytimePhone'] },
  '/ca': { ...en, mail: true, show: (n) => `$${n.toFixed(2)}`, home: 'Canada', local: ['firstName', 'lastName', 'street', 'street2', 'city', 'state', 'postalCode', 'emailAddress', 'mobilePhoneAreaCode', 'mobilePhone'] },
  '/uk': { ...en, show: (n) => `£${n.toFixed(2)}`, home: 'United Kingdom', local: ['firstName', 'lastName', 'lookup', 'emailAddress', 'mobilePhone'] },
  '/de': { ...en, show: (n) => `${comma(n)}\u00a0€`, item: 'Apple Gift Card per E-Mail', home: 'Deutschland', place: 'Jetzt kaufen', thanks: 'Vielen Dank für deine Bestellung.' },
  '/fr': { ...en, show: (n) => `${comma(n)}\u00a0€`, item: 'Apple Gift Card par e-mail', home: 'France', china: 'Chine', place: 'Payer', thanks: 'Merci.' },
  '/jp': { ...en, presets: [3000, 5000, 10000], show: (n) => `${n.toLocaleString('en-US')}円`, item: 'Eメールで贈るAppleギフトカード', home: '日本', china: undefined, local: ['lastName', 'firstName', 'postalCode', 'state', 'city', 'street', 'street2', 'emailAddress', 'mobilePhone'], place: '注文する', thanks: 'ご注文ありがとうございます。' }
}

export interface MockStore {
  origin: string
  /** 每次点“下单”记一条 */
  placed: Record<string, string>[]
  posts: Record<string, string>[]
  /** 加入购物袋时提交的内容 */
  carts: Record<string, string>[]
  /** 打开过的页面路径 */
  visits: string[]
  /** 查单页显示的状态，测试里可以改 */
  tracking: { status: string }
  /** 查单时提交的内容 */
  lookups: Record<string, string>[]
  /** 第三方地址生成服务：请求过的 path 列表，以及 fail 开关 */
  address: { calls: string[]; fail: boolean }
  close(): Promise<void>
}

interface RawAddress { Full_Name: string; Address: string; City: string; State: string; Zip_Code: string; Telephone: string }
const ADDRESSES: Record<string, RawAddress> = {
  '/': { Full_Name: 'John Smith', Address: '1 Infinite Loop', City: 'Cupertino', State: 'California', Zip_Code: '95014', Telephone: '(408) 555-0100' },
  '/ca-address': { Full_Name: 'Lei Li', Address: '1 King St W', City: 'Toronto', State: 'Ontario', Zip_Code: 'M5V 2T6', Telephone: '416-555-0100' },
  '/uk-address': { Full_Name: 'James Smith', Address: '10 Downing St', City: 'London', State: 'England', Zip_Code: 'SW1A 1AA', Telephone: '+44 7400 123456' },
  '/de-address': { Full_Name: 'Anna Mueller', Address: 'Hauptstr. 5', City: 'Berlin', State: 'Berlin', Zip_Code: '10115', Telephone: '0151 23456789' },
  '/fr-address': { Full_Name: 'Marie Curie', Address: '1 Rue de Rivoli', City: 'Paris', State: 'IDF', Zip_Code: '75001', Telephone: '+33 6 12345678' },
  '/it-address': { Full_Name: 'Marco Rossi', Address: 'Via Roma 10', City: 'Milano', State: 'MI', Zip_Code: '20121', Telephone: '+39 333 1234567' },
  '/es-address': { Full_Name: 'Ana Garcia', Address: 'Calle Mayor 1', City: 'Madrid', State: 'Madrid', Zip_Code: '28001', Telephone: '+34 612345678' },
  '/nl-address': { Full_Name: 'Jan Jansen', Address: 'Damrak 1', City: 'Amsterdam', State: 'NH', Zip_Code: '1012 AB', Telephone: '0612345678' },
  '/jp-address': { Full_Name: '花子 山田', Address: 'トウキョウト, 千代田区, 千代田1-1', City: '', State: '', Zip_Code: '100-0001', Telephone: '03-1234-5678' },
  '/au-address': { Full_Name: 'Jack Wilson', Address: '1 George St', City: 'Sydney', State: 'New South Wales', Zip_Code: '2000', Telephone: '+61 412 345 678' }
}

const page = (title: string, body: string, script: string) => `<!doctype html><meta charset=utf-8><title>${title}</title>
<style>body{font:16px sans-serif;padding:24px}input,button,select,textarea{display:block;margin:6px 0;padding:8px}</style><main>${body}</main>
<script>const $=s=>document.querySelector(s),A=n=>$('[data-autom="'+n+'"]'),later=(f,ms=350)=>setTimeout(f,ms);${script}</script>`
const input = (autom: string, extra = '') => `<input data-autom="${autom}" ${extra}>`

/** 按 2026-12-23 的 Apple 官网结构仿制：同样的 data-autom、逐步解锁、异步刷新会清空输入。 */
export async function mockStore(scenario: Scenario): Promise<MockStore> {
  const placed: Record<string, string>[] = []
  const posts: Record<string, string>[] = []
  const carts: Record<string, string>[] = []
  const visits: string[] = []
  const lookups: Record<string, string>[] = []
  const tracking = { status: 'Processing' }
  const address = { calls: [] as string[], fail: false }
  let cart: Record<string, string> | null = null
  let refusals = 0
  let refused: Record<string, string> | null = null
  let origin = ''
  let bank = ''

  const gift = (base: string) => page('Buy', `
    ${!SHOPS[base].mail ? '<label>Holiday<input type=radio name=dimensionGiftCardTheme id=start></label><label>Gold<input type=radio name=dimensionGiftCardTheme></label>'
      : `<label>Email<input type=radio name=type id=start data-autom="${scenario === 'layout-changed' ? 'renamed' : 'send-giftcard-via-electronic'}"></label><label>Holiday<input type=radio name=${scenario === 'layout-changed' ? 'theme' : 'dimensionGiftCardTheme'} ${refusals ? 'checked' : ''}></label>`}
    ${[...SHOPS[base].presets, 'custom'].map((a) => `<label>${a}<input type=radio name=giftcard-amount value=${a} disabled data-autom="choose-amount-${a}"></label>`).join('')}
    ${input('choose-amount-custom-text', 'disabled')}
    ${['toName', 'toEmail', 'fromName', 'fromEmail'].map((n) => input(n, `placeholder=${n} disabled`)).join('')}
    <label>Add<input type=radio name=giftcard-message data-autom=add-message disabled></label>
    <label>No<input type=radio name=giftcard-message data-autom=no-message disabled></label><div id=dialog></div>
    <form method=post action=${base}/shop/add><div id=hidden></div><button type=submit data-autom=add-to-cart disabled>Add to Bag</button></form>`, `
    let amount=0,wiped=false,msg='';
    const names=['toName','toEmail','fromName','fromEmail'];
    const unlock=()=>later(()=>names.forEach(n=>A(n).disabled=false));
    // 首次点击会被还没就绪的页面吞掉
    let ready=false;later(()=>ready=true,500);
    const mail=$('#start');
    if(mail)mail.onclick=()=>{if(ready)later(()=>[${SHOPS[base].presets},'custom'].forEach(a=>A('choose-amount-'+a).disabled=false))};
    [${SHOPS[base].presets}].forEach(a=>A('choose-amount-'+a).onclick=()=>{if(stuck)return;amount=a;unlock()});
    // 被退回之后，真实页面会带着上次的选择打开，过一会儿自己恢复收件人一栏；恢复之前去点就会一直卡住
    let stuck=${refusals ? Number(refused?.amount) : 0};if(stuck){let early=false;document.addEventListener('mousedown',()=>{if(stuck)early=true},true);
      $('#start').checked=true;A('choose-amount-'+stuck).checked=true;[...document.querySelectorAll('[data-autom^=choose-amount]')].forEach(e=>e.disabled=e.type!=='radio');
      later(()=>{if(early)return;amount=stuck;stuck=0;unlock()},1500)}
    A('choose-amount-custom').onclick=()=>{amount=0;later(()=>{A('choose-amount-custom-text').disabled=false})};
    // 只认真实按键离开输入框，并且第一次会被异步刷新清空
    A('choose-amount-custom-text').addEventListener('keydown',e=>{if(e.key!=='Tab'||!e.isTrusted)return;const v=e.target.value;
      if(!wiped){wiped=true;later(()=>e.target.value='',120);return}amount=Number(v);unlock()});
    names.forEach(n=>A(n).addEventListener('focusout',()=>{if(names.every(x=>A(x).value)&&/@/.test(A('toEmail').value))later(()=>{A('add-message').disabled=A('no-message').disabled=false})}));
    const arm=()=>later(()=>{const v={amount:amount,giftMsg:msg};names.forEach(n=>v[n]=A(n).value);
      $('#hidden').innerHTML='';for(const k in v){const i=document.createElement('input');i.type='hidden';i.name=k;i.value=v[k];$('#hidden').append(i)}A('add-to-cart').disabled=false});
    A('no-message').onclick=arm;
    // 真实页面的这个按钮不理会脚本触发的点击
    let real=false;document.addEventListener('mousedown',e=>{real=e.isTrusted},true);
    A('add-message').onclick=e=>{e.preventDefault();if(!real)return;$('#dialog').innerHTML='<div role=dialog><textarea data-autom=giftcard-msg-textarea></textarea><button type=button data-autom=giftcard-msg-save disabled>Save</button></div>';
      $('textarea').oninput=()=>A('giftcard-msg-save').disabled=false;A('giftcard-msg-save').onclick=()=>{msg=$('textarea').value;arm()}};`)

  const bag = (base: string) => page('Bag', `<h1 data-autom=bag-header>Your bag</h1><ol data-autom=bag-items><li><a data-autom=bag-item-name>${SHOPS[base].item}</a>
    <select data-autom=item-quantity-dropdown><option ${scenario === 'bag-mismatch' ? '' : 'selected'}>1</option><option ${scenario === 'bag-mismatch' ? 'selected' : ''}>2</option></select></li></ol>
    <div data-autom=bagtotalvalue>${SHOPS[base].show(Number(cart?.amount))}</div><button style="display:none" data-autom=checkout>Hidden</button><button data-autom=checkout id=go>Check Out</button>`,
    `$('#go').onclick=()=>later(()=>location.href='${base}/shop/signIn?x=1',300)`)

  const signIn = (base: string) => page('Sign in', `<button data-autom=guest-checkout-btn>Continue as Guest</button>`, `A('guest-checkout-btn').onclick=()=>later(()=>location.href='${base}/shop/checkout?_s=Billing-init',250)`)

  const checkout = (base: string, step: string) => {
    const shop = SHOPS[base]
    const total = shop.show(Number(cart?.amount) + (scenario === 'wrong-total' ? 5 : 0))
    return page('Checkout', `<button data-autom=companionbar-button>Show Order Summary: ${total}</button><div id=box></div>`, `
      const total='${total}',scenario='${scenario}';
      const cn=['lastName','firstName','state','city','district','street','street2','fullDaytimePhone','emailAddress'],local=${JSON.stringify(shop.local)},china='${shop.china}',home='${shop.home}';
      let country=home;
      const box=n=>n==='lookup'?'<input required data-autom=form-field-addressLookupWithPostalCode><button type=button data-autom=form-field-enterAddressManually>Enter address manually</button><div id=manual></div>'
        :n==='state'&&home!=='Canada'?'<select data-autom=form-field-state><option value="null">Select</option>'+(home==='日本'?['北海道','東京都']:['Anhui','Shanghai','Beijing']).map(x=>'<option>'+x).join('')+'</select>'
        :n==='zipLookupCityState'?'<select disabled data-autom=form-field-zipLookupCityState></select>':'<input placeholder='+n+' data-autom=form-field-'+n+'>';
      const fields=()=>{$('#addr').innerHTML=(country===china?cn:local).map(box).join('');
        const m=A('form-field-enterAddressManually');if(m)m.onclick=()=>later(()=>{$('#manual').innerHTML=['street','street2','city','postalCode'].map(box).join('')});
        const z=A('form-field-postalCode');if(z&&A('form-field-zipLookupCityState'))z.addEventListener('focusout',()=>later(()=>{const s=A('form-field-zipLookupCityState');s.innerHTML='<option value="Cupertino, CA">Cupertino, CA</option><option>Other</option>';s.disabled=false}))};
      const post=(u,d)=>fetch(u,{method:'POST',body:new URLSearchParams(d)});
      const billing=()=>{$('#box').innerHTML='<input type=radio data-autom=checkout-billingOptions-CREDIT><div id=form></div><button data-autom=continue-button-review>Continue</button>';
        A('checkout-billingOptions-CREDIT').onclick=()=>later(()=>{if($('#addr'))return;$('#form').innerHTML='<input data-autom=card-number-input><input data-autom=expiration-input><input data-autom=security-code-input><input role=combobox data-autom=form-field-countryCode value="'+home+'" '+(china==='undefined'?'disabled':'')+'><ul role=listbox></ul><div id=addr></div>';fields();
          const e=A('expiration-input');e.oninput=()=>{const d=e.value.replace(/\\D/g,'');e.value=d.length>2?d.slice(0,2)+'/'+d.slice(2):d};
          A('form-field-countryCode').onkeydown=k=>{if(k.key==='ArrowDown'){$('[role=listbox]').innerHTML=['Canada',china,'Croatia'].map(x=>'<li role=option>'+x+'</li>').join('');document.querySelectorAll('[role=option]').forEach(o=>o.onclick=()=>{$('[role=listbox]').innerHTML='';A('form-field-countryCode').value=country=o.textContent;later(fields,300)})}}});
        A('continue-button-review').onclick=()=>{const d={};document.querySelectorAll('#form input,#form select').forEach(i=>d[i.dataset.autom]=i.value);post('/billing',d);
          later(()=>{if(scenario==='bad-card')$('#form').insertAdjacentHTML('beforeend','<div role=alert>Enter a valid card number.</div>');
            else if(scenario==='bank-redirect')location.href='${bank}/verify';else if(scenario==='bank-frame')frame(review);else review()},400)}};
      const frame=next=>{$('#box').innerHTML='<iframe src="/bank" width=420 height=320></iframe>';window.onmessage=()=>{$('iframe').remove();next()}};
      // 真实的核对页没有顶部的金额按钮，总额在合计那一行；小计和运费不能当成总额
      const review=()=>{A('companionbar-button')?.remove();$('#box').innerHTML='<div class=rs-review-summary><h2>Your Total</h2><div class=rs-summary-labelandvaluecontainer><span>Subtotal</span><div class=rs-summary-value>${shop.show(Number(cart?.amount) + 1)}</div></div><div class="rs-summary-labelandvaluecontainer rs-summary-total"><span>Total</span><div class=rs-summary-value>'+(scenario==='no-total'?'':total)+'</div></div></div><label><input type=checkbox id=x.termsAndConditions>Terms</label><button data-autom=continue-button-placeOrder id=place>${shop.place}</button><div id=out></div>';
        $('#place').onclick=()=>{post('/place',{terms:$('input').checked});$('#place').disabled=true;later(()=>{if(scenario==='declined'){$('#out').innerHTML='<div role=alert>Your payment authorization failed. Your card was declined.</div>';$('#place').disabled=false}
          // 2026-12-23 真实遇到的拒付：没有 role=alert，直接回到填卡页
          else if(scenario.startsWith('bounced')){billing();A('checkout-billingOptions-CREDIT').click();if(scenario==='bounced-text')$('#box').insertAdjacentHTML('beforeend','<div><p>Your payment could not be authorized.</p></div>')}
          else if(scenario==='foreign-error'){$('#out').innerHTML='<div role=alert>Une erreur est survenue.</div>';$('#place').disabled=false}
          else if(scenario!=='silent')$('main').innerHTML='<h1>${shop.thanks}</h1><p>W1234567890</p>'},700)}};
      ${step === 'review' ? 'review()' : 'billing()'}`)
  }

  // 查单页的字段名和报错方式按 2026-12-23 的官网；查到之后的订单页没见过，结构是推测的
  const find = (base: string, bad: boolean) => page('Find your Order', `<h1>Find your order.</h1>${bad ? '<div class="form-alert is-error">The information you entered does not match our records. Please try again.</div>' : ''}
    <form method=post action=${base}/shop/lookup>${input('order-lookup-order-number', 'name=number')}${input('order-lookup-email', 'type=email name=email')}<button data-autom=order-lookup-submit-button>Continue</button></form>`, '')
  const order = () => page('Order', `<h1>Order Details</h1>${tracking.status.includes('>') ? tracking.status.split('>').map((s) => `<p${s.startsWith('*') ? ' aria-current=step' : ''}>${s.replace('*', '')}</p>`).join('') : `<div class=rs-order-status><h2 class=order-status-title>${tracking.status}</h2></div>`}<p>Apple Gift Card by Email</p><button>Cancel order</button>`, '')

  const raw = async (req: AsyncIterable<Buffer>) => {
    let s = ''
    for await (const c of req) s += c
    return s
  }
  const read = async (req: AsyncIterable<Buffer>) => Object.fromEntries(new URLSearchParams(await raw(req)))
  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://x')
    const base = /^\/(ca|uk|de|fr|jp)(?=\/)/.exec(url.pathname)?.[0] ?? ''
    const path = url.pathname.slice(base.length)
    const html = (s: string) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(s)
    if (req.method === 'POST') {
      if (url.pathname === '/address') {
        const body = JSON.parse(await raw(req)) as { path: string }
        address.calls.push(body.path)
        if (address.fail) return res.writeHead(503).end('unavailable')
        const rawAddr = ADDRESSES[body.path]
        if (!rawAddr) return res.writeHead(404).end('unknown path')
        return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ address: rawAddr }))
      }
      const body = await read(req)
      if (path === '/shop/add') {
        if (scenario === 'refused' || (scenario === 'refused-once' && !refusals++)) return (refused = body), res.writeHead(303, { location: `${base}/shop/buy-giftcard/giftcard` }).end()
        carts.push((cart = body))
        return res.writeHead(303, { location: `${base}/shop/bag` }).end()
      }
      if (path === '/shop/lookup') {
        lookups.push(body)
        const ok = body.number === 'W1234567890' && placed.length > 0 && tracking.status
        return res.writeHead(303, { location: ok ? `${base}/shop/order/guest/W1234567890/token` : `${base}/shop/signIn/orders?bad=1` }).end()
      }
      ;(url.pathname === '/place' ? placed : posts).push(body)
      return res.end()
    }
    if (path.startsWith('/shop/')) visits.push(url.pathname)
    if (path.startsWith('/shop/order/guest/')) return html(order())
    switch (path) {
      case '/shop/order/list': return res.writeHead(302, { location: `${base}/shop/signIn/orders` }).end()
      case '/shop/signIn/orders': return html(find(base, url.searchParams.has('bad')))
      case '/shop/buy-giftcard/giftcard': return html(gift(base))
      case '/shop/bag': return html(bag(base))
      case '/shop/signIn': return html(signIn(base))
      case '/shop/checkout': return html(checkout(base, url.searchParams.get('_s') ?? ''))
      case '/bank': return html('<h1>Bank</h1><button id=ok onclick="parent.postMessage(1)">Approve</button><script>setTimeout(()=>ok.click(),3000)</script>')
      default: return res.writeHead(404).end()
    }
  })
  const other = createServer((_, res) => res.writeHead(200, { 'content-type': 'text/html' }).end(`<h1>Bank</h1><script>setTimeout(()=>location.href='${origin}/shop/checkout?_s=review',3000)</script>`))
  const listen = (s: Server) => new Promise<string>((r) => s.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${(s.address() as AddressInfo).port}`)))
  origin = await listen(server)
  bank = await listen(other)
  const stop = (s: Server) => new Promise<void>((r) => { s.closeAllConnections(); s.close(() => r()) })
  return { get origin() { return origin }, placed, posts, carts, visits, tracking, lookups, address, close: async () => { await Promise.all([stop(server), stop(other)]) } }
}
