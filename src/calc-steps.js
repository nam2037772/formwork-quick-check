/**
 * 계산과정 표시 데이터 — 순수 변환 모듈.
 *
 * 이 파일은 **아무것도 계산하지 않는다.** (assembly.js 와 같은 규약)
 * engine.js 가 이미 산출한 result 를 읽어
 *   ① 공식 → ② 값 대입 → ③ 결과 → ④ 허용값 비교·판정
 * 네 단계로 재배열해 문자열로 옮길 뿐이다.
 *
 * 지켜야 할 것
 *   · result 값(M, V, δ, 응력, 허용값, 응력비)은 **그대로 옮겨 적는다**. 다시 계산하지 않는다.
 *   · substitution(값 대입)에 쓰는 항은 엔진이 그 식에 실제로 넣은 값(w, L, Z, I, E …)만 쓴다.
 *   · 따라서 화면의 계산과정과 결과표의 숫자는 구조적으로 어긋날 수 없다.
 *
 * @typedef {Object} CalcStep
 * @property {string} label        항목명
 * @property {string} formula      공식
 * @property {string} substitution 값 대입
 * @property {string} result       계산 결과 (엔진 값)
 * @property {string} [allowable]  허용값
 * @property {string} [comparison] 발생값 vs 허용값
 * @property {string} [ratio]      응력비·처짐비
 * @property {'PASS'|'WARN'|'FAIL'} [status] 엔진 판정
 * @property {string} [note]       보충 설명
 */

import { GOVERNING_LABELS } from './engine.js';
import { FORMWORK_SELF_WEIGHT_MIN } from './standards.js';

// ── 표기 (app.js 결과표와 같은 자릿수를 쓴다) ──────────
const n2 = (v) => (Number.isFinite(v) ? v.toFixed(2) : '—');
const n3 = (v) => (Number.isFinite(v) ? v.toFixed(3) : '—');
const int = (v) => (Number.isFinite(v) ? Math.round(v).toLocaleString('ko-KR') : '—');
const pct = (v) => (Number.isFinite(v) ? `${Math.round(v * 100)}%` : '—');
/** 치수·간격처럼 소수점이 필요 없는 값 (300 → "300", 337.5 → "337.5") */
const len = (v) => (Number.isFinite(v) ? Number(v.toFixed(1)).toLocaleString('ko-KR') : '—');

/** 발생값 ↔ 허용값 비교·판정 (숫자는 엔진 값을 그대로 쓴다) */
function verdictOf(check, { fmtActual = n3, fmtAllow = n2, ratioLabel = '응력비' } = {}) {
  if (!check || !Number.isFinite(check.actual)) return {};
  return {
    comparison: `${fmtActual(check.actual)} ${check.actual <= check.allowable ? '<' : '>'} ${fmtAllow(check.allowable)}`,
    ratio: `${ratioLabel} ${pct(check.utilization)}`,
    status: check.status,
  };
}

// ─────────────────────────────────────────────────────────────
// STEP 1. 설계 연직하중
// ─────────────────────────────────────────────────────────────

export function buildLoadSteps(result) {
  const L = result?.load;
  if (!L) return [];
  const t_m = (result.input?.slabThickness_mm ?? 0) / 1000;

  return [
    {
      label: '콘크리트 자중',
      formula: '콘크리트 단위중량 × 슬래브 두께',
      substitution: `${len(L.concreteUnitWeight)} kN/m³ × ${n3(t_m)} m`,
      result: `${n2(L.concreteLoad)} kN/m²`,
    },
    {
      label: '거푸집 자중',
      formula: '입력값과 기준 최소값 중 큰 값',
      substitution: Number.isFinite(result.input?.formworkSelfWeight_kNm2)
        ? `max(입력 ${n2(result.input.formworkSelfWeight_kNm2)} , 최소 ${n2(FORMWORK_SELF_WEIGHT_MIN.value)})`
        : `기준 최소값 ${n2(FORMWORK_SELF_WEIGHT_MIN.value)} 적용`,
      result: `${n2(L.formworkLoad)} kN/m²`,
    },
    {
      label: '고정하중 D',
      formula: 'D = 콘크리트 자중 + 거푸집 자중',
      substitution: `${n2(L.concreteLoad)} + ${n2(L.formworkLoad)}`,
      result: `${n2(L.deadLoad)} kN/m²`,
    },
    {
      label: '작업하중 Lc',
      formula: '콘크리트 1회 타설높이 H 구간별 규정값',
      substitution: `H = ${n3(L.pourHeight_m)} m → ${L.workLoadBasis}`,
      result: `${n2(L.workLoad)} kN/m²`,
    },
    {
      label: 'D + Lc',
      formula: '고정하중 + 작업하중',
      substitution: `${n2(L.deadLoad)} + ${n2(L.workLoad)}`,
      result: `${n2(L.sum)} kN/m²`,
    },
    {
      label: '최소 연직하중 비교',
      formula: 'D + Lc 와 최소 연직하중 비교',
      substitution: `${n2(L.sum)} ${L.minGoverns ? '<' : '≥'} ${n2(L.minRequired)}`,
      result: L.minGoverns
        ? `최소값 ${n2(L.minRequired)} kN/m² 지배`
        : `합산값 ${n2(L.sum)} kN/m² 지배`,
    },
    {
      label: '설계 연직하중 p',
      formula: 'p = max(D + Lc, 최소 연직하중)',
      substitution: `max(${n2(L.sum)} , ${n2(L.minRequired)})`,
      result: `${n2(L.designLoad)} kN/m²`,
      note: `하중조합 CASE 1 (${L.combination?.label}), 허용응력 증가계수 ${n2(L.combination?.factor)}`,
    },
  ];
}

// ─────────────────────────────────────────────────────────────
// STEP 2·3·4. 합판 · 장선 · 멍에 (단순보 검토 — 같은 형식)
// ─────────────────────────────────────────────────────────────

/** 단면성능 — 합판은 단위폭 띠에서 산출, 각재는 기준표 등재값 */
function sectionSteps(m) {
  const sec = m.section;
  if (m.member === 'plywood') {
    return [
      {
        label: '단면계수 Z',
        formula: 'Z = b h² / 6',
        substitution: `${int(sec.b)} × ${len(sec.h)}² / 6`,
        result: `${int(sec.Z)} mm³`,
        note: `b = 단위폭 ${int(sec.b)}mm, h = 합판 두께 ${len(sec.h)}mm`,
      },
      {
        label: '단면2차모멘트 I',
        formula: 'I = b h³ / 12',
        substitution: `${int(sec.b)} × ${len(sec.h)}³ / 12`,
        result: `${int(sec.I)} mm⁴`,
      },
    ];
  }
  return [
    {
      label: '단면성능 (Z · I · A)',
      formula: '기준표 등재 단면성능 적용',
      substitution: `${sec.label} (${len(sec.b)}×${len(sec.h)})`,
      result: `Z = ${int(sec.Z)} mm³ · I = ${int(sec.I)} mm⁴ · A = ${int(sec.A)} mm²`,
      note: sec.source,
    },
  ];
}

/**
 * 부재 하나의 계산과정.
 * @param {Object} m  result.members.plywood | joist | bearer
 * @param {number} p  설계 연직하중 (result.load.designLoad)
 */
export function buildMemberSteps(m, p) {
  if (!m || !Number.isFinite(m.lineLoad_Nmm)) return [];

  const sec = m.section;
  const w = m.lineLoad_Nmm;
  const L = m.span_mm;
  const lm = m.loadModel; // 멍에: 집중하중 포락모델의 실제 대입값
  const def = m.deflection?.detail;
  const s = lm?.pointLoadSpacing_mm;
  const k = lm?.pointLoadCount_k;

  const steps = [
    {
      label: '선하중 w',
      formula: 'w = p × 부담폭',
      substitution: `${n2(p)} kN/m² × ${n3(m.tributaryWidth_mm / 1000)} m`,
      result: `${n3(w)} N/mm`,
      note: 'p[kN/m²] × 부담폭[m] 의 수치가 그대로 w[N/mm] 가 된다 (단위계 정합)',
    },
    {
      label: '지간 L',
      formula: `L = 현재 ${m.spacingLabel}`,
      substitution: `${m.spacingLabel} = ${len(L)} mm`,
      result: `${len(L)} mm`,
      note: `해석모델: ${m.model}`,
    },
    ...sectionSteps(m),
    {
      label: '최대 휨모멘트 M',
      formula: lm ? lm.M_formula : 'M = w L² / 8',
      substitution: lm
        ? `${n3(w)} × (${len(L)}² + ${len(s)}²) / 8`
        : `${n3(w)} × ${len(L)}² / 8`,
      result: `${int(m.M)} N·mm`,
      ...(lm ? { note: lm.note } : {}),
    },
    {
      label: '휨응력 fb',
      formula: 'fb = M / Z',
      substitution: `${int(m.M)} / ${int(sec.Z)}`,
      result: `${n3(m.bending.actual)} MPa`,
      allowable: `${n2(m.bending.allowable)} MPa`,
      ...verdictOf(m.bending),
    },
    {
      label: '최대 전단력 V',
      formula: lm ? lm.V_formula : 'V = w L / 2',
      substitution: lm
        ? `${n3(w)}×${len(s)}×${k} − ${n3(w)}×${len(s)}²×${k}(${k}−1) / (2×${len(L)})`
        : `${n3(w)} × ${len(L)} / 2`,
      result: `${int(m.V)} N`,
    },
    {
      label: '전단응력 fs',
      formula: 'fs = k · V / A   (k = 단면 형상계수)',
      substitution: `${len(sec.shapeFactor_k)} × ${int(m.V)} / ${int(sec.A)}`,
      result: `${n3(m.shear.actual)} MPa`,
      allowable: `${n2(m.shear.allowable)} MPa`,
      ...verdictOf(m.shear),
    },
  ];

  if (def) {
    steps.push({
      label: '허용 처짐 δa',
      formula: 'δa = min(상대변형 L/n , 절대변형 한계)',
      substitution: `min(${len(L)} / ${len(def.relativeDivisor)} , ${n2(def.absolute)})`,
      result: `${n3(def.value)} mm`,
      note: `${def.label} — ${def.governing} 지배`,
    });
  }

  steps.push({
    label: '처짐 δ',
    formula: 'δ = 5 w L⁴ / (384 E I)',
    substitution: `5 × ${n3(w)} × ${len(L)}⁴ / (384 × ${int(sec.E)} × ${int(sec.I)})`,
    result: `${n3(m.delta)} mm`,
    allowable: `${n3(m.deflection.allowable)} mm`,
    ...verdictOf(m.deflection, { fmtAllow: n3, ratioLabel: '처짐비' }),
  });

  steps.push({
    label: `허용 최대 ${m.spacingLabel}`,
    formula: '별도 역산식 없이 위 검토식을 그대로 역산 (응력비 = 1.0 이 되는 지간)',
    substitution: `현재 ${int(m.actualSpacing_mm)} mm`,
    result: `${int(m.allowableSpacing_mm)} mm 이하`,
    note: `현재 배치 지배항목: ${GOVERNING_LABELS[m.governingCheck] ?? m.governingCheck} (응력비 ${pct(m.utilization)})`,
  });

  return steps;
}

// ─────────────────────────────────────────────────────────────
// STEP 5. 파이프서포트
// ─────────────────────────────────────────────────────────────

export function buildPipeSupportSteps(result) {
  const s = result?.members?.pipeSupport;
  if (!s) return [];
  const p = result.load.designLoad;
  const tie = result.lateralTie;

  const steps = [
    {
      label: '부담면적 A',
      formula: 'A = 동바리간격 X × 멍에간격',
      substitution: `${n3(s.actualSpacing_mm / 1000)} m × ${n3(result.input.bearerSpacing_mm / 1000)} m`,
      result: `${n3(s.tributaryArea_m2)} m²`,
    },
    {
      label: '작용 축력 N',
      formula: 'N = p × A',
      substitution: `${n2(p)} kN/m² × ${n3(s.tributaryArea_m2)} m²`,
      result: `${n2(s.axialLoad_kN)} kN`,
    },
    {
      label: '허용압축력',
      formula: '허용압축력 = 압축성능 ÷ 안전율',
      substitution: `${len(s.compressionCapacity_kN)} kN ÷ ${len(s.safetyFactor)}`,
      result: `${n2(s.allowable_kN)} kN`,
      note: '고정 상수가 아니라 매 계산 시 산출한다',
    },
    {
      label: '압축 검토',
      formula: 'N ≤ 허용압축력',
      substitution: `${n2(s.axialLoad_kN)} vs ${n2(s.allowable_kN)}`,
      result: `${n2(s.axialLoad_kN)} kN`,
      allowable: `${n2(s.allowable_kN)} kN`,
      ...verdictOf(s, { fmtActual: n2, ratioLabel: '사용률' }),
    },
    {
      label: `허용 최대 ${s.spacingLabel}`,
      formula: '허용압축력 ÷ (p × 멍에간격)',
      substitution: `${n2(s.allowable_kN)} / (${n2(p)} × ${n3(result.input.bearerSpacing_mm / 1000)})`,
      result: `${int(s.allowableSpacing_mm)} mm 이하`,
      note: '멍에간격은 고정한 채 동바리간격만 조정했을 때의 값',
    },
  ];

  if (tie) {
    steps.push({
      label: '설치높이 기준 검토',
      formula: '설치높이 H 를 파이프서포트 적용한계·수평연결재 판정기준과 대조',
      substitution: `H = ${len(tie.supportHeight_mm)} mm`,
      result: tie.required
        ? `${len(tie.thresholdHeight_mm)}mm 이상 → 수평연결재 설치 대상 (${tie.tierCount}단)`
        : `${len(tie.thresholdHeight_mm)}mm 미만 → 수평연결재 설치 대상 아님`,
      note: '구조강도 검토가 아니라 설치기준 항목이므로 응력비에 합산하지 않는다',
    });
  }

  return steps;
}

/** 보고서 전체의 계산과정 데이터 */
export function buildCalculationSteps(result) {
  const p = result?.load?.designLoad;
  const mem = result?.members ?? {};
  return {
    load: buildLoadSteps(result),
    plywood: buildMemberSteps(mem.plywood, p),
    joist: buildMemberSteps(mem.joist, p),
    bearer: buildMemberSteps(mem.bearer, p),
    pipeSupport: buildPipeSupportSteps(result),
  };
}
