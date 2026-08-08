/**
 * 벽체 유로폼 — 계산과정 표시 데이터. 순수 변환 모듈.
 *
 * 이 파일은 **아무것도 계산하지 않는다.** (슬래브 `calc-steps.js` 와 같은 규약)
 * engine-wall.js 가 이미 산출한 result 를 읽어
 *   ① 공식 → ② 값 대입 → ③ 결과 → ④ 허용값 비교·판정
 * 네 단계로 재배열해 문자열로 옮길 뿐이다.
 *
 * 지켜야 할 것
 *   · 측압·선하중·모멘트·응력·허용값·응력비는 **그대로 옮겨 적는다**. 다시 계산하지 않는다.
 *   · substitution(값 대입)에는 엔진이 그 식에 실제로 넣은 값만 쓴다.
 *   · 근거값이 미확정인 항목은 숫자를 지어내지 않고 '미확정'으로 표시한다.
 */

import { WALL_GOVERNING_LABELS } from './engine-wall.js';

// ── 표기 (화면 결과표와 같은 자릿수) ──────────
const n1 = (v) => (Number.isFinite(v) ? v.toFixed(1) : '—');
const n2 = (v) => (Number.isFinite(v) ? v.toFixed(2) : '—');
const n3 = (v) => (Number.isFinite(v) ? v.toFixed(3) : '—');
const n4 = (v) => (Number.isFinite(v) ? v.toFixed(4) : '—');
const int = (v) => (Number.isFinite(v) ? Math.round(v).toLocaleString('ko-KR') : '—');
const pct = (v) => (Number.isFinite(v) ? `${Math.round(v * 100)}%` : '—');
const len = (v) => (Number.isFinite(v) ? Number(v.toFixed(1)).toLocaleString('ko-KR') : '—');

const PENDING_TEXT = '미확정 (근거 성능값 확인 필요)';

/** 발생값 ↔ 허용값 비교·판정 — 숫자는 엔진 값을 그대로 쓴다 */
function verdictOf(check, { fmtActual = n3, fmtAllow = n2, ratioLabel = '응력비' } = {}) {
  if (!check || !Number.isFinite(check.actual)) return {};
  if (check.status === 'PENDING') {
    return { comparison: `${fmtActual(check.actual)} vs ${PENDING_TEXT}`, ratio: `${ratioLabel} 산정 불가`, status: 'PENDING' };
  }
  return {
    comparison: `${fmtActual(check.actual)} ${check.actual <= check.allowable ? '<' : '>'} ${fmtAllow(check.allowable)}`,
    ratio: `${ratioLabel} ${pct(check.utilization)}`,
    status: check.status,
  };
}

// ─────────────────────────────────────────────────────────────
// STEP 1. 콘크리트 측압
// ─────────────────────────────────────────────────────────────

export function buildPressureSteps(result) {
  const P = result?.pressure;
  if (!P || !P.applicable) return [];
  const i = P.inputs;

  return [
    {
      label: '단위중량 계수 Cw',
      formula: '표 1.6-1 콘크리트 단위중량 W 구간별 분기',
      substitution: `W = ${len(i.unitWeight_kNm3)} kN/m³ → ${i.Cw_rule}`,
      result: `${n2(i.Cw)}`,
      note: '기준: KDS 21 50 00 표 1.6-1',
    },
    {
      label: '첨가물 계수 Cc',
      formula: '표 1.6-2 시멘트 종류·첨가물 구분',
      substitution: i.additiveLabel,
      result: `${n2(i.Cc)}`,
      note: '기준: KDS 21 50 00 표 1.6-2',
    },
    {
      label: `공식 측압 P_f — 식(${P.formula.key})`,
      formula: P.formula.text,
      substitution:
        P.formula.key === '1.6-1'
          ? `${len(i.unitWeight_kNm3)} × ${n2(i.wallHeight_m)}`
          : `${n2(i.Cw)} × ${n2(i.Cc)} × [ 7.2 + ${P.formula.key === '1.6-3' ? `790 × ${n2(i.pourRate_mph)}` : `(1160 + 240 × ${n2(i.pourRate_mph)})`} / (${len(i.temperature_C)} + 18) ]`,
      result: `${n3(P.formulaPressure)} kN/m²`,
      note: `적용조건: ${P.formula.condition}`,
    },
    {
      label: '하한 (최솟값)',
      formula: 'P ≥ 30 · Cw',
      substitution: `30 × ${n2(i.Cw)}`,
      result: `${n3(P.minimumPressure)} kN/m²`,
      note: `공식값 ${n3(P.formulaPressure)} 와 비교 → ${n3(P.afterMinimum)} kN/m² 채택`,
    },
    {
      label: '상한 (정수압)',
      formula: 'P ≤ W · H',
      substitution: `${len(i.unitWeight_kNm3)} kN/m³ × ${n2(i.wallHeight_m)} m`,
      result: `${n3(P.hydrostaticPressure)} kN/m²`,
      note: '측압은 정수압을 넘을 수 없으므로 상한을 최종 적용한다',
    },
    {
      label: '설계 측압 P',
      formula: 'P = min( max(P_f , 30·Cw) , W·H )',
      substitution: `min( max(${n3(P.formulaPressure)} , ${n3(P.minimumPressure)}) , ${n3(P.hydrostaticPressure)} )`,
      result: `${n3(P.designPressure)} kN/m²`,
      note: `지배조건: ${P.governingLabel}. 이후 모든 부재는 이 값 하나에서 파생된다.`,
    },
    {
      label: '콘크리트 헤드 H₁ (참고값)',
      formula: 'H₁ = P / W',
      substitution: `${n3(P.designPressure)} / ${len(i.unitWeight_kNm3)}`,
      result: `${n3(P.concreteHead_m)} m`,
      note: `${P.concreteHeadMeta.purpose} — ${P.distribution.model} 적용`,
    },
  ];
}

// ─────────────────────────────────────────────────────────────
// STEP 2-1. 유로폼 면판 (합판) — 단순보 3항목 검토
// ─────────────────────────────────────────────────────────────

export function buildPanelFaceSteps(result) {
  const m = result?.members?.panelFace;
  if (!m) return [];
  const P = result.pressure.designPressure;
  const sec = m.section;
  const w = m.lineLoad_Nmm;
  const L = m.span_mm;
  const def = m.deflection?.detail;

  const steps = [
    {
      label: '선하중 w',
      formula: 'w = P × 부담폭',
      substitution: `${n3(P)} kN/m² × ${n3(m.tributaryWidth_mm / 1000)} m`,
      result: `${n3(w)} N/mm`,
      note: 'P[kN/m²] × 부담폭[m] 의 수치가 그대로 w[N/mm] 가 된다 (단위계 정합)',
    },
    {
      label: '지간 L',
      formula: 'L = 패널 리브(내부프레임) 간격',
      substitution: `리브 간격 = ${len(L)} mm`,
      result: `${len(L)} mm`,
      note: `해석모델: ${m.model}`,
    },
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
    {
      label: '최대 휨모멘트 M',
      formula: 'M = w L² / 8',
      substitution: `${n3(w)} × ${len(L)}² / 8`,
      result: `${int(m.M)} N·mm`,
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
      formula: 'V = w L / 2',
      substitution: `${n3(w)} × ${len(L)} / 2`,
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

  steps.push(
    {
      label: '처짐 δ',
      formula: 'δ = 5 w L⁴ / (384 E I)',
      substitution: `5 × ${n3(w)} × ${len(L)}⁴ / (384 × ${int(sec.E)} × ${int(sec.I)})`,
      result: `${n3(m.delta)} mm`,
      allowable: `${n3(m.deflection.allowable)} mm`,
      ...verdictOf(m.deflection, { fmtAllow: n3, ratioLabel: '처짐비' }),
    },
    {
      label: '허용 최대 리브 간격',
      formula: '별도 역산식 없이 위 검토식을 그대로 역산 (응력비 = 1.0 이 되는 지간)',
      substitution: `현재 ${int(m.actualSpacing_mm)} mm`,
      result: `${int(m.allowableSpacing_mm)} mm 이하`,
      note: `현재 배치 지배항목: ${WALL_GOVERNING_LABELS[m.governingCheck] ?? m.governingCheck} (응력비 ${pct(m.utilization)})`,
    },
  );

  return steps;
}

// ─────────────────────────────────────────────────────────────
// STEP 2-2. 유로폼 세로프레임 — 검토보류
// ─────────────────────────────────────────────────────────────

export function buildPanelFrameSteps(result) {
  const m = result?.members?.panelFrame;
  if (!m) return [];
  const P = result.pressure.designPressure;
  const sec = m.section;
  const spec = m.spec;
  const L = m.span_mm;
  const def = m.deflection?.detail;

  const steps = [
    {
      label: '단면성능 · 허용휨응력',
      formula: 'KDS 21 50 00 표 2.2-4 (강제 틀 합판 거푸집의 성능) 등재값',
      substitution: `${spec.label} — ${spec.steelGrade} ${spec.dimension}`,
      result: `Z = ${int(sec.Z)} mm³ · I = ${int(sec.I)} mm⁴ · fb = ${n1(spec.fb)} MPa`,
      note: `탄성계수 E = ${int(sec.E)} MPa (KDS 14 30 05 표 3.3-6 강과 주강의 탄성계수)`,
    },
    {
      label: '선하중 w',
      formula: 'w = P × 부담폭 (패널 폭)',
      substitution: `${n3(P)} kN/m² × ${n3(m.tributaryWidth_mm / 1000)} m`,
      result: `${n3(m.lineLoad_Nmm)} N/mm`,
      note: m.tributaryNote,
    },
    {
      label: '지간 L',
      formula: 'L = 띠장 수직간격',
      substitution: `띠장 수직간격 = ${len(L)} mm`,
      result: `${len(L)} mm`,
      note: `해석모델: ${m.model}`,
    },
    {
      label: '최대 휨모멘트 M',
      formula: 'M = w L² / 8',
      substitution: `${n3(m.lineLoad_Nmm)} × ${len(L)}² / 8`,
      result: `${int(m.M)} N·mm`,
    },
    {
      label: '휨응력 fb',
      formula: 'fb = M / Z',
      substitution: `${int(m.M)} / ${int(sec.Z)}`,
      result: `${n3(m.bending.actual)} MPa`,
      allowable: `${n2(m.bending.allowable)} MPa`,
      ...verdictOf(m.bending),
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

  steps.push(
    {
      label: '처짐 δ',
      formula: 'δ = 5 w L⁴ / (384 E I)',
      substitution: `5 × ${n3(m.lineLoad_Nmm)} × ${len(L)}⁴ / (384 × ${int(sec.E)} × ${int(sec.I)})`,
      result: `${n3(m.delta)} mm`,
      allowable: `${n3(m.deflection.allowable)} mm`,
      ...verdictOf(m.deflection, { fmtAllow: n3, ratioLabel: '처짐비' }),
    },
    {
      label: '전단 검토',
      formula: '— 미검토 —',
      substitution: '표 2.2-4 는 단면적 A 와 허용전단응력을 규정하지 않음',
      result: '검토하지 않음',
      note: m.shearNote,
    },
    {
      label: '허용 최대 띠장 수직간격',
      formula: '별도 역산식 없이 위 검토식을 그대로 역산 (응력비 = 1.0 이 되는 지간)',
      substitution: `현재 ${int(m.actualSpacing_mm)} mm`,
      result: `${int(m.allowableSpacing_mm)} mm 이하`,
      note: `현재 배치 지배항목: ${WALL_GOVERNING_LABELS[m.governingCheck] ?? m.governingCheck} (응력비 ${pct(m.utilization)})`,
    },
  );

  return steps;
}

// ─────────────────────────────────────────────────────────────
// STEP 3. 수평 띠장
// ─────────────────────────────────────────────────────────────

export function buildWaleSteps(result) {
  const m = result?.members?.wale;
  if (!m) return [];
  const P = result.pressure.designPressure;
  const sec = m.section;
  const spec = m.spec;
  const w = m.lineLoad_Nmm;
  const L = m.span_mm;
  const def = m.deflection?.detail;

  const steps = [
    {
      label: '총 선하중 w_total',
      formula: 'w_total = P × 띠장 수직간격',
      substitution: `${n3(P)} kN/m² × ${n3(m.tributaryWidth_mm / 1000)} m`,
      result: `${n3(m.totalLineLoad_Nmm)} N/mm`,
      note: '띠장이 부담하는 벽면 높이가 곧 띠장 수직간격이다',
    },
    {
      label: `1본 분담 선하중 w (${m.pieces}본)`,
      formula: 'w = w_total / n',
      substitution: `${n3(m.totalLineLoad_Nmm)} / ${m.pieces}`,
      result: `${n3(w)} N/mm`,
      note: m.bundleRule.assumption,
    },
    {
      label: '지간 L',
      formula: 'L = 폼타이 수평간격',
      substitution: `폼타이 수평간격 = ${len(L)} mm`,
      result: `${len(L)} mm`,
      note: `해석모델: ${m.model} — 폼타이가 띠장의 지점이 된다`,
    },
    {
      label: '단면성능 (1본)',
      formula: `${spec.sectionFormula.A} · ${spec.sectionFormula.I} · ${spec.sectionFormula.Z}`,
      substitution: `D = ${len(spec.outerDiameter_mm)} mm, t = ${len(spec.thickness_mm)} mm (${spec.sectionFormula.note})`,
      result: `A = ${n1(sec.A)} mm² · Z = ${n1(sec.Z)} mm³ · I = ${int(sec.I)} mm⁴`,
      note: `공칭치수 출처: ${spec.dimension_source}. 단면성능은 상수가 아니라 기하식으로 산출한다.`,
    },
    {
      label: '최대 휨모멘트 M (1본)',
      formula: 'M = w L² / 8',
      substitution: `${n3(w)} × ${len(L)}² / 8`,
      result: `${int(m.M)} N·mm`,
    },
    {
      label: '휨응력 fb',
      formula: 'fb = M / Z',
      substitution: `${int(m.M)} / ${n1(sec.Z)}`,
      result: `${n3(m.bending.actual)} MPa`,
      allowable: m.bending.allowable === null ? PENDING_TEXT : `${n2(m.bending.allowable)} MPa`,
      ...verdictOf(m.bending),
    },
    {
      label: '최대 전단력 V (1본)',
      formula: 'V = w L / 2',
      substitution: `${n3(w)} × ${len(L)} / 2`,
      result: `${int(m.V)} N`,
    },
    {
      label: '전단응력 fs',
      formula: 'fs = k · V / A   (원형 강관 k = 2.0)',
      substitution: `${len(sec.shapeFactor_k)} × ${int(m.V)} / ${n1(sec.A)}`,
      result: `${n3(m.shear.actual)} MPa`,
      allowable: m.shear.allowable === null ? PENDING_TEXT : `${n2(m.shear.allowable)} MPa`,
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

  if (m.pending) {
    steps.push({
      label: '허용응력 근거',
      formula: 'KDS 14 30 10 설계기준값 또는 공인시험성적서',
      substitution: m.pending.required.join(' / '),
      result: PENDING_TEXT,
      status: 'PENDING',
      comparison: '판정 불가 — 강종 미확정 상태에서 허용응력을 가정하지 않는다',
      ratio: '응력비 산정 불가',
      note: m.pending.action,
    });
  } else {
    steps.push({
      label: '허용 최대 폼타이 수평간격',
      formula: '별도 역산식 없이 위 검토식을 그대로 역산 (응력비 = 1.0 이 되는 지간)',
      substitution: `현재 ${int(m.actualSpacing_mm)} mm`,
      result: `${int(m.allowableSpacing_mm)} mm 이하`,
      note: `현재 배치 지배항목: ${WALL_GOVERNING_LABELS[m.governingCheck] ?? m.governingCheck} (응력비 ${pct(m.utilization)})`,
    });
  }

  return steps;
}

// ─────────────────────────────────────────────────────────────
// STEP 4. 폼타이
// ─────────────────────────────────────────────────────────────

export function buildFormTieSteps(result) {
  const m = result?.members?.formTie;
  if (!m) return [];
  const P = result.pressure.designPressure;

  return [
    {
      label: '폼타이 수직간격',
      formula: '폼타이 수직간격 = 띠장 수직간격',
      substitution: `띠장 수직간격 = ${len(m.tieVerticalSpacing_mm)} mm`,
      result: `${len(m.tieVerticalSpacing_mm)} mm`,
      note: '폼타이는 띠장 위치에 물리므로 독립 입력이 아니다',
    },
    {
      label: '부담면적 A_t',
      formula: 'A_t = 띠장 수직간격 × 폼타이 수평간격',
      substitution: `${n3(m.tieVerticalSpacing_mm / 1000)} m × ${n3(m.tieHorizontalSpacing_mm / 1000)} m`,
      result: `${n4(m.tributaryArea_m2)} m²`,
    },
    {
      label: '작용 인장력 Ft',
      formula: 'Ft = P × A_t',
      substitution: `${n3(P)} kN/m² × ${n4(m.tributaryArea_m2)} m²`,
      result: `${n3(m.tension_kN)} kN (= ${int(m.tension_N)} N)`,
    },
    {
      label: '기준 인장하중',
      formula: 'KDS 21 50 00 표 2.4-1 등재값',
      substitution: m.tie.label,
      result: `${n1(m.tensileLoad_kN)} kN`,
    },
    {
      label: '허용인장하중',
      formula: '허용인장하중 = 인장하중 ÷ 안전율',
      substitution: `${n1(m.tensileLoad_kN)} kN ÷ ${n1(m.safetyFactor)}`,
      result: `${n2(m.allowable_kN)} kN`,
      note: '고정 상수가 아니라 매 계산 시 산출한다 (안전율 2.0 — KDS 21 50 00 표 1.8-3)',
    },
    {
      label: '인장 검토',
      formula: 'Ft ≤ 허용인장하중',
      substitution: `${n3(m.tension_kN)} vs ${n2(m.allowable_kN)}`,
      result: `${n3(m.tension_kN)} kN`,
      allowable: `${n2(m.allowable_kN)} kN`,
      ...verdictOf(m.tension, { fmtActual: n3, ratioLabel: '사용률' }),
    },
    {
      label: '허용 최대 폼타이 수평간격',
      formula: '띠장 수직간격을 고정한 채 위 검토식을 그대로 역산',
      substitution: `현재 ${int(m.actualSpacing_mm)} mm`,
      result: `${int(m.allowableSpacing_mm)} mm 이하`,
      note: '폼타이 검토만을 기준으로 한 값이다 (띠장 검토 결과와 함께 판단한다)',
    },
  ];
}

/** 보고서 전체의 계산과정 데이터 */
export function buildWallCalculationSteps(result) {
  return {
    pressure: buildPressureSteps(result),
    panelFace: buildPanelFaceSteps(result),
    panelFrame: buildPanelFrameSteps(result),
    wale: buildWaleSteps(result),
    formTie: buildFormTieSteps(result),
  };
}
