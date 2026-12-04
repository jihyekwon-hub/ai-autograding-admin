import { curriculumStages, progressNumbers, subjects, TODAY, type Subject } from './curriculum'

// 운영기준(Routing Rule) mock 데이터.
// 과목 · 단계 · 진도번호마다 배정(자동배정/검수배정/채점배정)을 여러 개 선택할 수 있고, 배정마다 LP 범위를 따로 둔다.
// LP 범위는 lpMin 초과 ~ lpMax 이하(lpMin < LP ≤ lpMax). 한 진도번호 안에서 배정끼리 LP 범위가 겹치면 저장할 수 없다.
// 답안은 LP가 속한 범위의 배정으로 처리되고, 어느 범위에도 들지 않거나 배정이 없으면 채점센터로 이관된다.

export type RuleResult = '자동확정' | '검수후확정' | '채점센터'

export const ruleResults: RuleResult[] = ['자동확정', '검수후확정', '채점센터']
/** 배정기준설정 화면에서 쓰는 배정 명칭 */
export const resultLabels: Record<RuleResult, string> = { 자동확정: '자동배정', 검수후확정: '검수배정', 채점센터: '채점배정' }
/** 배정을 새로 선택할 때의 기본 LP 범위(초과 ~ 이하). 세 배정을 모두 선택해도 겹치지 않는다. */
export const defaultLp: Record<RuleResult, LpRange> = { 자동확정: { lpMin: 95, lpMax: 100 }, 검수후확정: { lpMin: 85, lpMax: 95 }, 채점센터: { lpMin: 0, lpMax: 85 } }

/** LP 범위: lpMin 초과 ~ lpMax 이하 */
export type LpRange = { lpMin: number; lpMax: number }
/** 한 진도번호의 설정: 선택한 배정 → LP 범위(여러 개 선택 가능) */
export type ProgressSetting = Partial<Record<RuleResult, LpRange>>
/** 한 과목·단계의 설정: 진도번호 → 설정 (없으면 채점센터 이관) */
export type StageSettings = Record<number, ProgressSetting | undefined>
/** 전체 설정: `과목|단계` → 단계 설정 */
export type RuleSettings = Record<string, StageSettings>

/** 다른 화면에서 기준설정으로 이동할 때 넘기는 정보(react-router location.state) */
export type StandardsLinkState = { subject: Subject; stage: string; period?: { start: string; end: string }; sortKey?: 'errorRate' | 'total'; from?: string }

export const stageKey = (subject: Subject, stage: string) => `${subject}|${stage}`

/** 선택한 배정 목록(표시 순서). 아무것도 선택하지 않았으면 채점센터 이관 */
export const selectedResults = (setting: ProgressSetting | undefined): RuleResult[] => {
  const selected = ruleResults.filter((result) => setting?.[result])
  return selected.length ? selected : ['채점센터']
}

export function sameSetting(a: ProgressSetting | undefined, b: ProgressSetting | undefined) {
  return ruleResults.every((result) => a?.[result]?.lpMin === b?.[result]?.lpMin && a?.[result]?.lpMax === b?.[result]?.lpMax)
}

const isLpValue = (value: number) => Number.isInteger(value) && value >= 0 && value <= 100
/** LP 0~100 정수, 초과값 < 이하값 */
export const isValidRange = (range: LpRange) => isLpValue(range.lpMin) && isLpValue(range.lpMax) && range.lpMin < range.lpMax
const overlaps = (a: LpRange, b: LpRange) => a.lpMin < b.lpMax && b.lpMin < a.lpMax

/** 진도번호 설정의 오류 문구(없으면 빈 배열): LP 형식, 배정 간 LP 범위 겹침 */
export function settingProblems(setting: ProgressSetting | undefined) {
  const problems: string[] = []
  const selected = ruleResults.filter((result) => setting?.[result])
  selected.forEach((result) => { if (!isValidRange(setting![result]!)) problems.push(`${resultLabels[result]} LP는 0~100 정수, 초과값 < 이하값`) })
  selected.forEach((result, index) => selected.slice(index + 1).forEach((other) => {
    if (overlaps(setting![result]!, setting![other]!)) problems.push(`${resultLabels[result]}·${resultLabels[other]} LP 범위가 겹침`)
  }))
  return problems
}

/** 진도번호 목록을 "1~30, 45, 181~200"처럼 범위 문자열로 줄인다. */
export function compressProgress(numbers: number[]) {
  const sorted = [...numbers].sort((a, b) => a - b)
  const parts: string[] = []
  for (let index = 0; index < sorted.length; index += 1) {
    const start = sorted[index]
    while (index + 1 < sorted.length && sorted[index + 1] === sorted[index] + 1) index += 1
    parts.push(start === sorted[index] ? String(start) : `${start}~${sorted[index]}`)
  }
  return parts.join(', ')
}

// ── mock 데이터 생성 ──────────────────────────────────────────
// 모든 과목·단계의 진도번호를 10개 단위 구간으로 나눠 배정 조합을 정한다.
// - 자동 구간: 자동배정(LP 상위) + 검수배정(중간) + 채점배정(나머지)
// - 검수 구간: 검수배정(LP 상위) + 채점배정(나머지)
// - 채점 구간: 채점배정(0~100)
// 낮은 단계·앞쪽 진도번호일수록 AI 채점(자동·검수배정) 비중이 높고, 과목별로 기본 비중이 다르다.

function hash(text: string) {
  let value = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index)
    value = Math.imul(value, 16777619)
  }
  return value >>> 0
}

/** 과목별 기본 비중(자동배정, 검수배정). 나머지는 채점배정.
 *  초기 운영 예시: 전체 대비 AI 자동채점 약 7%(검수배정이 자동배정보다 많음), 나머지 대부분은 채점센터.
 *  수학·영어는 검수배정 비중이 높고, 국어·과학은 대부분 채점센터(국어가 가장 낮음).
 *  과학은 검수 구간 없이 자동 구간(자동+검수+채점 조합)만 둔다. */
const subjectWeights: Record<Subject, [number, number]> = {
  수학: [0.065, 0.08],
  영어: [0.0875, 0.0625],
  국어: [0.0225, 0.015],
  과학: [0.08, 0],
}

function seedSetting(subject: Subject, stage: string, stageIndex: number, block: number): ProgressSetting {
  const roll = hash(`${subject}|${stage}|${block}`) % 1000 / 1000
  const [autoWeight, reviewWeight] = subjectWeights[subject]
  // 낮은 단계·앞쪽 진도번호일수록 자동배정 비중을 높인다.
  const auto = Math.min(0.85, Math.max(0, autoWeight - stageIndex * 0.004 + (9.5 - block) * 0.002))
  const review = reviewWeight
  const variation = hash(`${subject}|${stage}|${block}|lp`) % 4
  if (roll < auto) return { 자동확정: { lpMin: 93 + variation, lpMax: 100 }, 검수후확정: { lpMin: 88 + variation, lpMax: 93 + variation }, 채점센터: { lpMin: 0, lpMax: 88 + variation } }
  if (roll < auto + review) return { 검수후확정: { lpMin: 88 + variation, lpMax: 100 }, 채점센터: { lpMin: 0, lpMax: 88 + variation } }
  return { 채점센터: { lpMin: 0, lpMax: 100 } }
}

function buildInitialSettings(): RuleSettings {
  const settings: RuleSettings = {}
  subjects.forEach((subject) => curriculumStages[subject].forEach((stage, stageIndex) => {
    const stageSettings: StageSettings = {}
    progressNumbers.forEach((progress) => {
      stageSettings[progress] = seedSetting(subject, stage, stageIndex, Math.floor((progress - 1) / 10))
    })
    settings[stageKey(subject, stage)] = stageSettings
  }))
  return settings
}

export const initialRuleSettings: RuleSettings = buildInitialSettings()
export const initialRulesSavedAt = `${TODAY} 09:30`
