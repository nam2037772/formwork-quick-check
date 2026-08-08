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
  PANEL_FRAME_PENDING,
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
  WARN: '조건부 적정',
  FAIL: '부적정',
  PENDING: '검토보류',
  NOT_APPLICABLE: '검토 불가',
};

export const WALL_GOVERNING_LABELS = {
  bending: '휨',
  shear: '전단',
  deflection: '처짐',
  tension: '인장',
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
  };
}

// ─────────────────────────────────────────────────────────────
// STEP 2-2. 유로폼 세로프레임  →  제품 성능값 미확보 (검토보류)
// ─────────────────────────────────────────────────────────────

/**
 * 세로프레임은 면판에서 전달된 하중을 받아 띠장 사이를 지지한다.
 * 단면성능·강종 허용응력이 제품 귀속이며 확보되지 않았으므로
 * **결정 가능한 값(부담폭·선하중·지간)만 산출하고 판정은 보류**한다.
 * 임의의 제조사 성능을 만들어 넣지 않는다.
 */
export function checkPanelFrame({ designPressure_kNm2, panelWidth_mm, waleSpacing_mm }) {
  const w = lineLoad_Nmm(designPressure_kNm2, panelWidth_mm);
  return {
    member: 'panelFrame',
    label: '유로폼 세로프레임',
    status: 'PENDING',
    utilization: null,
    tributaryWidth_mm: panelWidth_mm,
    lineLoad_Nmm: w,
    span_mm: waleSpacing_mm,
    spacingLabel: '띠장 수직간격',
    actualSpacing_mm: waleSpacing_mm,
    allowableSpacing_mm: null,
    recommendedSpacing_mm: null,
    model: '등분포하중 단순보 (지지조건은 제품 자료 확보 후 확정)',
    pending: PANEL_FRAME_PENDING,
    verification: 'pending',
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
  return { panelFace, panelFrame, wale, formTie };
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
  const memberList = [members.panelFace, members.panelFrame, members.wale, members.formTie];

  const strengthStatus = worstWallStatus(...memberList.map((m) => m.status));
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

  const failedNames = strength.failed.map((m) => m.label).join(', ');
  const pendingNames = strength.pendingMembers.map((m) => m.label).join(', ');
  const overallReason =
    strengthStatus === 'FAIL'
      ? `구조강도가 부족한 부재가 있습니다 — ${failedNames}.` +
        (pendingNames ? ` 아울러 ${pendingNames} 은(는) 근거 성능값이 없어 판정을 보류했습니다.` : '')
      : strengthStatus === 'PENDING'
        ? `${pendingNames} 의 근거 성능값이 확정되지 않아 검토를 완료할 수 없습니다. 판정 가능한 부재는 모두 만족합니다.`
        : strengthStatus === 'WARN'
          ? '구조강도는 만족하나 여유가 부족한 부재가 있습니다.'
          : '검토한 모든 부재가 구조강도를 만족합니다.';

  return {
    kind: 'wall',
    input: cfg,
    panel,
    pressure,
    members,
    memberList,
    strength,
    overall: strengthStatus,
    overallLabel: WALL_STATUS_LABELS[strengthStatus],
    overallReason,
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
  };
  const pressure = result.pressure;

  /**
   * 배치값 하나만 바꿔 **실제 검토함수를 다시 돌린 뒤** 확정 응력비의 최댓값을 돌려준다.
   * `only` 로 그 조작이 실제로 영향을 주는 부재만 본다.
   * (예: 띠장 간격을 줄여도 패널 리브 사이 면판 응력은 변하지 않으므로 섞지 않는다)
   */
  const utilizationWith = (overrides, { press = pressure, only = null } = {}) => {
    const m = checkMembers(press, { ...base, ...overrides });
    const picked = only ? only.map((k) => m[k]) : [m.panelFace, m.panelFrame, m.wale, m.formTie];
    return definiteUtilization(picked) ?? 0;
  };

  const items = [];
  const SPACING_SCAN = { lo: 50, hi: 1500 };

  // ① 띠장 수직간격 — 띠장 부담폭과 폼타이 부담면적을 함께 줄인다
  const allowWale = calculateAllowableSpacing(
    (s) => ({ utilization: utilizationWith({ waleSpacing_mm: s }, { only: ['wale', 'formTie'] }) }),
    SPACING_SCAN,
  );
  items.push(
    buildSpacingItem('waleSpacing', '띠장 수직간격', cfg.waleSpacing_mm, allowWale, SPACING_SCAN.hi,
      '띠장 부담폭이 줄어 띠장 응력과 폼타이 작용력이 함께 감소합니다.'),
  );

  // ② 폼타이 수평간격 — 띠장 지간과 폼타이 부담면적을 함께 줄인다
  const allowTie = calculateAllowableSpacing(
    (s) => ({ utilization: utilizationWith({ tieSpacingH_mm: s }, { only: ['wale', 'formTie'] }) }),
    SPACING_SCAN,
  );
  items.push(
    buildSpacingItem('tieSpacingH', '폼타이 수평간격', cfg.tieSpacingH_mm, allowTie, SPACING_SCAN.hi,
      '띠장 지간과 폼타이 부담면적이 함께 줄어듭니다.'),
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
    return { utilization: utilizationWith({}, { press: p }) };
  };
  const maxRate = calculateAllowableSpacing(rateEvaluate, { lo: 0.1, hi: 4.5, steps: 220 });
  items.push({
    key: 'pourRate',
    label: '콘크리트 타설속도 R',
    unit: 'm/hr',
    current: cfg.pourRate_mph,
    allowable: maxRate > 0 ? maxRate : null,
    recommended: maxRate > 0 ? Math.floor(maxRate * 10) / 10 : null,
    solvable: maxRate > 0,
    needsReduction: maxRate > 0 && maxRate < cfg.pourRate_mph,
    atLimit: maxRate >= 4.5,
    note:
      maxRate <= 0
        ? '측압에는 하한 30·Cw 가 있어 타설속도를 낮춰도 현재 배치를 만족시킬 수 없습니다.'
        : maxRate >= 4.5
          ? '현재 배치는 KDS 상세식 적용상한 4.5 m/hr 까지 만족합니다.'
          : '타설속도를 낮추면 측압이 줄어 전 부재의 응력비가 함께 감소합니다.',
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

function buildSpacingItem(key, label, current_mm, allowable_mm, scanLimit_mm, note) {
  const solvable = Number.isFinite(allowable_mm) && allowable_mm > 0;
  const atLimit = solvable && allowable_mm >= scanLimit_mm;
  return {
    key,
    label,
    unit: 'mm',
    current: current_mm,
    allowable: solvable ? allowable_mm : null,
    recommended: solvable ? recommendSpacing(allowable_mm) : null,
    solvable,
    /** 현재 배치가 허용값을 넘어 **줄여야** 하는 항목인지 (여유 있는 항목과 구분) */
    needsReduction: solvable && allowable_mm < current_mm,
    atLimit,
    adjustable: true,
    note: !solvable
      ? `${label} 조정만으로는 해결되지 않습니다. 부재 규격 상향 또는 전문 구조검토가 필요합니다.`
      : atLimit
        ? `검토 범위 상한 ${scanLimit_mm.toLocaleString('ko-KR')}mm 까지 만족합니다. ${note}`
        : note,
  };
}
