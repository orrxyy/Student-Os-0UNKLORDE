import type { Course, GradeComponent, GradingScale } from '../types'
import {
  contribution, courseGradePoint, currentWeightedScore, effectiveScore, finalScore,
  letterGrade, scoreToGradePoint,
} from './grades'

/**
 * Goal Simulator engine — PURE functions only.
 * Every number comes from the official calculators in ./grades (effectiveScore,
 * finalScore, currentWeightedScore, letterGrade, courseGradePoint). Hypothetical
 * values live only in cloned Course objects passed around in memory; nothing here
 * touches the store, Supabase, or any persistence.
 */

export const EPS = 1e-9
const regular = (c: Course) => c.gradeComponents.filter((x) => !x.isBonus)
export const isMulti = (c: GradeComponent) => (c.scoringMode ?? 'single') !== 'single'

// ─── Hypothetical application ────────────────────────────────────────────────

/** Hypothetical values per component id. Single mode: [v] (only if ungraded). Multi mode: extra entries. */
export type Picks = Record<string, number[]>

/** Returns a COPY of the course with hypothetical values applied. Actual data is never mutated. */
export function applyHypotheticals(course: Course, picks: Picks): Course {
  return {
    ...course,
    gradeComponents: course.gradeComponents.map((c) => {
      const extra = picks[c.id]
      if (!extra || extra.length === 0 || c.isBonus) return c
      if (isMulti(c)) {
        return {
          ...c,
          scores: [
            ...c.scores,
            ...extra.map((value, i) => ({ id: `hyp_${c.id}_${i}`, label: `Hypothetical ${i + 1}`, value })),
          ],
        }
      }
      return c.score === null ? { ...c, score: extra[0] } : c // graded single components are never overridden
    }),
  }
}

/** Score (in the component's own units) that corresponds to `p`% of its maximum. */
export function valueAtPercent(comp: GradeComponent, p: number, totalEntries = 1): number {
  const v = (p / 100) * comp.maxScore
  return isMulti(comp) && comp.aggregation === 'sum' ? v / Math.max(1, totalEntries) : v
}

/** The official "score so far": final if every regular component is scored, else normalized current score. */
export function projectedScore(course: Course): { value: number | null; kind: 'final' | 'partial' | 'none' } {
  const f = finalScore(course)
  if (f !== null) return { value: f, kind: 'final' }
  const cur = currentWeightedScore(course)
  return cur === null ? { value: null, kind: 'none' } : { value: cur, kind: 'partial' }
}

export const ungradedRegular = (c: Course) => regular(c).filter((x) => effectiveScore(x) === null)
export const remainingWeightOf = (c: Course) => ungradedRegular(c).reduce((a, x) => a + x.weight, 0)

// ─── Score Goal ──────────────────────────────────────────────────────────────

export interface CompInfo {
  comp: GradeComponent
  multi: boolean
  graded: boolean
  /** May the user simulate this component? Graded single components are fixed. */
  eligible: boolean
  /** Suggested number of hypothetical entries. */
  defaultN: number
}

export function describeComponents(course: Course): CompInfo[] {
  return course.gradeComponents.map((comp) => {
    const multi = isMulti(comp)
    const graded = effectiveScore(comp) !== null
    return { comp, multi, graded, eligible: !comp.isBonus && (multi || !graded), defaultN: multi && graded ? 0 : 1 }
  })
}

export interface Selection { on: boolean; n: number }
export type Selections = Record<string, Selection>

export function defaultSelections(course: Course): Selections {
  const out: Selections = {}
  for (const i of describeComponents(course)) {
    if (i.eligible) out[i.comp.id] = { on: !i.graded, n: Math.max(1, i.defaultN) }
  }
  return out
}

/** Picks where every selected slot is `p`% of its component maximum. */
export function picksAtPercent(course: Course, sel: Selections, p: number): Picks {
  const picks: Picks = {}
  for (const c of course.gradeComponents) {
    const s = sel[c.id]
    if (!s?.on || c.isBonus) continue
    if (isMulti(c)) {
      const total = c.scores.length + s.n
      picks[c.id] = Array.from({ length: s.n }, () => valueAtPercent(c, p, total))
    } else if (c.score === null) {
      picks[c.id] = [valueAtPercent(c, p)]
    }
  }
  return picks
}

export const slotCount = (course: Course, sel: Selections) =>
  Object.values(picksAtPercent(course, sel, 0)).reduce((a, v) => a + v.length, 0)

export interface ScoreGoalResult {
  status: 'nothing-selected' | 'reached' | 'needs' | 'impossible'
  /** Uniform % of each selected component's maximum needed to hit the target. */
  requiredPercent: number | null
  /** Best possible projected score if every selected slot scored 100%. */
  maxAchievable: number | null
  atZero: number | null
}

/** Monotone bisection over the SAME official calculators; handles any aggregation rule. */
export function solveScoreGoal(course: Course, sel: Selections, target: number): ScoreGoalResult {
  const f = (p: number) => projectedScore(applyHypotheticals(course, picksAtPercent(course, sel, p))).value
  if (slotCount(course, sel) === 0) return { status: 'nothing-selected', requiredPercent: null, maxAchievable: null, atZero: null }
  const lo0 = f(0)
  const hi = f(100)
  if (hi === null || lo0 === null) return { status: 'impossible', requiredPercent: null, maxAchievable: hi, atZero: lo0 }
  if (lo0 >= target - EPS) return { status: 'reached', requiredPercent: 0, maxAchievable: hi, atZero: lo0 }
  if (hi < target - EPS) return { status: 'impossible', requiredPercent: null, maxAchievable: hi, atZero: lo0 }
  let lo = 0, up = 100
  for (let i = 0; i < 60; i++) {
    const mid = (lo + up) / 2
    if ((f(mid) ?? -1) >= target - EPS) up = mid
    else lo = mid
  }
  return { status: 'needs', requiredPercent: up, maxAchievable: hi, atZero: lo0 }
}

/** Round a required score UP to 2 decimals so rounding can never fall short of the target. */
export const ceil2 = (v: number) => Math.ceil(v * 100 - 1e-7) / 100

// ─── GPA Goal ────────────────────────────────────────────────────────────────

export interface LetterOption { letter: string; point: number; minScore: number; requiredP: number }

export interface CourseAnalysis {
  course: Course
  kind: 'fixed' | 'adjustable' | 'missing'
  note: string
  /** Official point today (null if the course has no grades yet). */
  officialPoint: number | null
  currentScore: number | null
  remainingWeight: number
  /** Reachable letter outcomes, ascending by grade points. Adjustable courses only. */
  options: LetterOption[]
  floor: { final: number | null; point: number | null }
  ceiling: { final: number | null; point: number | null }
  /** Fixed point (fixed courses). */
  fixedPoint: number | null
}

/** Fill every ungraded regular component at `p`% (one hypothetical entry for multi-score components). */
export function simAtPercent(course: Course, p: number, scale: GradingScale) {
  const picks: Picks = {}
  for (const c of ungradedRegular(course)) picks[c.id] = [valueAtPercent(c, p, 1)]
  const sim = applyHypotheticals(course, picks)
  const final = finalScore(sim)
  return {
    sim,
    final,
    letter: final === null ? null : letterGrade(final, scale),
    point: final === null ? null : scoreToGradePoint(final, scale),
  }
}

function minPercentFor(course: Course, minScore: number, scale: GradingScale): number | null {
  const f = (p: number) => simAtPercent(course, p, scale).final ?? -Infinity
  if (f(0) >= minScore - EPS) return 0
  if (f(100) < minScore - EPS) return null
  let lo = 0, up = 100
  for (let i = 0; i < 50; i++) {
    const mid = (lo + up) / 2
    if (f(mid) >= minScore - EPS) up = mid
    else lo = mid
  }
  return Math.ceil(up * 100 - 1e-7) / 100
}

export function analyseCourse(course: Course, scale: GradingScale): CourseAnalysis {
  const base = {
    course,
    officialPoint: courseGradePoint(course, scale),
    currentScore: currentWeightedScore(course),
    remainingWeight: remainingWeightOf(course),
    options: [] as LetterOption[],
    floor: { final: null as number | null, point: null as number | null },
    ceiling: { final: null as number | null, point: null as number | null },
    fixedPoint: null as number | null,
  }
  if (finalScore(course) !== null) {
    return { ...base, kind: 'fixed', note: 'All components graded — fixed.', fixedPoint: base.officialPoint }
  }
  if (course.courseLetterGrade) {
    return { ...base, kind: 'fixed', note: `Letter grade ${course.courseLetterGrade} entered — fixed.`, fixedPoint: base.officialPoint }
  }
  if (ungradedRegular(course).length === 0) {
    return { ...base, kind: 'missing', note: 'No gradable components defined for this course.' }
  }
  const lo = simAtPercent(course, 0, scale)
  const hi = simAtPercent(course, 100, scale)
  const options = [...scale.grades]
    .sort((a, b) => a.point - b.point || a.minScore - b.minScore)
    .map((g) => ({ letter: g.letter, point: g.point, minScore: g.minScore, requiredP: minPercentFor(course, g.minScore, scale) }))
    .filter((o): o is LetterOption => o.requiredP !== null)
    // keep one option per distinct point value: the cheapest
    .filter((o, i, arr) => arr.findIndex((x) => x.point === o.point) === i)
  return {
    ...base,
    kind: 'adjustable',
    note: base.currentScore === null ? 'No grades yet — not counted in official GPA; shown with an assumption.' : 'Remaining components can still change the grade.',
    options,
    floor: { final: lo.final, point: lo.point },
    ceiling: { final: hi.final, point: hi.point },
  }
}

export interface CoursePlan {
  id: string
  source: 'fixed' | 'scenario' | 'custom'
  /** Assumed % of maximum on every remaining component (null for fixed). */
  p: number | null
  final: number | null
  letter: string | null
  point: number | null
  /** Lowest numeric final that earns this letter. */
  letterMin: number | null
}

export function planAt(a: CourseAnalysis, p: number, scale: GradingScale, source: CoursePlan['source']): CoursePlan {
  const r = simAtPercent(a.course, p, scale)
  const g = r.letter ? scale.grades.find((x) => x.letter === r.letter) : undefined
  return { id: a.course.id, source, p, final: r.final, letter: r.letter, point: r.point, letterMin: g?.minScore ?? null }
}

export function fixedPlan(a: CourseAnalysis, scale: GradingScale): CoursePlan {
  const letter = a.course.courseLetterGrade && finalScore(a.course) === null
    ? a.course.courseLetterGrade
    : finalScore(a.course) !== null ? letterGrade(finalScore(a.course)!, scale) : null
  const g = letter ? scale.grades.find((x) => x.letter === letter) : undefined
  return { id: a.course.id, source: 'fixed', p: null, final: finalScore(a.course), letter, point: a.fixedPoint, letterMin: g?.minScore ?? null }
}

/** SKS-weighted GPA over plans that have a grade point (matches semesterGPA's rule). */
export function gpaOfPlans(plans: CoursePlan[], courses: Course[]): number | null {
  let pts = 0, sks = 0
  for (const pl of plans) {
    if (pl.point === null) continue
    const c = courses.find((x) => x.id === pl.id)!
    pts += pl.point * c.sks
    sks += c.sks
  }
  return sks > 0 ? pts / sks : null
}

export type ScenarioId = 'balanced' | 'protect' | 'recovery'
export interface ScenarioResult {
  /** Chosen option index per adjustable course id. */
  choice: Record<string, number>
  feasible: boolean
  note: string
}

export function runScenario(scenario: ScenarioId, as: CourseAnalysis[], target: number, scale: GradingScale): ScenarioResult {
  const adj = as.filter((a) => a.kind === 'adjustable' && a.options.length > 0)
  const fixed = as.filter((a) => a.kind === 'fixed')
  const optPlan = (a: CourseAnalysis, idx: number): CoursePlan => {
    const o = a.options[idx]
    return planAt(a, o.requiredP, scale, 'scenario')
  }
  const gpaFor = (choice: Record<string, number>) => {
    const plans = [...fixed.map((a) => fixedPlan(a, scale)), ...adj.map((a) => optPlan(a, choice[a.course.id]))]
    return gpaOfPlans(plans, as.map((a) => a.course)) ?? 0
  }
  const bestWithin = (a: CourseAnalysis, P: number) => {
    let idx = 0
    a.options.forEach((o, i) => { if (o.requiredP <= P + EPS) idx = i })
    return idx
  }
  const top = () => Object.fromEntries(adj.map((a) => [a.course.id, a.options.length - 1]))
  const minimax = (group: CourseAnalysis[], fixedChoice: Record<string, number>) => {
    const thresholds = [...new Set(group.flatMap((a) => a.options.map((o) => o.requiredP)))].sort((x, y) => x - y)
    for (const P of thresholds) {
      const choice = { ...fixedChoice, ...Object.fromEntries(group.map((a) => [a.course.id, bestWithin(a, P)])) }
      if (gpaFor(choice) >= target - EPS) return choice
    }
    return null
  }
  const none = Object.fromEntries(adj.map((a) => [a.course.id, bestWithin(a, 0)]))

  if (adj.length === 0) return { choice: {}, feasible: gpaFor({}) >= target - EPS, note: 'No course has remaining work; every grade is fixed.' }
  if (gpaFor(top()) < target - EPS) return { choice: top(), feasible: false, note: 'Even the best possible result in every course does not reach the target.' }

  if (scenario === 'balanced') {
    const c = minimax(adj, {})!
    return { choice: c, feasible: true, note: 'Lowest uniform effort: no course is asked for more than the smallest % that makes the GPA work.' }
  }

  if (scenario === 'protect') {
    const strong = adj.filter((a) => {
      if (a.currentScore === null) return false
      const i = bestWithin(a, a.currentScore)
      return a.options[i].point >= target - EPS
    })
    const weak = adj.filter((a) => !strong.includes(a))
    const hold = Object.fromEntries(strong.map((a) => [a.course.id, bestWithin(a, a.currentScore!)]))
    if (strong.length > 0 && weak.length > 0) {
      const c = minimax(weak, hold)
      if (c) return { choice: c, feasible: true, note: `Strong courses (${strong.map((a) => a.course.code).join(', ')}) only need to hold their current average on remaining work; the rest of the improvement comes from the other courses.` }
    }
    const c = minimax(adj, {})!
    return { choice: c, feasible: true, note: strong.length === 0 ? 'No course is already above the target, so this equals Balanced.' : 'The weaker courses alone could not reach the target, so strong courses are also asked for more.' }
  }

  // recovery: greedy by GPA gain per extra weighted assessment point
  const choice = { ...none }
  for (let guard = 0; guard < 500 && gpaFor(choice) < target - EPS; guard++) {
    let best: { id: string; idx: number; ratio: number } | null = null
    for (const a of adj) {
      const cur = a.options[choice[a.course.id]]
      const j = a.options.findIndex((o, i) => i > choice[a.course.id] && o.point > cur.point)
      if (j < 0) continue
      const dPts = (a.options[j].point - cur.point) * a.course.sks
      const work = Math.max(1e-6, ((a.options[j].requiredP - cur.requiredP) / 100) * a.remainingWeight)
      const ratio = dPts / work
      if (!best || ratio > best.ratio) best = { id: a.course.id, idx: j, ratio }
    }
    if (!best) break
    choice[best.id] = best.idx
  }
  return { choice, feasible: gpaFor(choice) >= target - EPS, note: 'Upgrades go where each extra weighted assessment point lifts the SKS-weighted GPA the most (high SKS, large remaining weight). Courses left at their minimum are simply not asked for anything in this scenario: it is the lowest-effort path to the target, not a recommendation to skip them.' }
}

export function planFromChoice(as: CourseAnalysis[], choice: Record<string, number>, scale: GradingScale): CoursePlan[] {
  return as.map((a) => {
    if (a.kind === 'fixed') return fixedPlan(a, scale)
    if (a.kind === 'missing' || a.options.length === 0) return { id: a.course.id, source: 'fixed' as const, p: null, final: null, letter: null, point: null, letterMin: null }
    return planAt(a, a.options[choice[a.course.id] ?? 0].requiredP, scale, 'scenario')
  })
}

export interface GpaBounds { min: number | null; max: number | null }
export function gpaBounds(as: CourseAnalysis[], scale: GradingScale): GpaBounds {
  const courses = as.map((a) => a.course)
  const mk = (p: number) =>
    as.map((a) => (a.kind === 'adjustable' ? planAt(a, p, scale, 'scenario') : a.kind === 'fixed' ? fixedPlan(a, scale) : ({ id: a.course.id, source: 'fixed', p: null, final: null, letter: null, point: null, letterMin: null } as CoursePlan)))
  return { min: gpaOfPlans(mk(0), courses), max: gpaOfPlans(mk(100), courses) }
}

/** SKS-weighted GPA swing each adjustable course can still cause. */
export function impactRanking(as: CourseAnalysis[]) {
  const total = as.filter((a) => a.kind !== 'missing').reduce((s, a) => s + a.course.sks, 0) || 1
  return as
    .filter((a) => a.kind === 'adjustable' && a.floor.point !== null && a.ceiling.point !== null)
    .map((a) => ({ id: a.course.id, swing: (a.course.sks * (a.ceiling.point! - a.floor.point!)) / total }))
    .sort((x, y) => y.swing - x.swing)
}
