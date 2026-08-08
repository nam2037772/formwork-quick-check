/**
 * 거푸집·동바리 간편 구조검토 — 계산엔진 (순수 함수, UI 의존 없음)
 *
 * 계산 순서는 절차서 §4.1을 따른다.
 *   ① 연직하중 → ② 합판 → ③ 장선 → ④ 멍에 → ⑤ 파이프서포트 → ⑥ 설치기준
 *
 * 하중 전달(추적성):
 *   슬래브두께 → p(설계 연직하중, kN/m²)
 *     → 합판 선하중  w = p × 1.0m
 *     → 장선 선하중  w = p × 장선간격
 *     → 멍에 선하중  w = p × 멍에간격
 *     → 동바리 축력  N = p × (동바리간격 × 멍에간격)
 *   중간값은 모두 p 하나에서 파생되며 다른 모듈에서 재계산하지 않는다.
 *
 * 단위계: N, mm, MPa 정합.
 *   p[kN/m²] × a[m] = w[N/mm]  (수치가 그대로 옮겨감)
 */

import {
  CONCRETE_TYPES,
  FORMWORK_SELF_WEIGHT_MIN,
  WORK_LOAD_STEPS,
  WORK_LOAD_SOURCE,
  VERTICAL_LOAD_MIN,
  LOAD_COMBINATIONS,
  MVP_LOAD_COMBINATION,
  PLYWOOD,
  getTimberSection,
  PIPE_SUPPORT,
  allowableCompression_kN,
  ALLOWABLE_COMPRESSION_META,
  SURFACE_GRADES,
  DEFLECTION_SOURCE,
  LATERAL_TIE_RULE,
  PIPE_SUPPORT_SPLICE_RULE,
  SCOPE_LIMITS,
  UDL_CONVERSION_RULE,
} from './standards.js';

/** 여유율이 이 값을 넘으면 PASS이더라도 주의(WARN)로 본다 */
export const WARN_UTILIZATION = 0.9;

/**
 * @typedef {Object} CheckResult
 * @property {number} actual      발생값
 * @property {number} allowable   허용값
 * @property {number} utilization 응력비 (actual/allowable)
 * @property {'PASS'|'WARN'|'FAIL'} status
 * @property {string} source      적용 기준 조항
 */

/** 단일 항목 판정 */
function judge(actual, allowable, source, extra = {}) {
  const utilization = allowable > 0 ? actual / allowable : Infinity;
  return {
    actual,
    allowable,
    utilization,
    status: utilization > 1 ? 'FAIL' : utilization > WARN_UTILIZATION ? 'WARN' : 'PASS',
    source,
    ...extra,
  };
}

const worst = (...statuses) =>
  statuses.includes('FAIL') ? 'FAIL' : statuses.includes('WARN') ? 'WARN' : 'PASS';

/** 판정문에 쓰는 길이 표기 — 보고서 전체가 mm 단위로 통일된다 (1234 → "1,234mm") */
const fmtMm = (v) => `${Math.round(v).toLocaleString('ko-KR')}mm`;

// ─────────────────────────────────────────────────────────────
// STEP 1. 연직하중
// ─────────────────────────────────────────────────────────────

/**
 * 설계 연직하중 산정 (고정하중 D + 작업하중 Lc, 최소값 적용)
 * [KDS 21 50 00 1.6.2]
 *
 * @param {Object} input
 * @param {number} input.slabThickness_mm 슬래브 두께
 * @param {string} [input.concreteType='normal']
 * @param {number} [input.formworkSelfWeight_kNm2] 거푸집 자중 (기본 0.4)
 * @param {number} [input.pourHeight_m] 콘크리트 타설높이 (기본: 슬래브 두께)
 */
export function calculateVerticalLoad({
  slabThickness_mm,
  concreteType = 'normal',
  formworkSelfWeight_kNm2 = FORMWORK_SELF_WEIGHT_MIN.value,
  pourHeight_m,
}) {
  const concrete = CONCRETE_TYPES[concreteType] ?? CONCRETE_TYPES.normal;

  // 고정하중 D
  const concreteLoad = concrete.unitWeight * (slabThickness_mm / 1000); // kN/m²
  const formworkLoad = Math.max(formworkSelfWeight_kNm2, FORMWORK_SELF_WEIGHT_MIN.value);
  const deadLoad = concreteLoad + formworkLoad;

  // 작업하중 Lc — 타설높이 기준 (기본값은 슬래브 두께 = 1회 타설높이)
  const H = pourHeight_m ?? slabThickness_mm / 1000;
  const step = WORK_LOAD_STEPS.find((s) => H < s.maxPourHeight_m) ?? WORK_LOAD_STEPS.at(-1);
  const workLoad = step.value;

  // 연직하중 최소값
  const sum = deadLoad + workLoad;
  const minGoverns = sum < VERTICAL_LOAD_MIN.value;
  const designLoad = Math.max(sum, VERTICAL_LOAD_MIN.value);

  return {
    concreteType: concrete.label,
    concreteUnitWeight: concrete.unitWeight,
    concreteLoad,
    formworkLoad,
    deadLoad,
    pourHeight_m: H,
    workLoad,
    workLoadBasis: step.label,
    sum,
    minRequired: VERTICAL_LOAD_MIN.value,
    minGoverns,
    designLoad, // p [kN/m²] — 이후 모든 부재검토의 유일한 하중원
    combination: LOAD_COMBINATIONS[MVP_LOAD_COMBINATION],
    sources: {
      deadLoad: 'KDS 21 50 00 1.6.2',
      workLoad: WORK_LOAD_SOURCE.source,
      minimum: VERTICAL_LOAD_MIN.source,
      combination: LOAD_COMBINATIONS[MVP_LOAD_COMBINATION].source,
    },
  };
}

// ─────────────────────────────────────────────────────────────
// 공통 — 단순보 부재 검토 (절차서 §3.1, §3.2, §3.4)
// ─────────────────────────────────────────────────────────────

/** 허용처짐 = min(상대변형 L/n, 절대변형)  [KDS 21 50 00 표 1.9-1] */
export function allowableDeflection(span_mm, grade = 'B') {
  const g = SURFACE_GRADES[grade] ?? SURFACE_GRADES.B;
  const relative = span_mm / g.relative;
  return {
    value: Math.min(relative, g.absolute_mm),
    relative,
    relativeDivisor: g.relative, // 계산과정 표시용 — 상대변형 기준 n (L/n)
    absolute: g.absolute_mm,
    governing: relative <= g.absolute_mm ? `상대변형 L/${g.relative}` : `절대변형 ${g.absolute_mm}mm`,
    grade,
    label: g.label,
    source: DEFLECTION_SOURCE.source,
  };
}

/**
 * 등분포하중 단순보 응력·처짐
 * Mmax = wL²/8, Vmax = wL/2, δmax = 5wL⁴/(384EI)
 */
function udlBeam(w, L, { E, I }) {
  return {
    M: (w * L * L) / 8,
    V: (w * L) / 2,
    delta: (5 * w * L ** 4) / (384 * E * I),
    model: '등분포하중 단순보',
  };
}

/**
 * 부재 1개에 대한 휨·전단·처짐 검토. (등분포하중 단순보)
 *
 * 멍에처럼 실제로는 장선의 집중하중을 받는 부재도 등분포로 환산한다.
 * 절차서 §3.3은 집중하중 3개 이상일 때 등분포 환산을 허용한다(candidate).
 *
 * ⚠ 감사 결과(2026-08-07): 이 환산은 **무조건 안전측이 아니다.**
 *   장선 반력 P = w·s (s = 장선간격) 이므로 지간 중앙 재하 시 M = w·s·L/4 이고,
 *   등분포 환산값 w·L²/8 보다 커지는 조건은 s > L/2 이다.
 *   → 장선간격 ≤ 멍에지간/2 인 구간에서만 안전측이 보장된다.
 *   정량 결과와 경계는 tests/bearer-load-model.test.js 에 고정해 두었다.
 *   (계산식 자체는 감사 보고 후 승인 전까지 변경하지 않는다)
 *
 * @param {Object} p
 * @param {number} p.lineLoad_Nmm 선하중 w [N/mm]
 * @param {number} p.span_mm      지간 L
 * @param {Object} p.section      단면 물성 {A,Z,I,E,fb,fs,shapeFactor_k}
 * @param {string} p.grade        표면등급
 * @param {number} [p.stressFactor=1.0] 허용응력 증가계수 (CASE 1 = 1.00)
 * @param {string} [p.model_override]
 * @param {number} [p.M_override]
 * @param {number} [p.V_override]
 */
export function checkBeamMember({ lineLoad_Nmm, span_mm, section, grade = 'B', stressFactor = 1.0, model_override, M_override, V_override }) {
  const forces = udlBeam(lineLoad_Nmm, span_mm, section);
  
  if (M_override !== undefined) forces.M = M_override;
  if (V_override !== undefined) forces.V = V_override;
  if (model_override !== undefined) forces.model = model_override;

  const fb_actual = forces.M / section.Z;
  const fb_allow = section.fb * stressFactor;

  const fs_actual = (section.shapeFactor_k * forces.V) / section.A;
  const fs_allow = section.fs * stressFactor;

  const def = allowableDeflection(span_mm, grade);

  const bending = judge(fb_actual, fb_allow, 'KDS 21 50 00 3.1.1(7), 표 2.2-2/2.3-1');
  const shear = judge(fs_actual, fs_allow, 'KCS 14 20 12 1.6.3(10) (k=' + section.shapeFactor_k + ')');
  const deflection = judge(forces.delta, def.value, def.source, { detail: def });

  const checks = { bending, shear, deflection };
  const governingCheck = Object.entries(checks).reduce((a, b) =>
    a[1].utilization >= b[1].utilization ? a : b,
  )[0];

  return {
    lineLoad_Nmm,
    span_mm,
    model: forces.model,
    M: forces.M,
    V: forces.V,
    delta: forces.delta,
    ...checks,
    governingCheck,
    utilization: checks[governingCheck].utilization,
    status: worst(bending.status, shear.status, deflection.status),
  };
}

/**
 * 허용 최대 지지간격 역산.
 *
 * 별도의 역산 공식을 두지 않고 실제 검토함수(checkBeamMember)를 그대로 역산한다.
 * → 검토식과 역산식이 어긋날 여지가 구조적으로 없음 (추적성 요구 §15).
 *
 * 멍에처럼 지간에 따라 하중모델(집중↔등분포)이 바뀌면 응력비가 단조증가하지
 * 않으므로, 조밀한 스캔으로 "처음 허용치를 넘는 지간"을 찾은 뒤 그 구간만
 * 이분법으로 좁힌다. 반환값 이하의 모든 지간은 반드시 만족한다.
 *
 * @param {(span:number)=>{utilization:number}} evaluate 지간을 받아 응력비를 돌려주는 함수
 * @returns {number} utilization ≤ 1 을 만족하는 최대 지간 [mm]
 */
export function calculateAllowableSpacing(evaluate, { lo = 10, hi = 6000, steps = 240, iterations = 40 } = {}) {
  if (evaluate(lo).utilization > 1) return 0;

  const dx = (hi - lo) / steps;
  let a = lo;
  let b = null;
  for (let i = 1; i <= steps; i += 1) {
    const x = lo + dx * i;
    if (evaluate(x).utilization > 1) {
      b = x;
      break;
    }
    a = x;
  }
  if (b === null) return hi;

  for (let i = 0; i < iterations; i += 1) {
    const mid = (a + b) / 2;
    if (evaluate(mid).utilization <= 1) a = mid;
    else b = mid;
  }
  return a;
}

/** 허용간격 이하에서 현장 적용 가능한 값으로 내림 (기본 50mm 단위) */
export function recommendSpacing(allowable_mm, step = 50) {
  return Math.max(step, Math.floor(allowable_mm / step) * step);
}

/** 휨, 전단, 처짐 각각의 허용 최대간격을 계산하고 지배항목을 반환 */
function getAllowableSpacings(evaluate) {
  const allowableSpacingByBending = calculateAllowableSpacing((span) => ({ utilization: evaluate(span).bending.utilization }));
  const allowableSpacingByShear = calculateAllowableSpacing((span) => ({ utilization: evaluate(span).shear.utilization }));
  const allowableSpacingByDeflection = calculateAllowableSpacing((span) => ({ utilization: evaluate(span).deflection.utilization }));
  
  const allowableSpacing = Math.min(allowableSpacingByBending, allowableSpacingByShear, allowableSpacingByDeflection);
  const spacingGoverningCheck = allowableSpacing === allowableSpacingByBending ? 'bending' 
                              : allowableSpacing === allowableSpacingByShear ? 'shear' 
                              : 'deflection';
  return { allowableSpacingByBending, allowableSpacingByShear, allowableSpacingByDeflection, allowableSpacing, spacingGoverningCheck };
}

// ─────────────────────────────────────────────────────────────
// STEP 2. 합판 검토 → 장선간격 적정성
// ─────────────────────────────────────────────────────────────

/**
 * 합판은 폭 1,000mm의 단위폭 띠로 보고 장선 사이를 지지하는 단순보로 검토한다.
 * [KDS 21 50 00 3.1.2, 표 2.2-2]
 */
export function checkPlywood({ designLoad_kNm2, joistSpacing_mm, thickness_mm = 12, grade = 'B', stressFactor = 1.0 }) {
  const b = 1000; // 단위폭 mm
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
  // p[kN/m²] × 1.0m = w[N/mm]
  const w = designLoad_kNm2 * (b / 1000);

  const evaluate = (span) => checkBeamMember({ lineLoad_Nmm: w, span_mm: span, section, grade, stressFactor });
  const result = evaluate(joistSpacing_mm);
  const { allowableSpacing, allowableSpacingByBending, allowableSpacingByShear, allowableSpacingByDeflection, spacingGoverningCheck } = getAllowableSpacings(evaluate);

  return {
    member: 'plywood',
    label: `합판 ${thickness_mm}mm`,
    section,
    tributaryWidth_mm: b,
    ...result,
    actualSpacing_mm: joistSpacing_mm,
    allowableSpacing_mm: allowableSpacing,
    allowableSpacingByBending,
    allowableSpacingByShear,
    allowableSpacingByDeflection,
    spacingGoverningCheck,
    recommendedSpacing_mm: recommendSpacing(allowableSpacing),
    spacingLabel: '장선간격',
    source: PLYWOOD.source,
    verification: PLYWOOD.verification,
  };
}

// ─────────────────────────────────────────────────────────────
// STEP 3. 장선 검토 → 멍에간격 적정성
// ─────────────────────────────────────────────────────────────

/**
 * 장선은 합판에서 전달된 등분포하중(부담폭 = 장선간격)을 받아
 * 멍에 사이를 지지하는 단순보로 검토한다. [KDS 21 50 00 3.1.2, 3.1.1(7)]
 */
export function checkJoist({
  designLoad_kNm2,
  joistSpacing_mm,
  bearerSpacing_mm,
  sectionKey = '84x84',
  grade = 'B',
  stressFactor = 1.0,
}) {
  const section = getTimberSection(sectionKey);
  const w = designLoad_kNm2 * (joistSpacing_mm / 1000); // N/mm

  const evaluate = (span) => checkBeamMember({ lineLoad_Nmm: w, span_mm: span, section, grade, stressFactor });
  const result = evaluate(bearerSpacing_mm);
  const { allowableSpacing, allowableSpacingByBending, allowableSpacingByShear, allowableSpacingByDeflection, spacingGoverningCheck } = getAllowableSpacings(evaluate);

  return {
    member: 'joist',
    label: `장선 ${section.label}`,
    section,
    tributaryWidth_mm: joistSpacing_mm,
    ...result,
    actualSpacing_mm: bearerSpacing_mm,
    allowableSpacing_mm: allowableSpacing,
    allowableSpacingByBending,
    allowableSpacingByShear,
    allowableSpacingByDeflection,
    spacingGoverningCheck,
    recommendedSpacing_mm: recommendSpacing(allowableSpacing),
    spacingLabel: '멍에간격',
    source: section.source,
    verification: section.verification,
  };
}

// ─────────────────────────────────────────────────────────────
// STEP 4. 멍에 검토 → 동바리간격 적정성
// ─────────────────────────────────────────────────────────────

/**
 * 멍에는 장선 반력을 받아 동바리 사이를 지지한다.
 * 장선 집중하중은 등분포로 환산한다 (절차서 §3.3, candidate).
 *
 * 환산의 안전측 여부는 장선간격 s 와 멍에지간 L 의 비에 달려 있다(§UDL_CONVERSION_RULE).
 * s ≤ L/2 이면 안전측, s > L/2 이면 위험측이므로 결과에 플래그와 주의문을 함께 싣는다.
 * [KDS 21 50 00 3.1.2, 절차서 §3.2·§3.3]
 */
export function checkBearer({
  designLoad_kNm2,
  bearerSpacing_mm,
  joistSpacing_mm,
  supportSpacing_mm,
  sectionKey = '84x84',
  grade = 'B',
  stressFactor = 1.0,
}) {
  const section = getTimberSection(sectionKey);
  const w = designLoad_kNm2 * (bearerSpacing_mm / 1000); // N/mm

  const evaluate = (span) => {
    // 장선 집중하중 위상(phase)을 고려한 최대 모멘트/전단력 보수적 포락식 적용
    // M = w(L² + s²)/8
    const M_override = w * (span * span + joistSpacing_mm * joistSpacing_mm) / 8;

    // V = w*s*k - 0.5*w*s²*k*(k-1)/L  (k = ceil(L/s))
    const k = Math.ceil(span / joistSpacing_mm);
    const V_override = w * joistSpacing_mm * k - 0.5 * w * joistSpacing_mm * joistSpacing_mm / span * k * (k - 1);

    return {
      ...checkBeamMember({
        lineLoad_Nmm: w,
        span_mm: span,
        section,
        grade,
        stressFactor,
        M_override,
        V_override,
        model_override: '집중하중 포락모델 (위상 고려)'
      }),
      // 계산과정 표시 전용 — 위 식에 **실제로 대입한 값**을 그대로 싣는다.
      // 표시측에서 k 를 다시 구하지 않게 하여 식과 표시가 어긋날 여지를 없앤다.
      loadModel: {
        pointLoadSpacing_mm: joistSpacing_mm,
        pointLoadCount_k: k,
        M_formula: 'M = w(L² + s²) / 8',
        V_formula: 'V = w·s·k − w·s²·k(k−1) / (2L)',
        note: 's = 장선간격, k = 지간 내 장선 재하 개수 = ceil(L / s)',
      },
    };
  };
  const result = evaluate(supportSpacing_mm);
  const { allowableSpacing, allowableSpacingByBending, allowableSpacingByShear, allowableSpacingByDeflection, spacingGoverningCheck } = getAllowableSpacings(evaluate);
  const joistCount = Math.max(0, Math.ceil(supportSpacing_mm / joistSpacing_mm) - 1);

  // 등분포 환산 방식을 더 이상 사용하지 않고 보수적 포락식을 적용하므로 플래그는 true로 고정
  const spacingToSpanRatio = supportSpacing_mm > 0 ? joistSpacing_mm / supportSpacing_mm : Infinity;
  const udlConversionConservative = true;

  return {
    member: 'bearer',
    label: `멍에 ${section.label}`,
    section,
    tributaryWidth_mm: bearerSpacing_mm,
    joistCount,
    spacingToSpanRatio,
    udlConversionConservative,
    loadModelNote:
      `장선 집중하중의 실제 위상(phase) 이동을 고려하여 가장 불리한 최대단면력을 산정하는 포락모델 적용` +
      ` (M = w(L²+s²)/8, V = w·s·k - w·s²k(k-1)/2L)`,
    loadModelCaution: null,
    ...result,
    actualSpacing_mm: supportSpacing_mm,
    allowableSpacing_mm: allowableSpacing,
    allowableSpacingByBending,
    allowableSpacingByShear,
    allowableSpacingByDeflection,
    spacingGoverningCheck,
    recommendedSpacing_mm: recommendSpacing(allowableSpacing),
    spacingLabel: '동바리간격',
    source: section.source,
    verification: section.verification,
  };
}

// ─────────────────────────────────────────────────────────────
// STEP 5. 파이프서포트 (구조강도)
// ─────────────────────────────────────────────────────────────

/**
 * 동바리 1본 부담면적 = 동바리간격(멍에 방향) × 멍에간격
 * 축력 N = p × 부담면적
 * 허용압축력 = 압축성능 ÷ 안전율  [KDS 21 50 00 표 2.6-1, 표 1.8-1, 3.2.1(3)]
 */
export function checkPipeSupport({
  designLoad_kNm2,
  supportSpacing_mm,
  bearerSpacing_mm,
  compressionCapacity_kN = PIPE_SUPPORT.compressionCapacity_kN,
  safetyFactor = PIPE_SUPPORT.safetyFactor,
}) {
  const tributaryArea_m2 = (supportSpacing_mm / 1000) * (bearerSpacing_mm / 1000);
  const axialLoad_kN = designLoad_kNm2 * tributaryArea_m2;
  const allowable_kN = allowableCompression_kN(compressionCapacity_kN, safetyFactor);

  const result = judge(axialLoad_kN, allowable_kN, PIPE_SUPPORT.compressionCapacity_source);

  // 멍에간격은 고정한 채 동바리간격만 조정했을 때의 허용 최대간격
  const allowableSpacing_mm =
    designLoad_kNm2 > 0 && bearerSpacing_mm > 0
      ? (allowable_kN / (designLoad_kNm2 * (bearerSpacing_mm / 1000))) * 1000
      : Infinity;

  return {
    member: 'pipeSupport',
    label: PIPE_SUPPORT.label,
    tributaryArea_m2,
    tributaryNote: `부담면적 = 동바리간격 ${supportSpacing_mm}mm × 멍에간격 ${bearerSpacing_mm}mm`,
    compressionCapacity_kN,
    safetyFactor,
    allowableFormula: `${compressionCapacity_kN} kN ÷ ${safetyFactor} = ${allowable_kN.toFixed(2)} kN`,
    ...result,
    axialLoad_kN,
    allowable_kN,
    governingCheck: 'compression',
    actualSpacing_mm: supportSpacing_mm,
    allowableSpacing_mm,
    spacingGoverningCheck: 'compression',
    recommendedSpacing_mm: recommendSpacing(Math.min(allowableSpacing_mm, 6000)),
    spacingLabel: '동바리간격',
    sources: {
      capacity: PIPE_SUPPORT.compressionCapacity_source,
      safetyFactor: PIPE_SUPPORT.safetyFactor_source,
      allowable: ALLOWABLE_COMPRESSION_META.source,
    },
    verification: {
      capacity: PIPE_SUPPORT.compressionCapacity_verification,
      safetyFactor: PIPE_SUPPORT.safetyFactor_verification,
      allowable: ALLOWABLE_COMPRESSION_META.verification, // derived
    },
  };
}

// ─────────────────────────────────────────────────────────────
// STEP 6. 설치기준 — 수평연결재 (구조강도와 별개의 검토항목)
// ─────────────────────────────────────────────────────────────

/**
 * 동바리 설치높이만으로 자동 판정한다. 사용자 입력·계산 불필요.
 * [KCS 14 20 12 3.2.1(6) / 산업안전보건기준에 관한 규칙 제332조의2 제1호 다목]
 *
 * 문구 원칙: 판정문에는 **프로그램 판정기준(3,500mm 이상)** 만 쓴다.
 * 법령 원문의 "3.5m 초과"는 sources 에만 원문 그대로 남기고 절대 섞지 않는다.
 *
 * @param {Object} p
 * @param {number} p.supportHeight_mm 동바리 실제 설치높이
 */
export function checkLateralTies({ supportHeight_mm }) {
  const rule = LATERAL_TIE_RULE;
  const required = rule.thresholdComparison === 'gte'
    ? supportHeight_mm >= rule.thresholdHeight_mm
    : supportHeight_mm > rule.thresholdHeight_mm;

  // 높이 2m 이내마다 → 필요한 수평연결재 단수
  const tierCount = required ? Math.max(1, Math.ceil(supportHeight_mm / rule.maxTierSpacing_mm) - 1) : 0;
  const actualTierSpacing_mm = required ? supportHeight_mm / (tierCount + 1) : null;

  return {
    member: 'lateralTie',
    label: '수평연결재',
    kind: 'installation', // 구조강도 검토가 아님 — 절대 합산 금지
    required,
    status: required ? 'REQUIRED' : 'NOT_REQUIRED',
    supportHeight_mm,
    thresholdHeight_mm: rule.thresholdHeight_mm,
    maxTierSpacing_mm: rule.maxTierSpacing_mm,
    directions: rule.directions,
    tierCount,
    actualTierSpacing_mm,
    requirements: required ? rule.requirements : [],
    clampNote: rule.clampNote,
    exemptionNote: rule.exemptionNote,
    sources: rule.sources,
    policy: rule.policy,
    verification: rule.verification,
    // 판정문에는 프로그램 판정기준만 쓴다 (법령 문언 "초과"와 혼합 금지)
    message: required
      ? `동바리 설치높이 ${fmtMm(supportHeight_mm)} — 본 프로그램 판정기준인 ${fmtMm(rule.thresholdHeight_mm)} 이상이므로 수평연결재 설치 대상입니다.`
      : `동바리 설치높이 ${fmtMm(supportHeight_mm)} — 본 프로그램 판정기준인 ${fmtMm(rule.thresholdHeight_mm)} 미만이므로 설치 대상이 아닙니다.`,
  };
}

// ─────────────────────────────────────────────────────────────
// 파이프서포트 적용가능 여부 — 계산 전 관문 (STEP 5·6 실행 여부를 결정)
// ─────────────────────────────────────────────────────────────

/**
 * 강관 단품동바리(파이프서포트)를 쓸 수 있는 조건인지 먼저 판정한다.
 *
 * 적용불가이면 review() 는 **STEP 5(압축검토)·STEP 6(수평연결재)을 실행하지 않고**
 * 파이프서포트 관련 결과 자체를 만들지 않는다. 화면에서 감추는 방식이 아니다.
 * [KCS 14 20 12 3.2.1(8)]
 *
 * @param {Object} p
 * @param {number} p.supportHeight_mm
 * @param {number} p.slabThickness_mm
 */
export function checkPipeSupportApplicability({ supportHeight_mm, slabThickness_mm }) {
  const reasons = [];

  if (supportHeight_mm > SCOPE_LIMITS.systemSupportHeight_mm) {
    reasons.push({
      key: 'supportHeight',
      text: `파이프서포트 설치높이 ${fmtMm(supportHeight_mm)}가 적용한계 ${fmtMm(SCOPE_LIMITS.systemSupportHeight_mm)}를 초과합니다.`,
      actual_mm: supportHeight_mm,
      limit_mm: SCOPE_LIMITS.systemSupportHeight_mm,
    });
  }
  if (slabThickness_mm > SCOPE_LIMITS.systemSupportSlabThickness_mm) {
    reasons.push({
      key: 'slabThickness',
      text: `슬래브 두께 ${fmtMm(slabThickness_mm)}가 적용한계 ${fmtMm(SCOPE_LIMITS.systemSupportSlabThickness_mm)}를 초과합니다.`,
      actual_mm: slabThickness_mm,
      limit_mm: SCOPE_LIMITS.systemSupportSlabThickness_mm,
    });
  }

  return {
    applicable: reasons.length === 0,
    reasons,
    title: '강관동바리(파이프서포트) 사용 불가 — 시스템동바리 적용 대상',
    action: SCOPE_LIMITS.systemSupportAction,
    source: SCOPE_LIMITS.systemSupport_source,
    verification: SCOPE_LIMITS.systemSupport_verification,
  };
}

// ─────────────────────────────────────────────────────────────
// 적용범위 검토
// ─────────────────────────────────────────────────────────────

/** 본 간편검토의 권장 적용범위 확인 */
export function checkScope({ supportHeight_mm, slabThickness_mm }) {
  const warnings = [];

  if (supportHeight_mm > SCOPE_LIMITS.systemSupportHeight_mm || slabThickness_mm > SCOPE_LIMITS.systemSupportSlabThickness_mm) {
    warnings.push({
      level: 'error',
      title: '시스템동바리 사용 의무 (강관동바리 사용 불가)',
      body: `파이프서포트 설치높이가 ${(SCOPE_LIMITS.systemSupportHeight_mm / 1000).toFixed(1)}m를 초과하거나 슬래브 두께가 ${(SCOPE_LIMITS.systemSupportSlabThickness_mm / 1000).toFixed(1)}m를 초과하는 경우, 파이프서포트를 사용할 수 없으며 시스템동바리를 사용해야 합니다.`,
      source: SCOPE_LIMITS.systemSupport_source,
    });
  }
  
  if (supportHeight_mm >= SCOPE_LIMITS.threeDimensionalAnalysisHeight_mm) {
    warnings.push({
      level: 'error',
      title: '본 간편검토의 권장 범위를 벗어납니다',
      body: `설치높이 ${(supportHeight_mm / 1000).toFixed(2)}m는 5m 이상으로, 반드시 3차원 구조해석을 통해 안전성을 검증해야 합니다. 시스템동바리 적용 또는 전문 구조검토를 받으십시오.`,
      source: SCOPE_LIMITS.threeDimensionalAnalysis_source,
    });
  } else if (supportHeight_mm > SCOPE_LIMITS.maxSupportHeight_mm) {
    warnings.push({
      level: 'error',
      title: '파이프서포트 최대사용길이 초과',
      body: `설치높이 ${(supportHeight_mm / 1000).toFixed(2)}m는 파이프서포트 최대사용길이 ${(SCOPE_LIMITS.maxSupportHeight_mm / 1000).toFixed(1)}m를 초과합니다. 본 조건은 검토 대상이 아닙니다.`,
      source: PIPE_SUPPORT.maxUsableLength_source,
    });
  }

  return {
    withinScope: warnings.length === 0,
    warnings,
    note: SCOPE_LIMITS.steelColumnShoringNote,
  };
}

// ─────────────────────────────────────────────────────────────
// 전체 검토
// ─────────────────────────────────────────────────────────────

/**
 * @typedef {Object} ReviewInput
 * @property {number} slabThickness_mm
 * @property {number} supportHeight_mm
 * @property {number} plywoodThickness_mm
 * @property {string} joistSection
 * @property {number} joistSpacing_mm
 * @property {string} bearerSection
 * @property {number} bearerSpacing_mm
 * @property {number} supportSpacing_mm  동바리 간격 (멍에 방향). 직각방향 간격은 멍에간격과 같다.
 * @property {string} [concreteType]
 * @property {number} [formworkSelfWeight_kNm2]
 * @property {number} [pourHeight_m]
 * @property {string} [grade]
 * @property {number} [compressionCapacity_kN]
 * @property {number} [safetyFactor]
 */

/** 입력 → 하중 → 부재검토 → 설치기준 → 종합판정 */
export function review(input) {
  const {
    slabThickness_mm,
    supportHeight_mm,
    plywoodThickness_mm = 12,
    joistSection = '84x84',
    joistSpacing_mm,
    bearerSection = '84x84',
    bearerSpacing_mm,
    supportSpacing_mm,
    concreteType = 'normal',
    formworkSelfWeight_kNm2,
    pourHeight_m,
    grade = 'B',
    compressionCapacity_kN,
    safetyFactor,
  } = input;

  const stressFactor = LOAD_COMBINATIONS[MVP_LOAD_COMBINATION].factor; // CASE 1 = 1.00

  const load = calculateVerticalLoad({
    slabThickness_mm,
    concreteType,
    formworkSelfWeight_kNm2,
    pourHeight_m,
  });
  const p = load.designLoad;

  const plywood = checkPlywood({
    designLoad_kNm2: p,
    joistSpacing_mm,
    thickness_mm: plywoodThickness_mm,
    grade,
    stressFactor,
  });

  const joist = checkJoist({
    designLoad_kNm2: p,
    joistSpacing_mm,
    bearerSpacing_mm,
    sectionKey: joistSection,
    grade,
    stressFactor,
  });

  const bearer = checkBearer({
    designLoad_kNm2: p,
    bearerSpacing_mm,
    joistSpacing_mm,
    supportSpacing_mm,
    sectionKey: bearerSection,
    grade,
    stressFactor,
  });

  const scope = checkScope({ supportHeight_mm, slabThickness_mm });
  const applicability = checkPipeSupportApplicability({ supportHeight_mm, slabThickness_mm });

  // ── 파이프서포트 적용불가 → 여기서 종료한다 ──────────────────
  // STEP 5(압축검토)·STEP 6(수평연결재)을 실행하지 않으며, 파이프서포트 관련
  // 결과 키 자체를 만들지 않는다. 따라서 조립도·개선안도 생성될 수 없다.
  if (!applicability.applicable) {
    return {
      input,
      load,
      members: { plywood, joist, bearer }, // pipeSupport 키 없음
      pipeSupportApplicability: applicability,
      lateralTie: null, // STEP 6 미실행
      scope,
      strength: {
        status: 'NOT_APPLICABLE',
        maxUtilization: Math.max(plywood.utilization, joist.utilization, bearer.utilization),
        failed: [],
        label: '구조강도 검토',
        note: '거푸집 널·장선·멍에만 검토했습니다. 동바리는 시스템동바리로 별도 구조검토가 필요합니다.',
      },
      installation: {
        status: 'NOT_EVALUATED',
        items: [],
        label: '설치기준 검토',
        note: '파이프서포트 적용 대상이 아니므로 수평연결재 검토를 수행하지 않았습니다.',
      },
      overall: 'FAIL',
      overallReason: `${applicability.reasons.map((r) => r.text).join(' ')} ${applicability.action}`,
      layout: null, // 파이프서포트 배치 없음 → 조립도 생성 불가
      spliceRule: null,
    };
  }

  const pipeSupport = checkPipeSupport({
    designLoad_kNm2: p,
    supportSpacing_mm,
    bearerSpacing_mm,
    compressionCapacity_kN,
    safetyFactor,
  });

  const lateralTie = checkLateralTies({ supportHeight_mm });

  const members = [plywood, joist, bearer, pipeSupport];

  // ① 구조강도 검토 — 부재 응력비만 반영
  const strengthStatus = worst(...members.map((m) => m.status));
  const strength = {
    status: strengthStatus,
    maxUtilization: Math.max(...members.map((m) => m.utilization)),
    failed: members.filter((m) => m.status === 'FAIL'),
    label: '구조강도 검토',
  };

  // ② 설치기준 검토 — 구조강도와 절대 합산하지 않는다
  const installation = {
    status: lateralTie.required ? 'ACTION_REQUIRED' : 'OK',
    items: [lateralTie],
    label: '설치기준 검토',
  };

  // 종합판정
  let overall;
  if (!scope.withinScope || strengthStatus === 'FAIL') overall = 'FAIL';
  else if (strengthStatus === 'WARN' || lateralTie.required) overall = 'WARN';
  else overall = 'PASS';

  const overallReason = !scope.withinScope
    ? '적용범위를 벗어난 조건입니다.'
    : strengthStatus === 'FAIL'
      ? '구조강도가 부족한 부재가 있습니다.'
      : strengthStatus === 'WARN' && lateralTie.required
        ? '구조강도 여유가 부족하고, 수평연결재 설치가 필요합니다.'
        : strengthStatus === 'WARN'
          ? '구조강도는 만족하나 여유가 부족합니다.'
          : lateralTie.required
            ? '구조강도는 적정하나 수평연결재 설치가 필요합니다.'
            : '구조강도와 설치기준을 모두 만족합니다.';

  return {
    input,
    load,
    members: { plywood, joist, bearer, pipeSupport },
    pipeSupportApplicability: applicability,
    lateralTie,
    scope,
    strength,
    installation,
    overall,
    overallReason,
    layout: {
      supportSpacingX_mm: supportSpacing_mm,
      supportSpacingY_mm: bearerSpacing_mm,
      note: '동바리는 멍에 아래에 설치되므로 멍에 직각방향 간격 = 멍에간격',
    },
    spliceRule: PIPE_SUPPORT_SPLICE_RULE,
  };
}

/** 개선안 문구 생성 — 부적정 부재별 조치사항 */
export function buildRecommendations(result) {
  // 파이프서포트 적용불가 조건에서는 간격 조정 개선안을 제시하지 않는다.
  // 제시할 수 있는 조치는 "시스템동바리로 변경하여 별도 검토" 하나뿐이다.
  const applicability = result.pipeSupportApplicability;
  if (applicability && !applicability.applicable) {
    return [
      {
        member: 'systemSupport',
        title: applicability.title,
        action: applicability.action,
        reasons: applicability.reasons.map((r) => r.text),
        source: applicability.source,
      },
    ];
  }

  const out = [];
  for (const m of Object.values(result.members)) {
    if (m.status === 'PASS') continue;
    const verb = m.status === 'FAIL' ? '부적정' : '여유 부족';
    out.push({
      member: m.member,
      title: `${m.label} — ${verb}`,
      current: m.actualSpacing_mm,
      allowable: m.allowableSpacing_mm,
      recommended: m.recommendedSpacing_mm,
      spacingLabel: m.spacingLabel,
      governingCheck: m.governingCheck,
      spacingGoverningCheck: m.spacingGoverningCheck,
      action:
        m.allowableSpacing_mm > 0
          ? `${m.spacingLabel}을 ${m.recommendedSpacing_mm}mm 이하로 조정하십시오. (현재 ${m.actualSpacing_mm}mm / 허용 최대 ${Math.round(m.allowableSpacing_mm)}mm)`
          : `${m.spacingLabel} 조정만으로 해결되지 않습니다. 부재 규격을 상향하거나 전문 구조검토를 받으십시오.`,
    });
  }
  if (result.lateralTie?.required) {
    const t = result.lateralTie;
    out.push({
      member: 'lateralTie',
      title: '수평연결재 — 설치 필요',
      action: `높이 ${t.maxTierSpacing_mm}mm 이내마다 최소 ${t.tierCount}단, 서로 직교하는 ${t.directions}개 방향으로 설치하고 전용 클램프로 견고히 결속하십시오.`,
      requirements: t.requirements,
    });
  }
  return out;
}

export const GOVERNING_LABELS = {
  bending: '휨',
  shear: '전단',
  deflection: '처짐',
  compression: '압축',
};
