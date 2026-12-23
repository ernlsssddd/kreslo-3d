import type { CSSProperties, ReactNode } from 'react'
import { colorOf, FABRICS, FRAMES, LIGHTS, SIZES, type FabricId, type FrameId, type LightId, type SizeId } from '../config'
import { useStore } from '../store'

const tex = (n: string) => `url(${import.meta.env.BASE_URL}textures/${n}.webp)`
const keys = <T extends string>(o: Record<T, unknown>) => Object.keys(o) as T[]

function Group({ title, value, children }: { title: string; value?: string; children: ReactNode }) {
  return (
    <fieldset>
      <legend>
        <span>{title}</span>
        {value && <output>{value}</output>}
      </legend>
      {children}
    </fieldset>
  )
}

type ChoiceProps = {
  group: string
  id: string
  label: string
  checked: boolean
  onPick: () => void
  className: string
  style?: CSSProperties
  children: ReactNode
}
/** Обычная радиокнопка под капотом: работает с клавиатуры и читается скринридером. */
function Choice({ group, id, label, checked, onPick, className, style, children }: ChoiceProps) {
  return (
    <label className={className} style={style} data-testid={`${group}-${id}`}>
      <input type="radio" name={group} value={id} checked={checked} onChange={onPick} aria-label={label} />
      {children}
    </label>
  )
}

export function Panel() {
  const s = useStore()
  const size = SIZES[s.size]
  return (
    <form className="options" onSubmit={(e) => e.preventDefault()}>
      <Group title="Каркас" value={FRAMES[s.frame].note}>
        <div className="row three">
          {keys<FrameId>(FRAMES).map((id) => (
            <Choice key={id} group="frame" id={id} label={FRAMES[id].name} checked={s.frame === id} onPick={() => s.set({ frame: id })} className="plate">
              <i className="chip" style={id === 'metal' ? undefined : { backgroundImage: tex(`${id}-color`) }} data-metal={id === 'metal' || undefined} />
              <b>{FRAMES[id].name}</b>
            </Choice>
          ))}
        </div>
      </Group>

      <Group title="Обивка" value={colorOf(s).name}>
        <div className="segments">
          {keys<FabricId>(FABRICS).map((id) => (
            <Choice key={id} group="fabric" id={id} label={FABRICS[id].name} checked={s.fabric === id} onPick={() => s.set({ fabric: id })} className="segment">
              <b>{FABRICS[id].name}</b>
            </Choice>
          ))}
        </div>
        <div className="row four">
          {FABRICS[s.fabric].colors.map((c, i) => (
            <Choice key={c.id} group="color" id={c.id} label={c.name} checked={s.color === i} onPick={() => s.set({ color: i })} className="plate">
              <i className="chip cloth" style={{ backgroundColor: c.hex, backgroundImage: tex(`${s.fabric}-color`) }} data-fabric={s.fabric} />
            </Choice>
          ))}
        </div>
      </Group>

      <Group title="Размер" value={size.note}>
        <div className="segments">
          {keys<SizeId>(SIZES).map((id) => (
            <Choice key={id} group="size" id={id} label={`Размер ${id}`} checked={s.size === id} onPick={() => s.set({ size: id })} className="segment">
              <b>{id}</b>
            </Choice>
          ))}
        </div>
        <dl className="sizes">
          {([['Ширина', size.w], ['Глубина', size.d], ['Высота', size.h], ['Сиденье', size.seat]] as const).map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v} см</dd>
            </div>
          ))}
        </dl>
      </Group>

      <Group title="Свет">
        <div className="row three">
          {keys<LightId>(LIGHTS).map((id) => (
            <Choice key={id} group="light" id={id} label={LIGHTS[id].name} checked={s.light === id} onPick={() => s.set({ light: id })} className="plate">
              <i className="chip scene" data-scene={id} />
              <b>{LIGHTS[id].name}</b>
            </Choice>
          ))}
        </div>
      </Group>
    </form>
  )
}
