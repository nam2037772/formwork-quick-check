/**
 * 벽체 유로폼 검토 엔진 (순수 함수, UI 의존 없음)
 *
 * 하중전달 경로 — **모델 β** (분석문서 §10.4, 절차서 §4.2)
 *
 *   콘크리트 측압 P
 *     → 유로폼 면판(합판)   지간 = 패널 리브 간격
 *     → 유로폼 세로프레임   지간 = 띠장 수직간격        ← 제품 성능값 미확보(검토보류)
 *     → 수평 띠장           지간 = 폼타이 수평간격
 *     → 폼타이              부담면적 = 띠장 수직간격 × 폼타이 수평간격
 *
 * 하중원은 STEP 1 의 측압 P 하나뿐이며, 이후 어떤 모듈도 P 를 다시 계산하지 않는다.
 *
 * 단위계: N, mm, MPa 정합. 환산은 units.js 에서만 수행한다.
 *
 * 판정 상태 (슬래브 3종 + 1종 추가)
 *   PASS / WARN / FAIL  — 슬래브 모듈과 동일
 *   PENDING             — 근거 성능값 미확보. **억지로 PASS 시키지 않는다**
 */

import {
  checkBeamMember,
  calculateAllowableSpacing,
  recommendSpacing,
  allowableDeflection,
  WARN_UTILIZATION,
} from '../engine.js';
import { PLYWOOD, SHAPE_FACTORS, SHAPE_FACTOR_SOURCE, LOAD_COMBINATIONS, MVP_LOAD_COMBINATION } from '../standards.js';
import { calculateLateralPressure } from './pressure.js';
import {
  getEuroformPanel,
  getWaleSection,
  getFormTie,
  allowableTieTension_kN,
  ALLOWABLE_TIE_TENSION_META,
  FORM_TIE_SAFETY_FACTOR,
  FORM_TIE_SOURCE,
  PANEL_FRAME,
  PANEL_ALLOWABLE_PRESSURE,
  PRESSURE_RULES,
  PANEL_FACE_NOTE,
  WALE_BUNDLE_RULE,
  WALL_DEFAULTS,
  WALL_INSTALLATION_NOTES,
  WALL_SCOPE_LIMITS,
} from './standards-wall.js';
import { lineLoad_Nmm, tributaryArea_m2, force_kN, kN_to_N } from './units.js';

/** 상태 우선순위 — FAIL(확정 불량) > PENDING(판단 불가) > WARN > PASS */
const STATUS_RANK = { PASS: 0, WARN: 1, PENDING: 2, FAIL: 3 };
export const worstWallStatus = (...list) =>
  list.filter(Boolean).reduce((a, b) => (STATUS_RANK[b] > STATUS_RANK[a] ? b : a), 'PASS');

export const WALL_STATUS_LABELS = {
  PASS: '적정',
  WARN: '적정',
  FAIL: '부적정',
  /**
   * 판정 가능한 부재는 모두 만족하지만 **참고검토에서 확정된 기준초과가 있는** 상태.
   * 2026-08 감사 신설 — 이런 경우를 '적정'(초록)으로 표시하면 사용자가
   * "문제 없음"으로 오독한다.
   */
  EXCEEDS: '기준 초과 항목 있음',
  PENDING: '제품자료 확인 필요',
  NOT_APPLICABLE: '검토 불가',
};

export const WALL_GOVERNING_LABELS = {
  bending: '휨',
  shear: '전단',
  deflection: '처짐',
  tension: '인장',
  lateralPressure: '측압',
};

/**
 * 판정 — 허용값이 없으면 PENDING 을 돌려준다 (0 이나 Infinity 로 얼버무리지 않는다).
 */
function judgeWall(actual, allowable, source, extra = {}) {
  if (!Number.isFinite(allowable) || allowable <= 0) {
    return { actual, allowable: null, utilization: null, status: 'PENDING', source, ...extra };
  }
  const utilization = actual / allowable;
  return {
    actual,
    allowable,
    utilization,
    status: utilization > 1 ? 'FAIL' : utilization > WARN_UTILIZATION ? 'WARN' : 'PASS',
    source,
    ...extra,
  };
}

/** 여러 검토항목 중 응력비가 확정된 것들의 최댓값 (없으면 null) */
function definiteUtilization(checks) {
  const list = checks.map((c) => c?.utilization).filter((v) => Number.isFinite(v));
  return list.length ? Math.max(...list) : null;
}

/** 응력비가 가장 큰 확정 검토항목의 이름 */
function governingOf(checks) {
  const entries = Object.entries(checks).filter(([, c]) => Number.isFinite(c?.utilization));
  if (!entries.length) return null;
  return entries.reduce((a, b) => (a[1].utilization >= b[1].utilization ? a : b))[0];
}

const stressFactor = () => LOAD_COMBINATIONS[MVP_LOAD_COMBINATION].factor; // CASE 1 = 1.00

// ─────────────────────────────────────────────────────────────
// STEP 2-1. 유로폼 면판 (합판)  →  리브 간격 적정성
// ─────────────────────────────────────────────────────────────

/**
 * 면판은 폭 1,000mm 의 단위폭 띠로 보고 리브 사이를 지지하는 단순보로 검토한다.
 * 재료값은 KDS 21 50 00 표 2.2-2 (verified) — 슬래브 모듈과 동일한 값을 쓴다.
 */
export function checkPanelFace({
  designPressure_kNm2,
  ribSpacing_mm,
  thickness_mm = 12,
  grade = 'B',
}) {
  const b = 1000;
  const section = {
    b,
    h: thickness_mm,
    A: b * thickness_mm,
    Z: (b * thickness_mm ** 2) / 6,
    I: (b * thickness_mm ** 3) / 12,
    E: PLYWOOD.E,
    fb: PLYWOOD.fb,
    fs: PLYWOOD.fs,
    shapeFactor_k: PLYWOOD.shapeFactor_k,
  };
  const w = lineLoad_Nmm(designPressure_kNm2, b);

  const evaluate = (span) =>
    checkBeamMember({ lineLoad_Nmm: w, span_mm: span, section, grade, stressFactor: stressFactor() });
  const result = evaluate(ribSpacing_mm);
  const allowableSpacing_mm = calculateAllowableSpacing((span) => ({
    utilization: evaluate(span).utilization,
  }), { lo: 10, hi: 1200 });

  return {
    member: 'panelFace',
    label: `유로폼 면판 (합판 ${thickness_mm}mm)`,
    section,
    tributaryWidth_mm: b,
    ...result,
    actualSpacing_mm: ribSpacing_mm,
    allowableSpacing_mm,
    recommendedSpacing_mm: recommendSpacing(allowableSpacing_mm),
    spacingLabel: '패널 리브 간격',
    spacingAdjustable: false, // 제품 고유 치수 — 현장에서 바꿀 수 없다
    source: PLYWOOD.source,
    verification: PLYWOOD.verification,
    note: PANEL_FACE_NOTE,
    /**
     * 재료값(표 2.2-2)은 기준값이지만 **지간(리브 간격)은 기준에 규정이 없는 제품값**이다.
     * 따라서 이 검토는 "입력한 리브 간격에서의 면판 참고검토" 이며,
     * 제조사 인증 패널 자체의 합·부를 뜻하지 않는다.
     */
    isReferenceCheck: true,
    assumedSpanNote:
      `지간으로 쓴 리브 간격 ${Math.round(ribSpacing_mm)}mm 는 기준에 규정이 없는 제품값입니다. ` +
      '실제 사용 제품의 리브 간격을 확인한 뒤 재검토하십시오.',
  };
}

// ─────────────────────────────────────────────────────────────
// STEP 2-2. 유로폼 세로프레임  →  제품 성능값 미확보 (검토보류)
// ─────────────────────────────────────────────────────────────

/**
 * 세로프레임(측면보강재)은 면판에서 전달된 하중을 받아 띠장 사이를 지지한다.
 *
 * ⚠ 2026-08 감사 이전에는 "제품 성능값 미확보"로 검토를 보류했으나,
 *   KDS 21 50 00 **표 2.2-4** 가 측면보강재의 강종·단면계수·단면2차모멘트·
 *   허용휨응력을 직접 규정하고 있어 **휨·처짐 검토가 가능하다.**
 *
 * 전단은 표 2.2-4 에 단면적 A 와 허용전단응력이 없으므로 **검토하지 않는다**
 * (값을 지어내지 않고 미검토로 명시한다).
 *
 * 부담폭은 패널 폭 전체를 1본이 부담하는 것으로 **보수적으로** 둔다.
 */
export function checkPanelFrame({ designPressure_kNm2, panelWidth_mm, waleSpacing_mm, grade = 'B' }) {
  const w = lineLoad_Nmm(designPressure_kNm2, panelWidth_mm);
  const E = 210000; // KDS 14 30 05 표 3.3-6 강과 주강의 탄성계수

  const evaluate = (span) => {
    const M = (w * span * span) / 8;
    const delta = (5 * w * span ** 4) / (384 * E * PANEL_FRAME.I);
    const def = allowableDeflection(span, grade);
    const bending = judgeWall(M / PANEL_FRAME.Z, PANEL_FRAME.fb * stressFactor(), PANEL_FRAME.source);
    const deflection = judgeWall(delta, def.value, def.source, { detail: def });
    const checks = { bending, deflection };
    return {
      M,
      delta,
      ...checks,
      checks,
      utilization: definiteUtilization([bending, deflection]),
      governingCheck: governingOf(checks),
      status: worstWallStatus(bending.status, deflection.status),
    };
  };

  const result = evaluate(waleSpacing_mm);
  const allowableSpacing_mm = calculateAllowableSpacing(
    (span) => ({ utilization: evaluate(span).utilization ?? 0 }),
    { lo: 10, hi: 3000 },
  );

  return {
    member: 'panelFrame',
    label: '유로폼 세로프레임',
    spec: PANEL_FRAME,
    section: { Z: PANEL_FRAME.Z, I: PANEL_FRAME.I, E, fb: PANEL_FRAME.fb },
    tributaryWidth_mm: panelWidth_mm,
    lineLoad_Nmm: w,
    span_mm: waleSpacing_mm,
    model: '등분포하중 단순보 (지간 = 띠장 수직간격)',
    ...result,
    spacingLabel: '띠장 수직간격',
    actualSpacing_mm: waleSpacing_mm,
    allowableSpacing_mm,
    recommendedSpacing_mm: allowableSpacing_mm > 0 ? recommendSpacing(allowableSpacing_mm) : null,
    spacingAdjustable: true,
    shearEvaluated: false,
    shearNote: PANEL_FRAME.shearNote,
    tributaryNote: PANEL_FRAME.tributaryNote,
    source: PANEL_FRAME.source,
    sources: { section: PANEL_FRAME.source, E: 'KDS 14 30 05 표 3.3-6', deflection: result.deflection.source },
    verification: PANEL_FRAME.verification,
  };
}

// ─────────────────────────────────────────────────────────────
// STEP 2-3. 유로폼 패널 허용하중 확인 (종합판정용)
// ─────────────────────────────────────────────────────────────

/**
 * 패널 전체(강제 틀 합판 거푸집)의 허용하중 확인.
 *
 * ⚠ 2026-08 감사: 종전에는 사용자가 제조사 허용측압을 넣지 않으면 PENDING 이었으나,
 *   KDS 21 50 00 **2.2.4(3)** 이 강제 틀 합판 거푸집의 최대 허용하중을
 *   **40.0 kN/m²** 로 규정하고 있으므로 이를 기본값으로 쓴다.
 *   사용자가 공인시험성적서 값을 입력하면 그 값이 우선한다.
 */
export function checkEuroformPanel({ designPressure_kNm2, panelAllowablePressure_kNm2 }) {
  const actual = designPressure_kNm2;
  const userSupplied =
    Number.isFinite(panelAllowablePressure_kNm2) && panelAllowablePressure_kNm2 > 0;
  const allowable = userSupplied ? panelAllowablePressure_kNm2 : PANEL_ALLOWABLE_PRESSURE.value;
  const utilization = actual / allowable;

  return {
    member: 'euroform',
    label: '유로폼 패널 (허용하중)',
    actual,
    allowable,
    utilization,
    status: actual <= allowable ? (utilization > WARN_UTILIZATION ? 'WARN' : 'PASS') : 'FAIL',
    allowableSource: userSupplied
      ? '공인시험성적서 등 사용자 입력값'
      : PANEL_ALLOWABLE_PRESSURE.source,
    userSupplied,
    source: userSupplied ? '사용자 입력 허용하중' : PANEL_ALLOWABLE_PRESSURE.source,
    precondition: userSupplied ? null : PANEL_ALLOWABLE_PRESSURE.precondition,
    nonStandardNote: userSupplied ? null : PANEL_ALLOWABLE_PRESSURE.nonStandardNote,
    pending: null,
    spacingLabel: '설계측압 확인',
    actualSpacing_mm: actual, // for display in summary
    allowableSpacing_mm: allowable,
    governingCheck: 'lateralPressure',
    verification: userSupplied ? 'product' : PANEL_ALLOWABLE_PRESSURE.verification,
  };
}

// ─────────────────────────────────────────────────────────────
// STEP 3. 수평 띠장  →  폼타이 수평간격 적정성
// ─────────────────────────────────────────────────────────────

/**
 * 띠장은 유로폼에서 전달된 등분포하중(부담폭 = 띠장 수직간격)을 받아
 * **폼타이 사이를 지지하는 단순보**로 검토한다 (지간 = 폼타이 수평간격).
 *
 * n본 다발은 선하중을 균등 분담하고 1본을 단독 단면으로 검토한다
 * (WALE_BUNDLE_RULE — "2본이니 2배 강하다"로 뭉뚱그리지 않는다).
 *
 * 허용휨·전단응력은 강종 미확정이므로 기본값이 없다.
 * 사용자가 설계기준값·시험성적서 값을 넣으면 그 값으로 검토하고, 없으면 검토보류.
 */
export function checkWale({
  designPressure_kNm2,
  waleSpacing_mm,
  tieSpacingH_mm,
  waleKey = WALL_DEFAULTS.waleKey,
  pieces = WALL_DEFAULTS.walePieces,
  allowableBending_MPa,
  allowableShear_MPa,
  grade = 'B',
}) {
  const spec = getWaleSection(waleKey);
  const n = Math.max(1, Math.round(pieces));
  const k = SHAPE_FACTORS[spec.shape] ?? SHAPE_FACTORS.circularTube;

  const totalLineLoad = lineLoad_Nmm(designPressure_kNm2, waleSpacing_mm); // N/mm (n본 합계)
  const w = totalLineLoad / n; // N/mm — 1본 분담
  const L = tieSpacingH_mm;

  const forces = (span) => ({
    M: (w * span * span) / 8,
    V: (w * span) / 2,
    delta: (5 * w * span ** 4) / (384 * spec.E * spec.I),
  });

  const fbInput = (Number.isFinite(allowableBending_MPa) && allowableBending_MPa > 0) ? allowableBending_MPa : spec.fb;
  const fsInput = (Number.isFinite(allowableShear_MPa) && allowableShear_MPa > 0) ? allowableShear_MPa : spec.fs;

  const fbAllow = Number.isFinite(fbInput) && fbInput > 0 ? fbInput * stressFactor() : null;
  const fsAllow = Number.isFinite(fsInput) && fsInput > 0 ? fsInput * stressFactor() : null;

  const evaluate = (span) => {
    const f = forces(span);
    const def = allowableDeflection(span, grade);
    const bending = judgeWall(f.M / spec.Z, fbAllow, allowableBending_MPa ? 'KDS 14 30 10 (사용자 입력 허용응력)' : 'KDS 14 30 10 (SGT275 프리셋)');
    const shear = judgeWall((k * f.V) / spec.A, fsAllow, allowableShear_MPa ? `${SHAPE_FACTOR_SOURCE.source} (k=${k})` : `KDS 14 30 10 (SGT275 프리셋, k=${k})`);
    const deflection = judgeWall(f.delta, def.value, def.source, { detail: def });
    const checks = { bending, shear, deflection };
    return {
      ...f,
      ...checks,
      checks,
      utilization: definiteUtilization([bending, shear, deflection]),
      governingCheck: governingOf(checks),
      status: worstWallStatus(bending.status, shear.status, deflection.status),
    };
  };

  const result = evaluate(L);

  // 허용 최대 지간 — 별도 역산식 없이 위 검토식을 그대로 역산한다.
  // 응력비가 확정되지 않은 항목(PENDING)은 역산에서 제외된다.
  const allowableSpacing_mm = calculateAllowableSpacing(
    (span) => ({ utilization: evaluate(span).utilization ?? 0 }),
    { lo: 10, hi: 3000 },
  );

  return {
    member: 'wale',
    label: `수평 띠장 ${spec.label} ${n}본`,
    spec,
    pieces: n,
    section: { A: spec.A, Z: spec.Z, I: spec.I, E: spec.E, shapeFactor_k: k },
    bundleRule: WALE_BUNDLE_RULE,
    tributaryWidth_mm: waleSpacing_mm,
    totalLineLoad_Nmm: totalLineLoad,
    lineLoad_Nmm: w,
    span_mm: L,
    model: '등분포하중 단순보 (지간 = 폼타이 수평간격)',
    ...result,
    actualSpacing_mm: L,
    allowableSpacing_mm,
    recommendedSpacing_mm: allowableSpacing_mm > 0 ? recommendSpacing(allowableSpacing_mm) : null,
    spacingLabel: '폼타이 수평간격',
    spacingAdjustable: true,
    allowableStressSupplied: fbAllow !== null && fsAllow !== null,
    /**
     * 허용응력을 **사용자가 직접 넣었는지** — 프리셋(SGT275) 적용 여부와 구분한다.
     * (프리셋도 값이 있으므로 allowableStressSupplied 만으로는 가정임을 알 수 없다)
     */
    stressUserSupplied:
      Number.isFinite(allowableBending_MPa) && allowableBending_MPa > 0 &&
      Number.isFinite(allowableShear_MPa) && allowableShear_MPa > 0,
    presetSteelGrade: spec.steelGrade ?? null,
    allowableBending_MPa: fbAllow !== null ? fbAllow / stressFactor() : null,
    allowableShear_MPa: fsAllow !== null ? fsAllow / stressFactor() : null,
    pending:
      fbAllow === null || fsAllow === null
        ? {
            verification: 'pending',
            title: '띠장 허용응력 확인 필요',
            reason: spec.allowable_note,
            required: [
              fbAllow === null ? '허용휨응력 fb (MPa)' : null,
              fsAllow === null ? '허용전단응력 fs (MPa)' : null,
            ].filter(Boolean),
            action: 'KDS 14 30 10 설계기준값 또는 공인시험성적서 값을 고급 설정에 입력하십시오.',
            note: '발생 휨응력·전단응력은 산정했으나 허용값 근거가 없어 판정을 보류합니다.',
          }
        : null,
    sources: {
      section: `${spec.dimension_source} — 단면성능은 기하식으로 산출`,
      shapeFactor: SHAPE_FACTOR_SOURCE.source,
      deflection: result.deflection.source,
    },
    verification: {
      section: spec.section_verification, // derived
      dimension: spec.dimension_verification, // candidate
      E: spec.E_verification, // candidate
      allowableStress: fbAllow !== null && fsAllow !== null ? 'candidate' : 'pending',
      bundle: WALE_BUNDLE_RULE.verification, // candidate
    },
  };
}

// ─────────────────────────────────────────────────────────────
// STEP 4. 폼타이 (인장)
// ─────────────────────────────────────────────────────────────

/**
 * 폼타이 1본 부담면적 = 띠장 수직간격 × 폼타이 수평간격
 *   (폼타이 수직간격 = 띠장 수직간격 — 타이는 띠장 위치에 물린다)
 * 작용 인장력 Ft = 설계 측압 × 부담면적
 * 허용인장하중 = 표 2.4-1 인장하중 ÷ 안전율 2.0   ← 상수 하드코딩 금지
 */
export function checkFormTie({
  designPressure_kNm2,
  waleSpacing_mm,
  tieSpacingH_mm,
  tieType = WALL_DEFAULTS.tieType,
  safetyFactor = FORM_TIE_SAFETY_FACTOR.value,
}) {
  const tie = getFormTie(tieType) ?? getFormTie(WALL_DEFAULTS.tieType);
  const area_m2 = tributaryArea_m2(waleSpacing_mm, tieSpacingH_mm);
  const tension_kN = force_kN(designPressure_kNm2, area_m2);
  const allowable_kN = allowableTieTension_kN(tie.tensileLoad_kN, safetyFactor);

  const tension = judgeWall(tension_kN, allowable_kN, FORM_TIE_SOURCE.source);

  // 띠장 수직간격을 고정한 채 폼타이 수평간격만 조정했을 때의 허용 최대값
  const evaluateBySpan = (span) => ({
    utilization:
      force_kN(designPressure_kNm2, tributaryArea_m2(waleSpacing_mm, span)) / allowable_kN,
  });
  const allowableSpacing_mm = calculateAllowableSpacing(evaluateBySpan, { lo: 10, hi: 3000 });

  return {
    member: 'formTie',
    label: `폼타이 ${tie.label}`,
    tie,
    tieVerticalSpacing_mm: waleSpacing_mm,
    tieHorizontalSpacing_mm: tieSpacingH_mm,
    tributaryArea_m2: area_m2,
    tributaryNote: `부담면적 = 띠장 수직간격 ${Math.round(waleSpacing_mm)}mm × 폼타이 수평간격 ${Math.round(tieSpacingH_mm)}mm`,
    tensileLoad_kN: tie.tensileLoad_kN,
    safetyFactor,
    // 계산과정 표시와 같은 자릿수를 쓴다 (결과표와 계산과정의 숫자가 달라 보이지 않도록)
    allowableFormula: `${tie.tensileLoad_kN.toFixed(1)} kN ÷ ${safetyFactor.toFixed(1)} = ${allowable_kN.toFixed(2)} kN`,
    tension_kN,
    tension_N: kN_to_N(tension_kN),
    allowable_kN,
    tension,
    checks: { tension },
    ...tension,
    governingCheck: 'tension',
    utilization: tension.utilization,
    status: tension.status,
    actualSpacing_mm: tieSpacingH_mm,
    allowableSpacing_mm,
    recommendedSpacing_mm: allowableSpacing_mm > 0 ? recommendSpacing(allowableSpacing_mm) : null,
    spacingLabel: '폼타이 수평간격',
    spacingAdjustable: true,
    sources: {
      tensileLoad: FORM_TIE_SOURCE.source,
      safetyFactor: FORM_TIE_SAFETY_FACTOR.source,
      allowable: ALLOWABLE_TIE_TENSION_META.source,
    },
    verification: {
      tensileLoad: FORM_TIE_SOURCE.verification, // verified
      safetyFactor: FORM_TIE_SAFETY_FACTOR.verification, // verified
      allowable: ALLOWABLE_TIE_TENSION_META.verification, // derived
    },
  };
}

// ─────────────────────────────────────────────────────────────
// 전체 검토
// ─────────────────────────────────────────────────────────────

/**
 * @typedef {Object} WallReviewInput
 * @property {number} wallHeight_m
 * @property {number} pourRate_mph
 * @property {number} temperature_C
 * @property {number} waleSpacing_mm
 * @property {number} tieSpacingH_mm
 * @property {number} [wallThickness_mm]
 * @property {number} [wallLongSide_m]
 * @property {string} [concreteType]
 * @property {string} [additive]
 * @property {number} [slump_mm]
 * @property {string} [panelKey]
 * @property {number} [ribSpacing_mm]
 * @property {number} [plywoodThickness_mm]
 * @property {string} [waleKey]
 * @property {number} [walePieces]
 * @property {number} [waleAllowableBending_MPa]
 * @property {number} [waleAllowableShear_MPa]
 * @property {string} [tieType]
 * @property {string} [grade]
 * @property {number} [panelAllowablePressure_kNm2]
 */

/** 측압 결과 + 배치값으로 부재 4종을 검토한다 (내부 공용 — 역산 탐색에서도 호출) */
function checkMembers(pressure, opt) {
  const P = pressure.designPressure;
  const panelFace = checkPanelFace({
    designPressure_kNm2: P,
    ribSpacing_mm: opt.ribSpacing_mm,
    thickness_mm: opt.plywoodThickness_mm,
    grade: opt.grade,
  });
  const panelFrame = checkPanelFrame({
    designPressure_kNm2: P,
    panelWidth_mm: opt.panelWidth_mm,
    waleSpacing_mm: opt.waleSpacing_mm,
    grade: opt.grade,
  });
  const wale = checkWale({
    designPressure_kNm2: P,
    waleSpacing_mm: opt.waleSpacing_mm,
    tieSpacingH_mm: opt.tieSpacingH_mm,
    waleKey: opt.waleKey,
    pieces: opt.walePieces,
    allowableBending_MPa: opt.waleAllowableBending_MPa,
    allowableShear_MPa: opt.waleAllowableShear_MPa,
    grade: opt.grade,
  });
  const formTie = checkFormTie({
    designPressure_kNm2: P,
    waleSpacing_mm: opt.waleSpacing_mm,
    tieSpacingH_mm: opt.tieSpacingH_mm,
    tieType: opt.tieType,
  });
  const euroform = checkEuroformPanel({
    designPressure_kNm2: P,
    panelAllowablePressure_kNm2: opt.panelAllowablePressure_kNm2,
  });
  return { panelFace, panelFrame, wale, formTie, euroform };
}

/** 입력 → 측압 → 부재검토 → 종합판정 */
export function reviewWall(input) {
  const cfg = { ...WALL_DEFAULTS, ...input };
  const panel = getEuroformPanel(cfg.panelKey) ?? getEuroformPanel(WALL_DEFAULTS.panelKey);

  const opt = {
    ribSpacing_mm: Number.isFinite(cfg.ribSpacing_mm) && cfg.ribSpacing_mm > 0 ? cfg.ribSpacing_mm : panel.ribSpacing_mm,
    plywoodThickness_mm: cfg.plywoodThickness_mm ?? panel.faceThickness_mm,
    panelWidth_mm: panel.width_mm,
    waleSpacing_mm: cfg.waleSpacing_mm,
    tieSpacingH_mm: cfg.tieSpacingH_mm,
    waleKey: cfg.waleKey,
    walePieces: cfg.walePieces,
    waleAllowableBending_MPa: cfg.waleAllowableBending_MPa,
    waleAllowableShear_MPa: cfg.waleAllowableShear_MPa,
    tieType: cfg.tieType,
    grade: cfg.grade,
    panelAllowablePressure_kNm2: cfg.panelAllowablePressure_kNm2,
  };

  const pressureInput = {
    wallHeight_m: cfg.wallHeight_m,
    pourRate_mph: cfg.pourRate_mph,
    temperature_C: cfg.temperature_C,
    concreteType: cfg.concreteType,
    additive: cfg.additive,
    slump_mm: cfg.slump_mm,
    wallLongSide_m: cfg.wallLongSide_m,
  };
  const pressure = calculateLateralPressure(pressureInput);

  // ── 적용범위 게이트 불통과 → 부재검토 결과를 만들지 않는다 ──
  // (화면에서 감추는 방식이 아니라 결과 자체를 생성하지 않는다 — 슬래브 모듈과 동일 규약)
  if (!pressure.applicable) {
    return {
      kind: 'wall',
      input: cfg,
      panel,
      pressure,
      members: null,
      memberList: [],
      strength: {
        status: 'NOT_APPLICABLE',
        maxUtilization: null,
        label: '구조강도 검토',
        note: '측압을 산정할 수 없으므로 부재검토를 수행하지 않았습니다.',
      },
      overall: 'NOT_APPLICABLE',
      overallLabel: WALL_STATUS_LABELS.NOT_APPLICABLE,
      overallReason: pressure.blockingReasons.map((r) => `${r.text} ${r.action ?? ''}`.trim()).join(' '),
      layout: null,
      installationNotes: WALL_INSTALLATION_NOTES,
      scope: WALL_SCOPE_LIMITS,
      combination: LOAD_COMBINATIONS[MVP_LOAD_COMBINATION],
    };
  }

  const members = checkMembers(pressure, opt);
  // 판정 가능한 부재 — 근거값이 기준 원문으로 확정된 것만 넣는다.
  // (세로프레임은 KDS 표 2.2-4 확보로 2026-08 감사에서 참고 → 판정 대상으로 승격)
  const memberList = [members.panelFrame, members.wale, members.formTie, members.euroform];
  // 참고검토 — 근거값 자체는 기준값이나 **지간이 가정값(리브 간격)** 이라 참고로 둔다
  const referenceList = [members.panelFace];

  let strengthStatus = worstWallStatus(...memberList.map((m) => m.status));
  if (strengthStatus === 'WARN') strengthStatus = 'PASS'; // 벽체는 WARN을 PASS(적정)로 취급
  const maxUtilization = definiteUtilization(memberList);
  const governingMember =
    memberList
      .filter((m) => Number.isFinite(m.utilization))
      .reduce((a, b) => (a.utilization >= b.utilization ? a : b), { utilization: -1 }) ?? null;

  const strength = {
    status: strengthStatus,
    maxUtilization,
    governingMember: governingMember && governingMember.member ? governingMember.member : null,
    governingLabel: governingMember && governingMember.label ? governingMember.label : null,
    failed: memberList.filter((m) => m.status === 'FAIL'),
    pendingMembers: memberList.filter((m) => m.status === 'PENDING'),
    label: '구조강도 검토',
  };

  // ── 확정된 기준초과(참고검토)와 자료 미확인을 절대 섞지 않는다 ──────
  // 사용자가 "제품자료 확인 필요" 를 "문제 없음" 으로 오독하지 않도록,
  // 이미 확정된 초과가 있으면 종합판정 문구가 그것을 먼저 말한다.
  const refFailed = referenceList.filter((m) => m.status === 'FAIL' || m.status === 'WARN');
  const refFailedNames = refFailed
    .map((m) => `${m.label} ${WALL_GOVERNING_LABELS[m.governingCheck] || ''} 기준초과(${Math.round(m.utilization * 100)}%)`)
    .join(', ');

  const failedNames = strength.failed.map((m) => m.label).join(', ');
  const pendingNames = strength.pendingMembers.map((m) => m.label).join(', ');

  let overall;
  if (strengthStatus === 'FAIL') overall = 'FAIL';
  else if (refFailed.length > 0) overall = 'EXCEEDS';
  else if (strengthStatus === 'PENDING') overall = 'PENDING';
  else overall = strengthStatus;

  const pendingTail = pendingNames
    ? ` 아울러 ${pendingNames} 은(는) 근거 성능값이 확정되지 않아 판정을 보류했습니다.`
    : '';

  let overallReason = '';
  if (overall === 'FAIL') {
    overallReason =
      `구조강도가 부족한 부재가 있습니다 — ${failedNames}.` +
      (refFailed.length > 0 ? ` 참고검토에서도 기준 초과가 있습니다 — ${refFailedNames}.` : '') +
      pendingTail;
  } else if (overall === 'EXCEEDS') {
    overallReason =
      `판정 가능한 부재는 모두 만족하지만, 참고검토에서 이미 확정된 기준 초과가 있습니다 — ${refFailedNames}. ` +
      `해당 항목의 전제값(가정한 리브 간격 등)을 실제 제품값으로 확인한 뒤 재검토하십시오.` +
      pendingTail;
  } else if (overall === 'PENDING') {
    overallReason = `${pendingNames} 의 근거 성능값이 확정되지 않아 검토를 완료할 수 없습니다. 판정 가능한 부재와 참고검토 항목은 모두 만족합니다.`;
  } else {
    overallReason = `검토한 모든 부재 및 참고검토 항목이 구조강도를 만족합니다.`;
  }

  return {
    kind: 'wall',
    input: cfg,
    panel,
    pressure,
    members,
    memberList,
    referenceList,
    strength,
    overall,
    overallLabel: WALL_STATUS_LABELS[overall],
    overallReason,
    /** 화면·보고서에서 "확정된 초과" 와 "자료 미확인" 을 분리 표시하기 위한 목록 */
    confirmedExceedances: refFailed.map((m) => ({
      member: m.member,
      label: m.label,
      governingCheck: m.governingCheck,
      actual: m[m.governingCheck]?.actual ?? null,
      allowable: m[m.governingCheck]?.allowable ?? null,
      utilization: m.utilization,
      kind: 'reference',
      basisNote: m.assumedSpanNote ?? null,
    })),
    layout: {
      wallHeight_m: cfg.wallHeight_m,
      wallThickness_mm: cfg.wallThickness_mm,
      panelWidth_mm: panel.width_mm,
      panelHeight_mm: panel.height_mm,
      ribSpacing_mm: opt.ribSpacing_mm,
      waleSpacing_mm: opt.waleSpacing_mm,
      tieSpacingH_mm: opt.tieSpacingH_mm,
      tieSpacingV_mm: opt.waleSpacing_mm,
      tieSpacingV_note: '폼타이는 띠장 위치에 물리므로 폼타이 수직간격 = 띠장 수직간격',
      walePieces: opt.walePieces,
    },
    installationNotes: WALL_INSTALLATION_NOTES,
    scope: WALL_SCOPE_LIMITS,
    combination: LOAD_COMBINATIONS[MVP_LOAD_COMBINATION],
  };
}

// ─────────────────────────────────────────────────────────────
// 개선안 — 실제 검토함수를 반복 호출해 찾은 값만 제시한다
// ─────────────────────────────────────────────────────────────

/**
 * 별도의 역산 공식을 만들지 않는다. `calculateAllowableSpacing` 이
 * **위에서 정의한 실제 검토함수**(checkWale / checkFormTie / checkPanelFace,
 * 그리고 측압 엔진까지 포함)를 반복 호출해 응력비 1.0 이 되는 값을 찾는다.
 * → 개선안 숫자와 판정 숫자가 어긋날 여지가 구조적으로 없다.
 */
export function buildWallRecommendations(result) {
  if (!result || result.overall === 'NOT_APPLICABLE') {
    return {
      applicable: false,
      items: (result?.pressure?.blockingReasons ?? []).map((r) => ({
        key: 'scope',
        title: '적용범위 밖',
        body: r.text,
        action: r.action,
      })),
    };
  }

  const cfg = result.input;
  const panel = result.panel;
  const base = {
    ribSpacing_mm: Number.isFinite(cfg.ribSpacing_mm) && cfg.ribSpacing_mm > 0 ? cfg.ribSpacing_mm : panel.ribSpacing_mm,
    plywoodThickness_mm: cfg.plywoodThickness_mm ?? panel.faceThickness_mm,
    panelWidth_mm: panel.width_mm,
    waleSpacing_mm: cfg.waleSpacing_mm,
    tieSpacingH_mm: cfg.tieSpacingH_mm,
    waleKey: cfg.waleKey,
    walePieces: cfg.walePieces,
    waleAllowableBending_MPa: cfg.waleAllowableBending_MPa,
    waleAllowableShear_MPa: cfg.waleAllowableShear_MPa,
    tieType: cfg.tieType,
    grade: cfg.grade,
    panelAllowablePressure_kNm2: cfg.panelAllowablePressure_kNm2,
  };
  const pressure = result.pressure;

  const JUDGED = ['panelFrame', 'wale', 'formTie', 'euroform'];
  const utilizationWith = (overrides, { press = pressure, only = null } = {}) => {
    const m = checkMembers(press, { ...base, ...overrides });
    const picked = (only ?? JUDGED).map((k) => m[k]);
    const definite = picked.filter((c) => Number.isFinite(c?.utilization));
    if (!definite.length) return { utilization: 0, governing: null };
    const max = definite.reduce((a, b) => (a.utilization >= b.utilization ? a : b));
    return { utilization: max.utilization, governing: max };
  };

  const items = [];
  const SPACING_SCAN = { lo: 50, hi: 1500 };

  // ① 띠장 수직간격 — 세로프레임 지간 · 띠장 부담폭 · 폼타이 부담면적을 동시에 좌우한다
  //    (세로프레임 지간 = 띠장 수직간격이므로 역산 대상에 반드시 포함한다 — 2026-08 감사)
  const WALE_SPAN_MEMBERS = ['panelFrame', 'wale', 'formTie'];
  const allowWale = calculateAllowableSpacing(
    (s) => utilizationWith({ waleSpacing_mm: s }, { only: WALE_SPAN_MEMBERS }),
    SPACING_SCAN,
  );
  const waleGov = allowWale > 0 ? utilizationWith({ waleSpacing_mm: allowWale }, { only: WALE_SPAN_MEMBERS }).governing : null;
  items.push(
    buildSpacingItem('waleSpacing', '띠장 수직간격', cfg.waleSpacing_mm, allowWale, SPACING_SCAN.hi,
      '세로프레임 지간, 띠장 부담폭, 폼타이 부담면적', waleGov),
  );

  // ② 폼타이 수평간격 — 띠장 지간과 폼타이 부담면적을 좌우한다
  const TIE_SPAN_MEMBERS = ['wale', 'formTie'];
  const allowTie = calculateAllowableSpacing(
    (s) => utilizationWith({ tieSpacingH_mm: s }, { only: TIE_SPAN_MEMBERS }),
    SPACING_SCAN,
  );
  const tieGov = allowTie > 0 ? utilizationWith({ tieSpacingH_mm: allowTie }, { only: TIE_SPAN_MEMBERS }).governing : null;
  items.push(
    buildSpacingItem('tieSpacingH', '폼타이 수평간격', cfg.tieSpacingH_mm, allowTie, SPACING_SCAN.hi,
      '띠장 지간과 폼타이 부담면적', tieGov),
  );

  // ②-1 유로폼 면판이 부적정이면 — 리브 간격은 현장 조정 대상이 아니므로 별도로 안내한다
  const face = result.members.panelFace;
  if (face.status === 'FAIL' || face.status === 'WARN') {
    items.push({
      key: 'ribSpacing',
      label: '패널 리브 간격',
      unit: 'mm',
      current: face.actualSpacing_mm,
      allowable: face.allowableSpacing_mm,
      recommended: face.recommendedSpacing_mm,
      solvable: face.allowableSpacing_mm > 0,
      needsReduction: face.allowableSpacing_mm < face.actualSpacing_mm,
      atLimit: false,
      adjustable: false,
      note:
        '리브 간격은 제품 고유 치수이므로 현장에서 조정할 수 없습니다. ' +
        '리브 간격이 더 촘촘한 유로폼 규격을 적용하거나, 실제 사용 제품의 리브 간격을 확인해 다시 검토하십시오.',
    });
  }

  // ③ 타설속도 — 측압 엔진까지 포함해 다시 계산한다
  const rateEvaluate = (R) => {
    const p = calculateLateralPressure({
      wallHeight_m: cfg.wallHeight_m,
      pourRate_mph: R,
      temperature_C: cfg.temperature_C,
      concreteType: cfg.concreteType,
      additive: cfg.additive,
      slump_mm: cfg.slump_mm,
      wallLongSide_m: cfg.wallLongSide_m,
    });
    if (!p.applicable) return { utilization: Infinity };
    return utilizationWith({}, { press: p });
  };
  const maxRate = calculateAllowableSpacing(rateEvaluate, { lo: 0.1, hi: 4.5, steps: 220 });

  /**
   * 설계측압이 하한 30·Cw 에 걸려 **타설속도와 무관하게 일정한** 구간의 상단 R.
   *   P_f(R) = Cw·Cc·[7.2 + 790R/(T+18)] = 30·Cw  를 R 에 대해 푼다.
   * 이 구간 안에서만 "속도를 바꿔도 응력비가 그대로"가 참이다.
   */
  const flatRate = (() => {
    const p0 = pressure.inputs;
    if (!p0 || pressure.formula?.key !== '1.6-3') return null;
    const R = ((PRESSURE_RULES.minimumFactor / p0.Cc - 7.2) * (p0.temperature_C + 18)) / 790;
    return Number.isFinite(R) && R > 0 ? R : null;
  })();

  /**
   * ⚠ 2026-08 감사: 종전 문구는 "최대 N m/hr 까지 현재 응력비 유지 가능" 이었으나
   *   **틀렸다.** maxRate 는 판정 가능한 부재의 응력비가 1.00 에 도달하는 지점이므로
   *   응력비는 유지되는 것이 아니라 그 지점까지 **상승**한다.
   *   실제로 응력비가 유지되는 구간은 설계측압이 하한 30·Cw 에 걸려 있는
   *   R ≤ flatRate 구간뿐이다.
   */
  const rateAtLimitUtil = maxRate > 0 && maxRate < 4.5 ? rateEvaluate(maxRate) : null;
  const rateGovLabel = rateAtLimitUtil?.governing
    ? `${rateAtLimitUtil.governing.label} ${WALL_GOVERNING_LABELS[rateAtLimitUtil.governing.governingCheck] || ''}`.trim()
    : null;

  const flatNote =
    flatRate && flatRate > cfg.pourRate_mph
      ? ` 설계측압은 하한 30·Cw 가 지배하는 R ≤ ${flatRate.toFixed(2)} m/hr 구간에서는 ${pressure.designPressure.toFixed(1)} kN/m² 로 일정하며, 이 구간에서만 응력비가 변하지 않습니다. 이후에는 R 이 커질수록 측압과 응력비가 함께 증가합니다.`
      : '';

  items.push({
    key: 'pourRate',
    label: '콘크리트 타설속도 R',
    unit: 'm/hr',
    current: cfg.pourRate_mph,
    allowable: maxRate > 0 ? maxRate : null,
    recommended: maxRate > 0 ? Math.floor(maxRate * 10) / 10 : null,
    solvable: maxRate > 0,
    needsReduction: maxRate > 0 && maxRate < cfg.pourRate_mph,
    hasHeadroom: maxRate > cfg.pourRate_mph,
    atLimit: maxRate >= 4.5,
    flatRate_mph: flatRate,
    governingAtLimit: rateGovLabel,
    note:
      maxRate <= 0
        ? '측압에는 하한 30·Cw 가 있어 타설속도를 낮춰도 현재 배치를 만족시킬 수 없습니다. 부재 배치나 규격을 바꾸어야 합니다.'
        : maxRate >= 4.5
          ? `현재 배치는 KDS 상세식 적용상한 4.5 m/hr 까지 만족합니다.${flatNote}`
          : maxRate >= cfg.pourRate_mph
            ? `현재 배치가 허용하는 최대 타설속도는 ${maxRate.toFixed(2)} m/hr 입니다` +
              (rateGovLabel ? ` (이 속도에서 ${rateGovLabel} 응력비가 100%에 도달합니다)` : '') +
              `. 타설속도를 올릴수록 측압이 커져 응력비가 함께 상승하므로, 이 값을 넘기지 마십시오.${flatNote}`
            : `현재 타설속도 ${cfg.pourRate_mph.toFixed(2)} m/hr 는 허용 최대 ${maxRate.toFixed(2)} m/hr 를 초과합니다. 타설속도를 낮추면 측압이 줄어 전 부재의 응력비가 함께 감소합니다.${flatNote}`,
  });

  return {
    applicable: true,
    items,
    pendingMembers: result.strength.pendingMembers.map((m) => ({
      member: m.member,
      label: m.label,
      pending: m.pending,
    })),
    note: '위 값은 별도 역산식이 아니라 본 보고서의 검토식을 그대로 반복 호출하여 구한 값입니다.',
  };
}

/**
 * 간격 개선안 1건 생성.
 *
 * ⚠ 2026-08 감사: 종전에는 "…이 함께 감소합니다" 같은 **감소 방향 문장을 상수로**
 *   넣어 두어, 허용값이 현재값보다 커서 간격을 **넓힐 수 있는** 경우에도
 *   "줄어든다"고 잘못 서술했다. (600 → 1,031mm 인데 "부담폭이 줄어든다")
 *   이제 현재값과 허용값의 대소를 보고 **방향을 계산해서** 문장을 만든다.
 *
 * @param {string} affects 이 간격이 좌우하는 항목들 (명사구). 방향어를 포함하지 않는다.
 */
function buildSpacingItem(key, label, current_mm, allowable_mm, scanLimit_mm, affects, governingMember) {
  const solvable = Number.isFinite(allowable_mm) && allowable_mm > 0;
  const atLimit = solvable && allowable_mm >= scanLimit_mm;
  const govNote = governingMember ? `지배: ${governingMember.label} ${WALL_GOVERNING_LABELS[governingMember.governingCheck] || ''}` : '';
  const needsReduction = solvable && allowable_mm < current_mm;
  const fmt = (v) => `${Math.round(v).toLocaleString('ko-KR')}mm`;

  /** 간격과 부담량은 같은 방향으로 움직인다 — 그 사실을 방향에 맞게 서술한다 */
  let directionNote;
  if (!solvable) {
    directionNote = `${label} 조정만으로는 해결되지 않습니다. 부재 규격 상향 또는 전문 구조검토가 필요합니다.`;
  } else if (needsReduction) {
    directionNote =
      `${label}을 줄이면 ${affects}이 함께 줄어 응력비가 감소합니다. ` +
      `현재 ${fmt(current_mm)} 는 허용 최대 ${fmt(allowable_mm)} 를 초과하므로 줄여야 합니다.`;
  } else if (atLimit) {
    directionNote =
      `현재 ${fmt(current_mm)} 는 여유가 있습니다. 검토 범위 상한 ${scanLimit_mm.toLocaleString('ko-KR')}mm 까지 만족합니다. ` +
      `${label}을 넓히면 ${affects}이 함께 커져 응력비가 증가합니다.`;
  } else {
    directionNote =
      `현재 ${fmt(current_mm)} 는 허용 최대 ${fmt(allowable_mm)} 이내이므로 여유가 있습니다. ` +
      `${label}을 넓히면 ${affects}이 함께 커져 응력비가 증가하므로, ${fmt(allowable_mm)} 를 넘기지 마십시오.`;
  }

  return {
    key,
    label,
    unit: 'mm',
    current: current_mm,
    allowable: solvable ? allowable_mm : null,
    recommended: solvable ? recommendSpacing(allowable_mm) : null,
    solvable,
    /** 현재 배치가 허용값을 넘어 **줄여야** 하는 항목인지 (여유 있는 항목과 구분) */
    needsReduction,
    /** 간격을 넓힐 여지가 있는지 — 문구 방향 검증용 */
    hasHeadroom: solvable && allowable_mm > current_mm,
    atLimit,
    adjustable: true,
    affects,
    govNote,
    note: directionNote,
  };
}
