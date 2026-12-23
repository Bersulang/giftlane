import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import type { Contact } from '../../shared/types'
import { EMAIL } from '../../shared/validate'
import { Text } from './ui'

const spring = { type: 'spring', stiffness: 420, damping: 34 } as const

/** 表单里的快捷选择 */
export function PickContact({ label, list, email, onPick, onAdd }: { label: string; list: Contact[]; email: string; onPick: (c: Contact) => void; onAdd: () => void }) {
  return (
    <ul className="people" aria-label={label}>
      <AnimatePresence initial={false} mode="popLayout">
        {list.slice(0, 8).map((c) => {
          const on = c.email.toLowerCase() === email.trim().toLowerCase()
          return (
            <motion.li key={c.id} layout initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.7 }} transition={spring}>
              <button type="button" className={on ? 'on' : ''} aria-pressed={on} onClick={() => onPick(c)}>
                <b>{c.name}</b>
                <span>{c.email}</span>
              </button>
            </motion.li>
          )
        })}
      </AnimatePresence>
      <motion.li layout transition={spring}><button type="button" className="add" onClick={onAdd}>添加邮箱</button></motion.li>
    </ul>
  )
}

function Editor({ mine, contact, onDone, onSaved }: { mine: boolean; contact?: Contact; onDone: () => void; onSaved: (list: Contact[]) => void }) {
  const [name, setName] = useState(contact?.name ?? '')
  const [email, setEmail] = useState(contact?.email ?? '')
  const [tried, setTried] = useState(false)
  const badName = !name.trim()
  const badEmail = !EMAIL.test(email.trim())
  return (
    <motion.form
      noValidate className="editor" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }}
      onSubmit={(e) => {
        e.preventDefault()
        setTried(true)
        if (!badName && !badEmail) void window.giftlane.saveContact({ id: contact?.id, mine, name: name.trim(), email: email.trim() }).then((l) => { onSaved(l); onDone() })
      }}
      onKeyDown={(e) => e.key === 'Escape' && onDone()}
    >
      <div className="grid">
        <Text label="名字" autoFocus maxLength={50} value={name} onChange={setName} error={tried && badName ? '填写名字' : undefined} />
        <Text label="邮箱" type="email" maxLength={70} value={email} onChange={setEmail} error={tried && badEmail ? '邮箱格式不对' : undefined} />
      </div>
      <div className="editor-row">
        <button type="submit" className="btn main small">保存</button>
        <button type="button" className="btn quiet small" onClick={onDone}>取消</button>
      </div>
    </motion.form>
  )
}

function Group({ title, mine, list, startOpen, onChange, onUse }: { title: string; mine: boolean; list: Contact[]; startOpen: boolean; onChange: (l: Contact[]) => void; onUse: (c: Contact) => void }) {
  const [editing, setEditing] = useState<number | 'new' | null>(startOpen ? 'new' : null)
  const close = () => setEditing(null)
  return (
    <section className="book" aria-label={title}>
      <header>
        <h2>{title}</h2>
        {editing !== 'new' && <button type="button" className="link" onClick={() => setEditing('new')}>添加</button>}
      </header>
      <AnimatePresence initial={false}>{editing === 'new' && <Editor key="new" mine={mine} onDone={close} onSaved={onChange} />}</AnimatePresence>
      <ul>
        <AnimatePresence initial={false}>
          {list.map((c) => (
            <motion.li key={c.id} layout="position" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 40 }} transition={spring}>
              <div className="book-row">
                <button type="button" className="book-main" onClick={() => onUse(c)} title={mine ? '用它给自己充值' : '送给对方'}>
                  <b>{c.name}</b>
                  <span>{c.email}</span>
                </button>
                <button type="button" className="link" aria-label={`修改 ${c.email}`} onClick={() => setEditing(c.id)}>修改</button>
                <button type="button" className="link" aria-label={`删除 ${c.email}`} onClick={() => void window.giftlane.deleteContact(c.id).then(onChange)}>删除</button>
              </div>
              <AnimatePresence initial={false}>{editing === c.id && <Editor key="edit" mine={mine} contact={c} onDone={close} onSaved={onChange} />}</AnimatePresence>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      {list.length === 0 && editing !== 'new' && <p className="lead">还没有保存</p>}
    </section>
  )
}

export function Contacts({ contacts, adding, onChange, onUse }: { contacts: Contact[]; adding: 'mine' | 'other' | null; onChange: (l: Contact[]) => void; onUse: (c: Contact) => void }) {
  return (
    <div>
      <h1>邮箱</h1>
      <Group title="我的邮箱" mine list={contacts.filter((c) => c.mine)} startOpen={adding === 'mine'} onChange={onChange} onUse={onUse} />
      <Group title="其他收件人" mine={false} list={contacts.filter((c) => !c.mine)} startOpen={adding === 'other'} onChange={onChange} onUse={onUse} />
    </div>
  )
}
