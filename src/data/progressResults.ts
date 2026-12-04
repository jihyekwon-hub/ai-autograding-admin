import { TODAY } from './curriculum'
import type { LpRange, ProgressSetting } from './operationRules'
import { dataMonthFactors, submissionProfile } from './submissionProfile'

// 진도번호별 처리결과 mock 데이터. 실제 서비스에서는 처리결과 집계 API가 실시간 값을 내려준다.
// 처리결과 = 회원에게 발송까지 모든 작업이 끝난(완료) 장 수.
// 전체 제출 = 조회기간 동안 해당 진도번호로 제출된 답안 총량(submissionProfile.ts 기반).
// 진도번호는 배정을 여러 개 가질 수 있고, 답안은 LP가 속한 배정 범위로 나뉜다(어느 범위에도 없거나 배정이 없으면 채점센터).
// 오류 = 검수후확정 장 중 검수교사가 AI 판정을 수정한 뒤 확정한 장 수.

/** 오류율 관리 기준(%): 이 값을 넘으면 주의 대상 */
export const ERROR_RATE_THRESHOLD = 1

// 오류율 예시 차이: 대부분 진도번호는 관리 기준(1%) 아래이고, 국어 일부 단계의 특정 진도번호(hot spot)가
// 기준을 넘고, 그 영향으로 국어 과목 오류율(약 1.1%)만 관리 기준을 조금 넘는다.
const subjectErrorBias: Record<string, number> = { 국어: 0.003, 과학: 0.0008, 영어: 0.0006, 수학: 0 }
/** 단계별 [오류가 높은 진도번호 비율(%), 추가 오류율] */
const stageHotSpots: Record<string, [number, number]> = { '국어|2A': [35, 0.024], '국어|A1': [30, 0.022], '국어|B1': [20, 0.02] }

/** corrected = 수정 장수(반올림), correctedExact = 집계용 반올림 전 값(장 수가 작은 진도번호가 0으로 사라지지 않게) */
export type ProgressResult = { total: number; auto: number; review: number; center: number; corrected: number; correctedExact: number }

function hash(text: string) {
  let value = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index)
    value = Math.imul(value, 16777619)
  }
  return value >>> 0
}

// 요일별 제출 비중(평일 1, 토요일 0.6, 일요일 0.35)
function weekdayWeight(day: string) {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay()
  return weekday === 0 ? 0.35 : weekday === 6 ? 0.6 : 1
}

const monthWeightCache = new Map<string, number>()
/** 한 달 전체(기준일 이후 포함)의 요일 비중 합. 월 제출량을 날짜별로 나눌 때 쓴다. */
function monthWeight(month: string) {
  const cached = monthWeightCache.get(month)
  if (cached !== undefined) return cached
  const lastDay = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()
  let weight = 0
  for (let day = 1; day <= lastDay; day += 1) weight += weekdayWeight(`${month}-${String(day).padStart(2, '0')}`)
  monthWeightCache.set(month, weight)
  return weight
}

/**
 * 진도번호의 월 제출량: 제출량 프로파일(submissionProfile) × 월 계수.
 * 월 계수는 2026년 1~6월은 dataMonthFactors, 그 밖의 달은 단계·월마다 약 ±3% mock 값.
 */
function monthVolume(subject: string, stage: string, progress: number, month: string) {
  const key = `${subject}|${stage}`
  const average = submissionProfile[key]?.[progress - 1] ?? 0
  const factor = dataMonthFactors[key]?.[month] ?? 1 + ((hash(`${key}|${month}|volume`) % 61) - 30) / 1000
  return average * factor
}

/**
 * 진도번호 답안의 LP 분포(mock): LP가 x 이하인 답안 비율 = (x / 100) ^ k, k는 진도번호마다 9~14.
 * 대략 LP 95 초과 약 45%, 85~95 약 35%, 85 이하 약 20%로, AI 판정 신뢰도가 높은 답안이 많다.
 */
function lpExponent(subject: string, stage: string, progress: number) {
  return 9 + (hash(`${subject}|${stage}|${progress}|lp`) % 51) / 10
}
const lpShare = (range: LpRange, exponent: number) => Math.max(0, (Math.min(100, range.lpMax) / 100) ** exponent - (Math.max(0, range.lpMin) / 100) ** exponent)

/** 진도번호 답안 중 자동확정·검수후확정으로 처리되는 비율(나머지는 채점센터) */
export function assignmentShares(subject: string, stage: string, progress: number, setting: ProgressSetting | undefined) {
  const exponent = lpExponent(subject, stage, progress)
  const auto = setting?.자동확정 ? lpShare(setting.자동확정, exponent) : 0
  const review = setting?.검수후확정 ? Math.min(1 - auto, lpShare(setting.검수후확정, exponent)) : 0
  return { auto, review }
}

/** 진도번호의 월평균 제출장수(제출량 프로파일). 기준설정 화면의 배정 비중 그래프에 쓴다. */
export const averageMonthlyVolume = (subject: string, stage: string, progress: number) => submissionProfile[`${subject}|${stage}`]?.[progress - 1] ?? 0

function daysBetween(start: string, end: string) {
  const days: string[] = []
  const last = end > TODAY ? TODAY : end
  for (let date = new Date(`${start}T00:00:00Z`); date.toISOString().slice(0, 10) <= last; date.setUTCDate(date.getUTCDate() + 1)) {
    days.push(date.toISOString().slice(0, 10))
  }
  return days
}

export function getProgressResult(subject: string, stage: string, progress: number, setting: ProgressSetting | undefined, start: string, end: string): ProgressResult {
  const shares = assignmentShares(subject, stage, progress, setting)
  const result: ProgressResult = { total: 0, auto: 0, review: 0, center: 0, corrected: 0, correctedExact: 0 }
  let corrected = 0
  // 진도번호마다 고유한 기본 오류율(대부분 약 0.6%, 드물게 1.5%까지)에 과목 차이와 hot spot을 더하고, 달마다 조금씩 낮아진다.
  const unit = (hash(`${subject}|${stage}|${progress}|error`) % 1000) / 1000
  const hotSpot = stageHotSpots[`${subject}|${stage}`]
  const hotRoll = hash(`${subject}|${stage}|${progress}|hot`)
  // hot spot 진도번호마다 추가 오류율을 60%~140%로 달리해 값이 고르게 같지 않게 한다.
  const hot = hotSpot && hotRoll % 100 < hotSpot[0] ? hotSpot[1] * (0.6 + (hotRoll >>> 8) % 81 / 100) : 0
  const baseErrorRate = 0.0055 + unit ** 25 * 0.01 + (subjectErrorBias[subject] ?? 0) + hot
  daysBetween(start, end).forEach((day) => {
    const seed = hash(`${subject}|${stage}|${progress}|${day}`)
    const month = day.slice(0, 7)
    // 진도번호 하루 제출량: 월 제출량을 요일 비중으로 나눈다(평일 > 토요일 > 일요일).
    const total = Math.round(monthVolume(subject, stage, progress, month) * weekdayWeight(day) / monthWeight(month))
    // 하루 제출량을 LP 범위별 배정 비율로 나눈다.
    const auto = Math.round(total * shares.auto)
    const review = Math.min(total - auto, Math.round(total * shares.review))
    result.total += total
    result.auto += auto
    result.center += total - auto - review
    if (review > 0) {
      result.review += review
      const monthIndex = Math.max(0, (Number(day.slice(0, 4)) - 2026) * 12 + Number(day.slice(5, 7)) - 1)
      const dayNoise = (((seed >>> 9) % 7) - 3) * 0.0003
      corrected += review * Math.max(0.001, baseErrorRate - monthIndex * 0.0001 + dayNoise)
    }
  })
  result.corrected = Math.round(corrected)
  result.correctedExact = corrected
  return result
}
