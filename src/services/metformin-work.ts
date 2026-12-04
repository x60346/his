// 顯影劑後暫停 Metformin 提醒的內部工具（index 不匯出、不會被包成 API）：首頁數字、帶到病人、主治清單共用同一個範圍
import type { ImagingExam } from '@/types'
import { db } from '@/mock/db'

/**
 * 這位主治還沒處理的 Metformin 提醒：只算病人還在住院的。
 * 「已處理」按鈕只在住院醫囑的檢查分頁，出院後點不到：算進來首頁會一直掛著數字、點進去卻找不到病人
 */
export const openMetforminAlerts = (doctorId: string | undefined): ImagingExam[] =>
  db.imagingExams.filter((e) => e.metforminAlert && !e.metforminAlert.ackAt && e.metforminAlert.doctorId === doctorId && !!e.admissionId && db.admissions.some((a) => a.id === e.admissionId && a.status === 'admitted'))
