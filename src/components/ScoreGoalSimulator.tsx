import { useEffect, useMemo, useState } from 'react'
import { Button, Card, Icon } from './ui'
import { useStore } from '../lib/store'
import { getActiveCourses } from '../lib/selectors'
import { contribution, effectiveScore, letterGrade, scoreToGradePoint } from '../lib/grades'
import {
  applyHypotheticals, ceil2, defaultSelections, describeComponents, isMulti, picksAtPercent,
  projectedScore, remainingWeightOf, solveScoreGoal,
} from '../lib/goalSim'
import type { Picks, Selections } from '../lib/goalSim'
import type { Course, GradingScale } from '../types'

export function Tag({ kind, children }: { kind: 'actual' | 'hyp' | 'required' | 'ok' | 'bad' | 'muted'; children: React.ReactNode }) {
  const cls = {
    actual: 'bg-muted text-muted-foreground border-border',
    hyp: 'bg-accent/15 text-accent border-accent/40',
    required: 'bg-primary/15 text-primary border-primary/40',
    ok: 'bg-success/15 text-success border-success/40',
    bad: 'bg-destructive/15 text-destructive border-destructive/40',
    muted: 'bg-muted/60 text-muted-foreground border-transparent',
  }[kind]
  return <span className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-mono uppercase tracking-wide ${cls}`}>{children}</span>
}

const fmt = (n: number | null | undefined, d = 1) => (n === null || n === undefined ? '—' : n.toFixed(d))

/** Transparent calculation view: weights, actual vs hypothetical entries, component scores, contributions. */
export function ComponentBreakdown({ actual, sim, scale }: { actual: Course; sim: Course; scale: GradingScale }) {
  const proj = projectedScore(sim)
  const letter = proj.value === null ? null : letterGrade(proj.value, scale)
  return (
    <div className="border border-border rounded-lg overflow-x-auto">
      <table className="w-full text-xs min-w-[560px]">
        <thead>
          <tr className="bg-muted/50 text-muted-foreground uppercase tracking-wide text-[10px]">
            <th className="text-left px-3 py-2 font-medium">Component</th>
            <th className="text-right px-2 py-2 font-medium">Weight</th>
            <th className="text-left px-2 py-2 font-medium">Actual</th>
            <th className="text-left px-2 py-2 font-medium">Hypothetical</th>
            <th className="text-right px-2 py-2 font-medium">Component</th>
            <th className="text-right px-3 py-2 font-medium">Contribution</th>
          </tr>
        </thead>
        <tbody>
          {sim.gradeComponents.map((c) => {
            const a = actual.gradeComponents.find((x) => x.id === c.id)!
            const multi = isMulti(a)
            const actualVals = multi ? a.scores.map((s) => s.value) : a.score !== null ? [a.score] : []
            const hypVals = multi ? c.scores.slice(a.scores.length).map((s) => s.value) : a.score === null && c.score !== null ? [c.score] : []
            const eff = effectiveScore(c)
            return (
              <tr key={c.id} className="border-t border-border align-top">
                <td className="px-3 py-2 font-medium">
                  {c.name} {c.isBonus && <Tag kind="muted">bonus</Tag>}
                  <div className="text-[10px] text-muted-foreground font-normal">{multi ? `${c.aggregation} of entries` : 'single score'} · max {c.maxScore}</div>
                </td>
                <td className="px-2 py-2 text-right font-mono">{c.weight}%</td>
                <td className="px-2 py-2 font-mono">{actualVals.length ? actualVals.map((v) => fmt(v)).join(', ') : <Tag kind="muted">ungraded</Tag>}</td>
                <td className="px-2 py-2 font-mono text-accent">{hypVals.length ? hypVals.map((v) => fmt(v, 2)).join(', ') : '—'}</td>
                <td className="px-2 py-2 text-right font-mono">{eff === null ? '—' : `${fmt(eff, 2)} / ${c.maxScore}`}</td>
                <td className="px-3 py-2 text-right font-mono">{eff === null ? '—' : fmt(contribution(c), 2)}</td>
              </tr>
            )
          })}
        </tbody>
        <tfoot>
          <tr className="border-t border-border bg-muted/30 font-mono">
            <td className="px-3 py-2 font-sans text-muted-foreground" colSpan={2}>Remaining (ungraded) weight: {remainingWeightOf(sim)}%</td>
            <td className="px-2 py-2 text-right" colSpan={4}>
              {proj.kind === 'final' ? 'Final' : proj.kind === 'partial' ? 'Normalized over graded weight' : 'No score'}: <b>{fmt(proj.value, 2)}</b>
              {letter && <> · {letter} · {fmt(scoreToGradePoint(proj.value!, scale), 2)} pts</>}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

interface Props {
  /** When given, the simulator is locked to this course (used inside the course page). */
  course?: Course
}

export function ScoreGoalSimulator({ course: fixedCourse }: Props) {
  const { state } = useStore() // read-only: the simulator never calls a store updater
  const scale = state.gradingScale
  const courses = getActiveCourses(state)
  const [courseId, setCourseId] = useState(fixedCourse?.id ?? courses[0]?.id ?? '')
  const course = fixedCourse ?? courses.find((c) => c.id === courseId) ?? courses[0]

  const [sel, setSel] = useState<Selections>({})
  const [mode, setMode] = useState<'solve' | 'manual'>('solve')
  const [manual, setManual] = useState<Record<string, number[]>>({})
  const [target, setTarget] = useState('')
  const [showCalc, setShowCalc] = useState(false)

  const current = course ? projectedScore(course) : { value: null, kind: 'none' as const }

  const reset = () => {
    if (!course) return
    setSel(defaultSelections(course))
    setManual({})
    setMode('solve')
    // Default target: the next grade boundary above the current score (from the configured scale).
    const bounds = [...scale.grades].map((g) => g.minScore).sort((a, b) => a - b)
    const next = current.value === null ? bounds[bounds.length - 1] : bounds.find((m) => m > current.value!)
    setTarget(String(next ?? 100))
  }
  useEffect(reset, [course?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const targetNum = Number(target)
  const validTarget = target !== '' && Number.isFinite(targetNum) && targetNum >= 0 && targetNum <= 100

  const info = useMemo(() => (course ? describeComponents(course) : []), [course])
  const result = useMemo(() => (course && validTarget ? solveScoreGoal(course, sel, targetNum) : null), [course, sel, targetNum, validTarget])

  if (!course) return <Card className="p-5 text-sm text-muted-foreground">No active courses in this semester.</Card>

  // Picks used for the displayed projection
  const solvedP = result && (result.status === 'needs' || result.status === 'reached') ? result.requiredPercent ?? 0 : result?.status === 'impossible' ? 100 : 0
  let picks: Picks
  if (mode === 'solve') picks = picksAtPercent(course, sel, solvedP)
  else {
    const base = picksAtPercent(course, sel, solvedP)
    picks = Object.fromEntries(Object.entries(base).map(([id, vals]) => [id, vals.map((v, i) => manual[id]?.[i] ?? v)]))
  }
  const sim = applyHypotheticals(course, picks)
  const proj = projectedScore(sim)
  const projLetter = proj.value === null ? null : letterGrade(proj.value, scale)
  const unselectedUngraded = info.filter((i) => !i.comp.isBonus && !i.graded && !sel[i.comp.id]?.on)
  const reached = validTarget && proj.value !== null && proj.value >= targetNum - 1e-9

  const toggle = (id: string, on: boolean) => setSel((s) => ({ ...s, [id]: { ...s[id], on } }))
  const setN = (id: string, n: number) => setSel((s) => ({ ...s, [id]: { ...s[id], n: Math.max(1, Math.min(20, n)) } }))
  const setManualVal = (id: string, i: number, v: number) =>
    setManual((m) => {
      const arr = [...(m[id] ?? [])]
      arr[i] = v
      return { ...m, [id]: arr }
    })

  return (
    <div className="space-y-4">
      {!fixedCourse && (
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="block">
            <span className="text-[11px] text-muted-foreground">Course</span>
            <select value={course.id} onChange={(e) => setCourseId(e.target.value)} className="mt-1 w-full bg-card border border-border rounded px-2.5 py-2 text-sm">
              {courses.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name} ({c.sks} SKS)</option>)}
            </select>
          </label>
          <TargetInput value={target} onChange={setTarget} valid={validTarget} />
        </div>
      )}
      {fixedCourse && <TargetInput value={target} onChange={setTarget} valid={validTarget} />}

      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" className="inline-flex p-1 bg-muted rounded-md text-xs">
          {([['solve', 'Solve for target'], ['manual', 'Manual what-if']] as const).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={mode === k} onClick={() => setMode(k)}
              className={`px-3 py-1.5 rounded font-medium transition-colors ${mode === k ? 'bg-card shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>{l}</button>
          ))}
        </div>
        <Button size="sm" variant="outline" icon="x" onClick={reset} className="ml-auto">Reset simulation</Button>
      </div>

      {/* Components */}
      <div className="space-y-2">
        <p className="text-[11px] text-muted-foreground uppercase tracking-widest">Components · choose what to simulate</p>
        {info.map(({ comp, multi, graded, eligible }) => {
          const s = sel[comp.id]
          const on = !!s?.on
          const slots = picks[comp.id] ?? []
          return (
            <div key={comp.id} className={`border rounded-lg p-3 ${on ? 'border-accent/50 bg-accent/5' : 'border-border bg-card'}`}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <label className={`flex items-center gap-2 min-w-0 ${eligible ? 'cursor-pointer' : 'opacity-80'}`}>
                  <input type="checkbox" disabled={!eligible} checked={on} onChange={(e) => toggle(comp.id, e.target.checked)} className="accent-[var(--color-accent)] w-4 h-4" />
                  <span className="font-medium text-sm truncate">{comp.name}</span>
                </label>
                <span className="font-mono text-xs text-muted-foreground">{comp.weight}%</span>
                <span className="text-[10px] text-muted-foreground">{multi ? `${comp.aggregation} of entries` : 'single score'}</span>
                {comp.isBonus && <Tag kind="muted">bonus · actual only</Tag>}
                {!eligible && !comp.isBonus && <Tag kind="actual">graded · fixed</Tag>}
                <span className="ml-auto font-mono text-xs">
                  {effectiveScore(sim.gradeComponents.find((c) => c.id === comp.id)!) === null ? '—' : `${fmt(effectiveScore(sim.gradeComponents.find((c) => c.id === comp.id)!), 2)} / ${comp.maxScore}`}
                  <span className="text-muted-foreground"> · {fmt(effectiveScore(sim.gradeComponents.find((c) => c.id === comp.id)!) === null ? null : contribution(sim.gradeComponents.find((c) => c.id === comp.id)!), 2)} pts</span>
                </span>
              </div>

              {/* actual entries (read-only) */}
              {(multi ? comp.scores.length > 0 : graded) && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <Tag kind="actual">actual</Tag>
                  {(multi ? comp.scores.map((x) => x.value) : [comp.score as number]).map((v, i) => (
                    <span key={i} className="px-1.5 py-0.5 rounded bg-muted font-mono text-xs">{fmt(v)}</span>
                  ))}
                  {multi && <span className="text-[10px] text-muted-foreground">avg {fmt(effectiveScore({ ...comp, scores: comp.scores }), 2)}</span>}
                </div>
              )}

              {/* hypothetical entries */}
              {on && eligible && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Tag kind={mode === 'solve' ? 'required' : 'hyp'}>{mode === 'solve' ? 'required' : 'hypothetical'}</Tag>
                  {slots.map((v, i) => (
                    mode === 'solve' ? (
                      <span key={i} className="px-2 py-0.5 rounded bg-primary/10 text-primary font-mono text-xs">
                        {result?.status === 'impossible' ? 'max ' : ''}{fmt(Math.min(comp.maxScore, ceil2(v)), 2)}
                      </span>
                    ) : (
                      <input key={i} type="number" min={0} max={comp.maxScore} step={0.5}
                        value={Number.isFinite(manual[comp.id]?.[i]) ? manual[comp.id][i] : Number(v.toFixed(2))}
                        onChange={(e) => setManualVal(comp.id, i, Math.max(0, Math.min(comp.maxScore, Number(e.target.value))))}
                        className="w-20 bg-card border border-accent/50 rounded px-2 py-1 text-xs font-mono text-right outline-none focus:border-ring" aria-label={`${comp.name} hypothetical ${i + 1}`} />
                    )
                  ))}
                  {multi && (
                    <span className="inline-flex items-center gap-1 ml-auto">
                      <button aria-label="Remove hypothetical entry" onClick={() => setN(comp.id, (s?.n ?? 1) - 1)} className="w-6 h-6 rounded border border-border hover:bg-muted flex items-center justify-center"><Icon name="minus" size={12} /></button>
                      <span className="text-[11px] text-muted-foreground w-14 text-center">{s?.n ?? 1} new</span>
                      <button aria-label="Add hypothetical entry" onClick={() => setN(comp.id, (s?.n ?? 1) + 1)} className="w-6 h-6 rounded border border-border hover:bg-muted flex items-center justify-center"><Icon name="plus" size={12} /></button>
                    </span>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* Result */}
      <div className={`rounded-lg border p-4 ${!validTarget ? 'border-border' : reached || result?.status === 'reached' ? 'border-success/50 bg-success/5' : result?.status === 'impossible' ? 'border-destructive/50 bg-destructive/5' : 'border-border bg-muted/30'}`}>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Stat label="Current actual" value={fmt(current.value, 2)} sub={current.kind === 'final' ? 'final' : current.kind === 'partial' ? 'graded weight only' : 'no grades'} />
          <Stat label="Target" value={validTarget ? fmt(targetNum, 2) : '—'} sub={validTarget ? `${letterGrade(targetNum, scale)} · ${fmt(scoreToGradePoint(targetNum, scale), 2)} pts` : 'enter 0–100'} />
          <Stat label="Projected" value={fmt(proj.value, 2)} sub={projLetter ? `${projLetter} · ${fmt(scoreToGradePoint(proj.value!, scale), 2)} pts` : '—'} hyp />
          <Stat label="Remaining weight" value={`${remainingWeightOf(sim)}%`} sub={`of ${remainingWeightOf(course)}% ungraded`} />
        </div>
        <div className="mt-3 text-sm space-y-1">
          {!validTarget && <p className="text-muted-foreground">Enter a target score between 0 and 100.</p>}
          {result?.status === 'nothing-selected' && <p className="text-muted-foreground">Select at least one component to simulate.</p>}
          {result?.status === 'reached' && <p className="flex items-center gap-2"><Tag kind="ok">achievable</Tag> The target is already reached even if the selected components scored 0.</p>}
          {result?.status === 'needs' && mode === 'solve' && (
            <p className="flex flex-wrap items-center gap-2"><Tag kind="ok">achievable</Tag>
              Needs about <b className="font-mono">{fmt(result.requiredPercent, 2)}%</b> of the maximum on every selected component (shown as <Tag kind="required">required</Tag> scores above).</p>
          )}
          {result?.status === 'impossible' && (
            <p className="flex flex-wrap items-center gap-2"><Tag kind="bad">impossible</Tag>
              Highest achievable with the selected components is <b className="font-mono">{fmt(result.maxAchievable, 2)}</b> (every selected one at 100%). The fixed graded work and the unselected weight cap the result.</p>
          )}
          {mode === 'manual' && validTarget && result?.status !== 'nothing-selected' && (
            <p className="flex items-center gap-2">{reached ? <Tag kind="ok">meets target</Tag> : <Tag kind="bad">below target</Tag>} with your hypothetical scores: <b className="font-mono">{fmt(proj.value, 2)}</b> vs {fmt(targetNum, 2)}.</p>
          )}
          {unselectedUngraded.length > 0 && (
            <p className="text-xs text-muted-foreground flex gap-1.5"><Icon name="info" size={12} className="mt-0.5 shrink-0" />
              Ungraded and not selected ({unselectedUngraded.map((i) => i.comp.name).join(', ')}) are left out, following the official rule: the score is normalized over graded weight, never treated as zero.</p>
          )}
          <p className="text-[11px] text-muted-foreground">Hypothetical projection, not an official result. Nothing here is saved.</p>
        </div>
      </div>

      <button onClick={() => setShowCalc((v) => !v)} className="text-xs text-accent hover:underline inline-flex items-center gap-1">
        <Icon name={showCalc ? 'chevron-up' : 'chevron-down'} size={12} /> {showCalc ? 'Hide' : 'Show'} calculation details
      </button>
      {showCalc && <ComponentBreakdown actual={course} sim={sim} scale={scale} />}
    </div>
  )
}

function Stat({ label, value, sub, hyp }: { label: string; value: string; sub: string; hyp?: boolean }) {
  return (
    <div>
      <p className="text-[10px] text-muted-foreground uppercase tracking-widest">{label}</p>
      <p className={`font-display text-2xl font-semibold ${hyp ? 'text-accent' : ''}`}>{value}</p>
      <p className="text-[11px] text-muted-foreground">{sub}</p>
    </div>
  )
}

function TargetInput({ value, onChange, valid }: { value: string; onChange: (v: string) => void; valid: boolean }) {
  return (
    <label className="block">
      <span className="text-[11px] text-muted-foreground">Target final score (0–100)</span>
      <input type="number" min={0} max={100} step={0.1} value={value} onChange={(e) => onChange(e.target.value)}
        className={`mt-1 w-full bg-card border rounded px-2.5 py-2 text-sm font-mono ${valid || value === '' ? 'border-border' : 'border-destructive'}`} />
    </label>
  )
}
