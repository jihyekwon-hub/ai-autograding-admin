import { curriculumStages, progressNumbers, subjects, TODAY, type Subject } from './curriculum'
import { effectiveResult, stageKey, type RuleResult, type RuleSettings } from './operationRules'
import { getFilteredShare, performanceData } from './performance'
import { ERROR_RATE_THRESHOLD, getProgressResult } from './progressResults'

// 대시보드 집계(처리 구성·오류율). 대시보드와 수정내역 mock(errors.ts)이 같은 값을 쓰도록 data 모듈에 둔다.

export const percent = (value: number, base: number) => base ? value / base * 100 : 0
// 화면에 보이는 값(소수 첫째 자리)과 판정이 어긋나지 않도록 반올림한 값으로 비교한다.
export const roundRate = (value: number) => Math.round(value * 10) / 10
/** 기준월의 마지막 날(기준일이 속한 달은 기준일까지) */
export const monthEnd = (month: string) => {
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10)
  return last > TODAY ? TODAY : last
}

/** 진도번호 처리결과(기준설정 화면과 같은 값). rate는 검수배정일 때만 의미가 있다. */
export type ProgressStat = { stage: string; progress: number; route: RuleResult; total: number; review: number; corrected: number; rate: number }
/** total = 제출 장 수 = 자동확정 + 검수후확정 + 채점센터 + 필터링(filter = 채점 전에 걸러진 장 수) */
export type Composition = { total: number; auto: number; review: number; center: number; filter: number }
/** corrected = 화면에 보이는 수정 장수(반올림), correctedExact = 비율 계산용 반올림 전 값 */
export type StageStat = Composition & { stage: string; corrected: number; correctedExact: number; rate: number; progresses: ProgressStat[] }
export type SubjectStat = Composition & { subject: Subject; corrected: number; correctedExact: number; rate: number; stages: StageStat[]; overCount: number; reviewProgresses: number }
// 과목별 처리 구성의 표시 순서(기준설정 화면의 과목별 배정 비중과 같은 순서)
export const subjectOrder: Subject[] = ['국어', '수학', '영어', '과학'].filter((item): item is Subject => (subjects as readonly string[]).includes(item))

// 과목·단계·진도번호 처리 구성과 오류율.
// - 단계 장 수: 대시보드 실적(performanceData)의 단계별 제출량
// - 구성: 단계 장 수를 저장된 배정별 진도번호 처리량 비중으로 나눈다(기준설정 배정이 바뀌면 함께 바뀜)
// - 오류율: 검수배정 진도번호의 처리결과(progressResults)로 계산. 진도번호 값은 기준설정 화면과 같다.
// 프로토타입은 두 mock의 장 수 규모가 다르다(진도번호 장 수 = 기준설정 처리결과 규모). 실제 서비스는 같은 집계 API에서 내려받는다.
export function buildSubjectStats(ruleSettings: RuleSettings, month: string): SubjectStat[] {
  const start = `${month}-01`
  const end = monthEnd(month)
  const monthRows = performanceData.filter((row) => row.date >= start && row.date <= end)
  return subjectOrder.map((subject) => {
    let overCount = 0
    let reviewProgresses = 0
    const stages = curriculumStages[subject].map((stage): StageStat => {
      const stageSettings = ruleSettings[stageKey(subject, stage)] ?? {}
      const progresses = progressNumbers.map((progress): ProgressStat => {
        const route = effectiveResult(stageSettings[progress])
        const result = getProgressResult(subject, stage, progress, stageSettings[progress], start, end)
        const rate = route === '검수후확정' ? roundRate(percent(result.corrected, result.review)) : 0
        if (route === '검수후확정') {
          reviewProgresses += 1
          if (result.review > 0 && rate > ERROR_RATE_THRESHOLD) overCount += 1
        }
        return { stage, progress, route, total: result.total, review: result.review, corrected: result.corrected, rate }
      })
      const routeVolume = (route: RuleResult) => progresses.filter((item) => item.route === route).reduce((sum, item) => sum + item.total, 0)
      const rawTotal = progresses.reduce((sum, item) => sum + item.total, 0)
      const rawReview = routeVolume('검수후확정')
      const rawCorrected = progresses.reduce((sum, item) => sum + item.corrected, 0)
      // 제출량 중 필터링된 장 수를 먼저 빼고, 남은 처리량을 배정별로 나눈다.
      const submitted = monthRows.filter((row) => row.subject === subject && row.stage === stage).reduce((sum, row) => sum + row.total, 0)
      const filter = Math.round(submitted * getFilteredShare(subject, stage, month))
      const processed = submitted - filter
      const auto = rawTotal ? Math.round(processed * routeVolume('자동확정') / rawTotal) : 0
      const review = rawTotal ? Math.round(processed * rawReview / rawTotal) : 0
      const center = processed - auto - review
      // 비율은 반올림 전 수정 장수로 계산한다(장 수가 작을 때 단계 오류율이 같은 값으로 뭉치지 않도록).
      const correctedExact = rawReview ? review * rawCorrected / rawReview : 0
      const corrected = Math.round(correctedExact)
      return { stage, total: submitted, filter, auto, review, center, corrected, correctedExact, rate: roundRate(percent(correctedExact, review)), progresses }
    })
    const sum = (key: 'total' | 'filter' | 'auto' | 'review' | 'center' | 'corrected' | 'correctedExact') => stages.reduce((value, item) => value + item[key], 0)
    const review = sum('review')
    const corrected = sum('corrected')
    const correctedExact = sum('correctedExact')
    return { subject, total: sum('total'), filter: sum('filter'), auto: sum('auto'), review, center: sum('center'), corrected, correctedExact, rate: roundRate(percent(correctedExact, review)), stages, overCount, reviewProgresses }
  })
}
