/**
 * 단위 변환 — 벽체 모듈 전용 (순수 함수).
 *
 * 벽체 검토는 kN/m² (측압) 과 N·mm·MPa (부재검토) 를 오가므로
 * 환산을 코드 여기저기에 흩뿌리지 않고 **이 파일에서만** 수행한다.
 * 슬래브 엔진과 동일한 단위계 규약을 따른다.
 *
 *   길이   mm   (입력이 m 이면 즉시 mm 로 바꾼다)
 *   힘     N    (보고 표기는 kN)
 *   응력   MPa = N/mm²
 *   압력   kN/m²  ↔  N/mm² 는 1,000 배 차이
 *   선하중 N/mm
 *
 * 핵심 항등식 (슬래브 엔진 주석과 같은 근거):
 *   p[kN/m²] × a[m] = w[N/mm]      — 수치가 그대로 옮겨간다
 *   1 kN/m² = 1e3 N / 1e6 mm² = 1e-3 N/mm²
 */

export const m_to_mm = (v) => v * 1000;
export const mm_to_m = (v) => v / 1000;
export const kN_to_N = (v) => v * 1000;
export const N_to_kN = (v) => v / 1000;

/** kN/m² → N/mm² (=MPa) */
export const kNm2_to_Nmm2 = (v) => v / 1000;
/** N/mm² (=MPa) → kN/m² */
export const Nmm2_to_kNm2 = (v) => v * 1000;

/**
 * 면압 → 선하중.  w[N/mm] = p[N/mm²] × 부담폭[mm]
 * @param {number} pressure_kNm2 면압 (kN/m²)
 * @param {number} width_mm      부담폭 (mm)
 * @returns {number} 선하중 (N/mm)
 */
export const lineLoad_Nmm = (pressure_kNm2, width_mm) => kNm2_to_Nmm2(pressure_kNm2) * width_mm;

/** 부담면적 (m²) — 두 변을 mm 로 받는다 */
export const tributaryArea_m2 = (a_mm, b_mm) => mm_to_m(a_mm) * mm_to_m(b_mm);

/** 면압 × 부담면적 = 작용력 (kN) */
export const force_kN = (pressure_kNm2, area_m2) => pressure_kNm2 * area_m2;

/**
 * 원형강관 단면성능 — 기하식으로 매번 산출한다 (상수 하드코딩 금지).
 * @param {number} outerDiameter_mm D
 * @param {number} thickness_mm     t
 */
export function circularTubeSection(outerDiameter_mm, thickness_mm) {
  const D = outerDiameter_mm;
  const d = D - 2 * thickness_mm;
  const A = (Math.PI / 4) * (D ** 2 - d ** 2);
  const I = (Math.PI / 64) * (D ** 4 - d ** 4);
  const Z = I / (D / 2);
  return { D, d, t: thickness_mm, A, I, Z };
}

export const CIRCULAR_TUBE_FORMULA = {
  A: 'A = π/4 · (D² − d²)',
  I: 'I = π/64 · (D⁴ − d⁴)',
  Z: 'Z = I / (D/2)',
  note: 'd = D − 2t (내경)',
};
