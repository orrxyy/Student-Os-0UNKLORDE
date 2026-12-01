import { useState } from 'react'
import { useStore } from '../lib/store'
import { getActiveCourses, getSemesterLabel } from '../lib/selectors'
import { semesterGPA } from '../lib/grades'
import { ScoreGoalSimulator } from '../components/ScoreGoalSimulator'
import { GpaGoalSimulator } from '../components/GpaGoalSimulator'

export function GoalSimulatorPage() {
  const { state } = useStore()
  const gpa = semesterGPA(getActiveCourses(state), state.gradingScale)
  const [tab, setTab] = useState<'score' | 'gpa'>('score')
  return (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto w-full space-y-5 min-w-0">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] tracking-[0.22em] uppercase text-accent mb-1">Planning</p>
          <h1 className="font-display text-2xl font-semibold">Grading Simulator</h1>
          <p className="text-sm text-muted-foreground">{getSemesterLabel(state, state.activeSemesterId)} · simulation only, nothing is saved</p>
        </div>
        <div className="text-right">
          <p className="text-[10px] text-muted-foreground uppercase tracking-widest">Official semester GPA</p>
          <p className="font-display text-2xl font-semibold">{gpa === null ? '—' : gpa.toFixed(2)}</p>
        </div>
      </div>
      <div role="tablist" className="inline-flex p-1 bg-muted rounded-md text-sm">
        {([['score', 'Score Goal'], ['gpa', 'GPA Goal']] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`px-4 py-1.5 rounded font-medium transition-colors ${tab === k ? 'bg-card shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>{l}</button>
        ))}
      </div>
      {tab === 'score' ? <ScoreGoalSimulator /> : <GpaGoalSimulator />}
    </div>
  )
}
