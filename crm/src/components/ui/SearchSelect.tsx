// Campo de seleção com busca: digita parte do texto (código, nome, CNPJ...) e escolhe na lista filtrada.
// Substitui <select> com listas longas (clientes, contratos, OS) — funciona com mouse, teclado e toque.
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { ChevronDown, Search, X } from 'lucide-react'

export type SearchOption = { value: string; label: string; hint?: string }

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const MAX_VISIBLE = 80

export function SearchSelect({
  value, onChange, options, placeholder = 'Digite para buscar', emptyLabel = 'Selecione', required = false, disabled = false, className = '', ariaLabel,
}: {
  value: string
  onChange: (value: string) => void
  options: SearchOption[]
  placeholder?: string
  /** Texto da opção vazia (ex.: "Não vincular"). Use null para não oferecer limpar. */
  emptyLabel?: string | null
  required?: boolean
  disabled?: boolean
  className?: string
  ariaLabel?: string
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const listId = useId()
  const selected = options.find(o => o.value === value)

  const filtered = useMemo(() => {
    const terms = norm(query).split(/\s+/).filter(Boolean)
    // busca também só pelos dígitos (ex.: "1033" acha "00001033/2026", CNPJ sem pontuação)
    const digits = query.replace(/\D/g, '')
    const hits = terms.length
      ? options.filter(o => {
          const text = norm(`${o.label} ${o.hint ?? ''}`)
          return terms.every(t => text.includes(t)) || (digits.length >= 3 && text.replace(/\D/g, '').includes(digits))
        })
      : options
    return hits
  }, [options, query])

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent | TouchEvent) => { if (box.current && !box.current.contains(e.target as Node)) { setOpen(false); setQuery('') } }
    document.addEventListener('mousedown', close)
    document.addEventListener('touchstart', close)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('touchstart', close) }
  }, [open])

  useEffect(() => { setActive(0) }, [query, open])
  useEffect(() => {
    const el = list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  }, [active])

  function pick(v: string) {
    onChange(v)
    setOpen(false)
    setQuery('')
    input.current?.blur()
  }

  const items = filtered.slice(0, MAX_VISIBLE)
  const offset = emptyLabel !== null && !query ? 1 : 0

  function onKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive(a => Math.min(a + 1, items.length - 1 + offset)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)) }
    else if (e.key === 'Enter') {
      if (!open) return
      e.preventDefault()
      if (offset && active === 0) pick('')
      else { const o = items[active - offset]; if (o) pick(o.value) }
    } else if (e.key === 'Escape') { setOpen(false); setQuery('') }
  }

  return <div ref={box} className={`relative ${className}`}>
    <div className={`flex items-center rounded-xl border border-slate-200 bg-white ${disabled ? 'bg-slate-50 text-slate-400' : ''} ${open ? 'border-teal-500 ring-2 ring-teal-100' : ''}`}>
      <Search className="ml-3 h-4 w-4 shrink-0 text-slate-400" />
      <input
        ref={input}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={ariaLabel}
        disabled={disabled}
        value={open ? query : selected?.label ?? ''}
        placeholder={open ? (selected?.label || placeholder) : (emptyLabel && !value ? emptyLabel : placeholder)}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={e => { setQuery(e.target.value); setOpen(true) }}
        onKeyDown={onKey}
        className="min-w-0 flex-1 border-0 bg-transparent px-2 py-2.5 text-sm shadow-none outline-none ring-0 placeholder:text-slate-400 focus:border-0 focus:shadow-none focus:outline-none focus:ring-0"
        autoComplete="off"
        style={{ boxShadow: 'none' }}
      />
      {value && !disabled && emptyLabel !== null && <button type="button" aria-label="Limpar" onClick={() => pick('')} className="p-1.5 text-slate-400 hover:text-slate-700"><X className="h-4 w-4" /></button>}
      <ChevronDown className="mr-3 h-4 w-4 shrink-0 text-slate-400" />
    </div>
    {/* mantém a validação "obrigatório" do formulário */}
    {required && <input tabIndex={-1} aria-hidden required value={value} onChange={() => undefined} className="pointer-events-none absolute bottom-0 left-4 h-px w-px opacity-0" />}
    {open && !disabled && <ul ref={list} id={listId} role="listbox" onClick={e => e.preventDefault()} className="absolute z-50 mt-1 max-h-72 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 text-sm shadow-lg">
      {offset === 1 && <li data-index={0} role="option" aria-selected={!value} onMouseDown={e => { e.preventDefault(); pick('') }} onMouseEnter={() => setActive(0)} className={`cursor-pointer px-3 py-2 text-slate-500 ${active === 0 ? 'bg-teal-50' : ''}`}>{emptyLabel}</li>}
      {items.map((o, i) => <li key={o.value} data-index={i + offset} role="option" aria-selected={o.value === value} onMouseDown={e => { e.preventDefault(); pick(o.value) }} onMouseEnter={() => setActive(i + offset)}
        className={`cursor-pointer px-3 py-2 ${active === i + offset ? 'bg-teal-50' : ''} ${o.value === value ? 'font-semibold text-teal-800' : 'text-slate-700'}`}>
        {o.label}{o.hint && <span className="ml-2 text-xs text-slate-400">{o.hint}</span>}
      </li>)}
      {!filtered.length && <li className="px-3 py-3 text-slate-500">Nada encontrado para "{query}"</li>}
      {filtered.length > MAX_VISIBLE && <li className="px-3 py-2 text-xs text-slate-400">Mostrando {MAX_VISIBLE} de {filtered.length}. Digite mais para refinar.</li>}
    </ul>}
  </div>
}
