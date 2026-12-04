import type { Subject } from './curriculum'

function hash(text: string) {
  let value = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index)
    value = Math.imul(value, 16777619)
  }
  return value >>> 0
}

/**
 * 필터링 비율(0~1): 제출 답안 중 채점 전에 걸러져 AI·채점센터로 가지 않는 장 수의 비율.
 * 프로토타입은 과목·단계·월마다 약 8.5%~11.5%(평균 약 10%) mock 값. 실제 서비스는 필터링 집계값을 받는다.
 */
export function getFilteredShare(subject: Subject, stage: string, month: string) {
  return 0.085 + (hash(`${subject}|${stage}|${month}|filter`) % 1000) / 1000 * 0.03
}
