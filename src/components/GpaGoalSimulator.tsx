import { useEffect, useMemo, useState } from 'react'
import { Button, Card, Icon } from './ui'
import { ComponentBreakdown, Tag } from './ScoreGoalSimulator'
import { useStore } from '../lib/store'
import { getActiveCourses } from '../lib/selectors'
import { semesterGPA } from '../lib/grades'
import {
  analyseCourse, ceil2, gpaBounds, gpaOfPlans, impactRanking, planAt, planFromChoice,
  runScenario, simAtPercent, ungradedRegular, valueAtPercent,
} from '../lib/goalSim'
import type { CoursePlan, ScenarioId } from '../lib/goalSim'

const fmt = (n: number | null | undefined, d = 2) => (n === null || n === undefined ? '—' : n.toFixed(d))

const SCENARIOS: { id: ScenarioId; label: string; hint: string }[] = [
  { id: 'balanced', label: 'Balanced', hint: 'Spread the improvement: the smallest % of remaining work, equal for every course, that reaches the target.' },
  { id: 'protect', label: 'Protect strong courses', hint: 'Courses already at or above the target only hold their current average; weaker courses carry the improvement.' },
  { id: 'recovery', label: 'Recovery', hint: 'Put the effort where extra assessment points lift the SKS-weighted GPA most (high SKS, large remaining weight).' },
]

export function GpaGoalSimulator() {
  const { state } = useStore() // read-only
  const scale = state.gradingScale
  const courses = getActiveCourses(state)
  const maxPoint = Math.max(...scale.grades.map((g) => g.point))

  const analyses = useMemo(() => courses.map((c) => analyseCourse(c, scale)), [courses, scale]) // eslint-disable-line react-hooks/exhaustive-deps
  const official = semesterGPA(courses, scale)
  const bounds = useMemo(() => gpaBounds(analyses, scale), [analyses, scale])

  const [target, setTarget] = useState('')
  const [scenario, setScenario] = useState<ScenarioId>('balanced')
  const [custom, setCustom] = useState<Record<string, number>>({})
  const [open, setOpen] = useState<Record<string, boolean>>({})

  // Default target: a step above the official GPA, capped by the scale's maximum.
  useEffect(() => {
    if (target !== '') return
    setTarget(String(official === null ? maxPoint : Math.min(maxPoint, Math.ceil((official + 0.05) * 10) / 10)))
  }, [official]) // eslint-disable-line react-hooks/exhaustive-deps

  const targetNum = Number(target)
  const validTarget = target !== '' && Number.isFinite(targetNum) && targetNum >= 0 && targetNum <= maxPoint

  const scen = useMemo(() => (validTarget ? runScenario(scenario, analyses, targetNum, scale) : null), [scenario, analyses, targetNum, validTarget, scale])
  const scenPlans = useMemo(() => planFromChoice(analyses, scen?.choice ?? {}, scale), [analyses, scen, scale])
  const effective: CoursePlan[] = analyses.map((a, i) =>
    a.kind === 'adjustable' && custom[a.course.id] !== undefined ? planAt(a, custom[a.course.id], scale, 'custom') : scenPlans[i],
  )
  const assumptionGPA = gpaOfPlans(effective, courses)
  const scenarioGPA = gpaOfPlans(scenPlans, courses)
  const feasible = validTarget && bounds.max !== null && bounds.max >= targetNum - 1e-9
  const gap = validTarget && assumptionGPA !== null ? targetNum - assumptionGPA : null
  const impact = useMemo(() => impactRanking(analyses), [analyses])
  const totalSKS = courses.reduce((s, c) => s + c.sks, 0)

  const reset = () => { setCustom({}); setOpen({}); setScenario('balanced'); setTarget('') }

  if (courses.length === 0) return <Card className="p-5 text-sm text-muted-foreground">No active courses in this semester.</Card>

  const limiting = analyses.flatMap((a) => {
    const c = a.course
    if (a.kind === 'fixed' && a.fixedPoint !== null && a.fixedPoint < maxPoint) return [`${c.code} is fixed at ${fmt(a.fixedPoint)} pts (${c.sks} SKS).`]
    if (a.kind === 'adjustable' && a.ceiling.point !== null && a.ceiling.point < maxPoint) return [`${c.code} can reach at most ${fmt(a.ceiling.point)} pts even with 100% on remaining work (${a.remainingWeight}% left).`]
    if (a.kind === 'missing') return [`${c.code} has no gradable components, so it is excluded.`]
    return []
  })

  return (
    <div className="space-y-4">
      {/* Inputs */}
      <div className="grid sm:grid-cols-[minmax(0,12rem)_1fr] gap-4 items-end">
        <label className="block">
          <span className="text-[11px] text-muted-foreground">Target semester GPA (max {fmt(maxPoint, 1)})</span>
          <input type="number" min={0} max={maxPoint} step={0.01} value={target} onChange={(e) => setTarget(e.target.value)}
            className={`mt-1 w-full bg-card border rounded px-2.5 py-2 text-sm font-mono ${validTarget || target === '' ? 'border-border' : 'border-destructive'}`} />
        </label>
        <div className="flex items-center gap-2">
          <div role="tablist" className="grid grid-cols-3 gap-1 p-1 bg-muted rounded-md text-xs flex-1">
            {SCENARIOS.map((s) => (
              <button key={s.id} role="tab" aria-selected={scenario === s.id} onClick={() => setScenario(s.id)}
                className={`px-2 py-1.5 rounded font-medium transition-colors ${scenario === s.id ? 'bg-card shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>{s.label}</button>
            ))}
          </div>
          <Button size="sm" variant="outline" icon="x" onClick={reset}>Reset simulation</Button>
        </div>
      </div>
      <p className="text-[11px] text-muted-foreground -mt-2">{SCENARIOS.find((s) => s.id === scenario)!.hint}</p>

      {/* Summary */}
      <div className={`rounded-lg border p-4 ${!validTarget ? 'border-border' : feasible ? 'border-success/50 bg-success/5' : 'border-destructive/50 bg-destructive/5'}`}>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <Stat label="Official GPA" value={fmt(official)} sub="recorded so far" />
          <Stat label="Target" value={validTarget ? fmt(targetNum) : '—'} sub={gap === null ? 'enter a target' : gap > 1e-9 ? `gap +${fmt(gap)}` : 'met under assumptions'} />
          <Stat label="Projected (assumptions)" value={fmt(assumptionGPA)} sub={`${totalSKS} SKS · hypothetical`} hyp />
          <Stat label="Possible range" value={`${fmt(bounds.min)} – ${fmt(bounds.max)}`} sub="remaining all 0% … all 100%" />
          <Stat label="Scenario plan" value={fmt(scenarioGPA)} sub={SCENARIOS.find((s) => s.id === scenario)!.label} />
        </div>
        <div className="mt-3 text-sm space-y-1.5">
          {validTarget && feasible && <p className="flex flex-wrap items-center gap-2"><Tag kind="ok">achievable</Tag>{scen?.note}</p>}
          {validTarget && !feasible && (
            <>
              <p className="flex flex-wrap items-center gap-2"><Tag kind="bad">impossible</Tag>Maximum achievable semester GPA is <b className="font-mono">{fmt(bounds.max)}</b>, below {fmt(targetNum)}.</p>
              {limiting.length > 0 && <ul className="text-xs text-muted-foreground list-disc pl-5 space-y-0.5">{limiting.map((l) => <li key={l}>{l}</li>)}</ul>}
            </>
          )}
          {!validTarget && <p className="text-muted-foreground">Enter a target between 0 and {fmt(maxPoint, 1)}.</p>}
          <p className="text-[11px] text-muted-foreground flex gap-1.5"><Icon name="info" size={12} className="mt-0.5 shrink-0" />
            Projected GPA is a simulation, not your official GPA. Remaining work is assumed at the % shown per course; ungraded courses are never treated as 0 unless you set 0.</p>
        </div>
      </div>

      {/* Courses */}
      <div className="space-y-2">
        {analyses.map((a, i) => {
          const c = a.course
          const plan = effective[i]
          const isCustom = a.kind === 'adjustable' && custom[c.id] !== undefined
          const p = plan.p ?? 0
          const remaining = ungradedRegular(c)
          const sim = a.kind === 'adjustable' ? simAtPercent(c, p, scale).sim : c
          const deltaVsOfficial = plan.point !== null && a.officialPoint !== null ? plan.point - a.officialPoint : null
          return (
            <Card key={c.id} className="p-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-mono text-xs text-muted-foreground">{c.code}</span>
                <span className="font-medium text-sm">{c.name}</span>
                <span className="font-mono text-xs">{c.sks} SKS</span>
                {a.kind === 'fixed' && <Tag kind="actual">fixed</Tag>}
                {a.kind === 'adjustable' && a.currentScore === null && <Tag kind="muted">ungraded</Tag>}
                {a.kind === 'adjustable' && a.currentScore !== null && <Tag kind="hyp">adjustable</Tag>}
                {a.kind === 'missing' && <Tag kind="bad">missing data</Tag>}
                {impact[0]?.id === c.id && impact[0].swing > 0 && <Tag kind="required">biggest impact</Tag>}
                <span className="ml-auto font-mono text-xs">
                  {plan.letter ?? '—'} · {fmt(plan.point)} pts{plan.final !== null && <span className="text-muted-foreground"> · {fmt(plan.final, 1)}</span>}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">{a.note}</p>

              {a.kind === 'adjustable' && (
                <div className="mt-2 grid sm:grid-cols-[1fr_auto] gap-x-4 gap-y-2 items-center">
                  <div>
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground mb-1">
                      <span>{isCustom ? <Tag kind="hyp">your assumption</Tag> : <Tag kind="required">scenario requires</Tag>} avg on remaining work ({a.remainingWeight}% weight)</span>
                      <span className="font-mono">{fmt(p, 1)}%</span>
                    </div>
                    <input type="range" min={0} max={100} step={0.5} value={p} aria-label={`${c.code} expected score on remaining work`}
                      onChange={(e) => setCustom((m) => ({ ...m, [c.id]: Number(e.target.value) }))} className="w-full accent-[var(--color-accent)]" />
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                    {plan.letterMin !== null && <span>min final for {plan.letter}: <b className="font-mono text-foreground">{fmt(plan.letterMin, 0)}</b></span>}
                    {isCustom && <button onClick={() => setCustom((m) => { const n = { ...m }; delete n[c.id]; return n })} className="text-accent hover:underline">use scenario</button>}
                  </div>
                  {remaining.length > 0 && (
                    <div className="sm:col-span-2 flex flex-wrap gap-1.5 text-[11px]">
                      {remaining.map((rc) => (
                        <span key={rc.id} className="px-1.5 py-0.5 rounded bg-primary/10 text-primary font-mono">{rc.name}: {fmt(Math.min(rc.maxScore, ceil2(valueAtPercent(rc, p, 1))))} / {rc.maxScore}</span>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {deltaVsOfficial !== null && Math.abs(deltaVsOfficial) > 1e-9 && a.kind === 'adjustable' && (
                <p className="text-[11px] text-muted-foreground mt-1">vs official today: {deltaVsOfficial > 0 ? '+' : ''}{fmt(deltaVsOfficial)} pts</p>
              )}

              <button onClick={() => setOpen((o) => ({ ...o, [c.id]: !o[c.id] }))} className="mt-2 text-xs text-accent hover:underline inline-flex items-center gap-1">
                <Icon name={open[c.id] ? 'chevron-up' : 'chevron-down'} size={12} /> {open[c.id] ? 'Hide' : 'Show'} calculation
              </button>
              {open[c.id] && <div className="mt-2"><ComponentBreakdown actual={c} sim={sim} scale={scale} /></div>}
            </Card>
          )
        })}
      </div>

      {/* Impact */}
      {impact.length > 0 && (
        <Card className="p-3">
          <p className="text-[11px] text-muted-foreground uppercase tracking-widest mb-2">Impact on semester GPA (max possible swing)</p>
          <div className="space-y-1.5">
            {impact.map((r) => {
              const c = courses.find((x) => x.id === r.id)!
              return (
                <div key={r.id} className="flex items-center gap-2 text-xs">
                  <span className="w-20 font-mono truncate">{c.code}</span>
                  <div className="flex-1 h-2 rounded bg-muted overflow-hidden"><div className="h-full bg-accent" style={{ width: `${(r.swing / impact[0].swing) * 100}%` }} /></div>
                  <span className="w-14 text-right font-mono">±{fmt(r.swing)}</span>
                </div>
              )
            })}
          </div>
        </Card>
      )}
    </div>
  )
}

function Stat({ label, value, sub, hyp }: { label: string; value: string; sub: string; hyp?: boolean }) {
  return (
    <div>
      <p className="text-[10px] text-muted-foreground uppercase tracking-widest">{label}</p>
      <p className={`font-display text-xl font-semibold ${hyp ? 'text-accent' : ''}`}>{value}</p>
      <p className="text-[11px] text-muted-foreground">{sub}</p>
    </div>
  )
}
