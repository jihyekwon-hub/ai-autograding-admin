import { CURRENT_MONTH, type Subject } from './curriculum'
import { buildSubjectStats, monthEnd } from './dashboardStats'
import { initialRuleSettings } from './operationRules'
import { initialReviewers, type ReviewerSubject } from './reviewers'

export type ErrorType = '글자 오인식' | '숫자 자리수 오류' | 'LP 낮음' | '특정 장 반복 오류' | '기타'
export type ErrorStatus = '수정완료' | '검토중'

export type GradingError = {
  id: string
  timestamp: string
  reviewerId: string
  subject: ReviewerSubject
  stage: string
  progress: number
  question: number
  page: number
  type: ErrorType
  before: string
  after: string
  detail: string
  status: ErrorStatus
}

const typeDetails: Record<ErrorType, string> = {
  '글자 오인식': '문자 형태를 유사 문자로 인식해 정답 판정을 수정',
  '숫자 자리수 오류': '숫자 자리수 또는 배열을 잘못 인식해 정답값 수정',
  'LP 낮음': '자동채점 신뢰도 기준 미달로 재채점 후 판정 수정',
  '특정 장 반복 오류': '동일 장에서 반복 판정 오류가 발생해 검수 결과로 수정',
  '기타': '답안 형식 또는 예외 케이스를 운영기준에 맞게 수정',
}

const errorTypes: ErrorType[] = ['글자 오인식', '숫자 자리수 오류', 'LP 낮음', '특정 장 반복 오류', '기타']

function hash(text: string) {
  let value = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index)
    value = Math.imul(value, 16777619)
  }
  return value >>> 0
}

const pad = (value: number) => String(value).padStart(2, '0')

// 진도번호를 담당 범위에 포함한 검수교사(없으면 같은 과목 교사, 그래도 없으면 첫 교사)
function reviewersFor(subject: Subject, stage: string, progress: number) {
  const exact = initialReviewers.filter((reviewer) => reviewer.ranges.some((range) => range.subject === subject && range.stage === stage && progress >= range.progressFrom && progress <= range.progressTo))
  if (exact.length) return exact
  const sameSubject = initialReviewers.filter((reviewer) => reviewer.subject === subject || reviewer.ranges.some((range) => range.subject === subject))
  return sameSubject.length ? sameSubject : initialReviewers.slice(0, 1)
}

// n장을 진도번호별 수정 장수 비중으로 나눈다(최대 나머지 방식).
function allocate(total: number, weights: number[]) {
  const sum = weights.reduce((value, weight) => value + weight, 0)
  if (!sum || !total) return weights.map(() => 0)
  const raw = weights.map((weight) => total * weight / sum)
  const counts = raw.map(Math.floor)
  const order = raw.map((value, index) => ({ index, rest: value - Math.floor(value) })).sort((a, b) => b.rest - a.rest)
  const remaining = total - counts.reduce((value, count) => value + count, 0)
  for (let k = 0; k < remaining; k += 1) counts[order[k].index] += 1
  return counts
}

/**
 * 기준월 수정 내역(문항 단위) mock.
 * 대시보드 오류율의 단계별 수정 장수(초기 배정기준 기준)만큼 답안을 만들고, 답안마다 수정 문항 1~2개를 둔다.
 * 그래서 수정 내역 건수(문항) ≥ 대시보드 수정 장수(답안)이고, 과목·단계·진도번호 분포도 대시보드와 같다.
 */
function createMonthCorrections(month: string): GradingError[] {
  const rows: GradingError[] = []
  const lastDay = Number(monthEnd(month).slice(8, 10))
  buildSubjectStats(initialRuleSettings, month).forEach((subjectStat) => {
    subjectStat.stages.forEach((stageStat) => {
      const candidates = stageStat.progresses.filter((item) => item.review > 0 && item.correctedExact > 0)
      const sheets = allocate(stageStat.corrected, candidates.map((item) => item.correctedExact))
      candidates.forEach((item, candidateIndex) => {
        for (let sheet = 0; sheet < sheets[candidateIndex]; sheet += 1) {
          const seed = hash(`${month}|${item.stage}|${item.progress}|${sheet}|${subjectStat.subject}`)
          const reviewers = reviewersFor(subjectStat.subject, item.stage, item.progress)
          const reviewer = reviewers[seed % reviewers.length]
          const timestamp = `${month}-${pad(1 + seed % lastDay)} ${pad(9 + (seed >>> 5) % 9)}:${pad((seed >>> 9) % 60)}`
          const page = 60 + (seed >>> 13) % 40
          // 답안 5장 중 1장꼴로 한 답안에서 2문항을 수정한다.
          const questionCount = (seed >>> 17) % 5 === 0 ? 2 : 1
          const firstQuestion = 1 + (seed >>> 3) % 10
          for (let q = 0; q < questionCount; q += 1) {
            const qSeed = seed + q * 7
            const type = errorTypes[qSeed % errorTypes.length]
            const toCorrect = qSeed % 3 !== 0
            rows.push({
              id: `ERR${month.replace('-', '')}${String(rows.length + 1).padStart(3, '0')}`,
              timestamp,
              reviewerId: reviewer.id,
              subject: subjectStat.subject,
              stage: item.stage,
              progress: item.progress,
              question: 1 + (firstQuestion - 1 + q * 3) % 10,
              page,
              type,
              before: toCorrect ? '오답' : '정답',
              after: toCorrect ? '정답' : '오답',
              detail: typeDetails[type],
              status: '수정완료',
            })
          }
        }
      })
    })
  })
  return rows.sort((a, b) => b.timestamp.localeCompare(a.timestamp))
}

const monthCache = new Map<string, GradingError[]>()

/** 기준월의 수정 내역(최신순). 처음 조회할 때 만들어 캐시한다. */
export function getMonthCorrections(month: string) {
  if (!monthCache.has(month)) monthCache.set(month, month <= CURRENT_MONTH ? createMonthCorrections(month) : [])
  return monthCache.get(month)!
}

export function createErrorFromCorrection(error: Omit<GradingError, 'id' | 'timestamp'>): GradingError {
  return { ...error, id: `ERR${Date.now()}`, timestamp: new Date().toISOString().slice(0, 16).replace('T', ' ') }
}
