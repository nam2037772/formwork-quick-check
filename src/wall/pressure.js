/**
 * 콘크리트 측압 산정 엔진 (순수 함수, UI 의존 없음)
 *
 * [KDS 21 50 00 1.6.3] — 벽체 상세식 (1.6-3)/(1.6-4) 와 일반식 (1.6-1)
 *
 * 이 파일이 벽체 검토의 **유일한 하중원**이다.
 * 이후 어떤 모듈도 측압을 다시 계산하지 않고 여기서 나온 designPressure 를 읽기만 한다.
 * (슬래브 모듈이 연직하중 p 하나에서 파생되는 것과 동일한 규약)
 *
 * 절대 뒤집지 말 것 — 상·하한의 방향
 *   하한: P ≥ 30·Cw     최솟값
 *   상한: P ≤ W·H       정수압. 물리적으로 넘을 수 없으므로 **최종 우선**
 *   ⇒ P = min( max(P_f, 30·Cw), W·H )
 */

import { CONCRETE_TYPES } from '../standards.js';
import {
  unitWeightFactor,
  UNIT_WEIGHT_FACTOR_META,
  ADDITIVE_FACTORS,
  ADDITIVE_FACTOR_META,
  PRESSURE_RULES,
  CONCRETE_HEAD_META,
  PRESSURE_DISTRIBUTION,
  HORIZONTAL_LOAD_NOTE,
} from './standards-wall.js';

const R1 = PRESSURE_RULES;

/**
 * 상세식 적용범위 게이트 (STEP 1).
 *
 * blocking  : 검토 자체를 수행할 수 없는 조건 — 결과를 만들지 않는다
 * fallback  : 상세식은 못 쓰지만 일반식(정수압)으로 대체 가능한 조건
 *
 * @param {Object} p
 * @param {number} p.wallLongSide_m 벽체 장변 길이
 * @param {number} p.slump_mm       슬럼프
 * @param {number} p.pourRate_mph   타설속도 R
 */
export function checkPressureApplicability({ wallLongSide_m, slump_mm, pourRate_mph }) {
  const blocking = [];
  const fallback = [];

  if (Number.isFinite(wallLongSide_m) && wallLongSide_m < R1.minWallLongSide_m) {
    blocking.push({
      key: 'wallLongSide',
      text: `벽체 장변 ${wallLongSide_m.toFixed(2)}m 는 상세식 적용기준 ${R1.minWallLongSide_m.toFixed(1)}m 미만입니다. 장변 2m 미만 부재는 기둥 거푸집으로 검토해야 합니다.`,
      action: '기둥 거푸집 기준(식 1.6-2)으로 별도 검토하십시오.',
    });
  }
  if (Number.isFinite(pourRate_mph) && pourRate_mph > R1.maxPourRate_mph) {
    blocking.push({
      key: 'pourRate',
      text: `타설속도 ${pourRate_mph.toFixed(2)} m/hr 는 KDS 상세식 적용범위 ${R1.maxPourRate_mph.toFixed(1)} m/hr 를 초과합니다.`,
      action: '타설속도를 낮추거나 전문 구조검토를 받으십시오.',
    });
  }
  if (Number.isFinite(slump_mm) && slump_mm > R1.maxSlump_mm) {
    fallback.push({
      key: 'slump',
      text: `슬럼프 ${Math.round(slump_mm)}mm 는 상세식 적용조건 ${R1.maxSlump_mm}mm 이하를 초과합니다. 상세식 대신 일반식 P = W·H (정수압)로 산정합니다.`,
    });
  }

  return {
    applicable: blocking.length === 0,
    detailedFormulaApplicable: blocking.length === 0 && fallback.length === 0,
    blocking,
    fallback,
    conditions: {
      minWallLongSide_m: R1.minWallLongSide_m,
      maxSlump_mm: R1.maxSlump_mm,
      maxPourRate_mph: R1.maxPourRate_mph,
      maxCompactionDepth_m: R1.maxCompactionDepth_m,
    },
    source: R1.source,
    verification: R1.verification,
  };
}

/** 공식 분기 — 벽체 상세식 (1.6-3) / (1.6-4) */
export function selectPressureFormula({ pourRate_mph, wallHeight_m }) {
  const slow = pourRate_mph <= R1.rateBranch_mph;
  const low = wallHeight_m < R1.heightBranch_m;
  return slow && low ? R1.formula163 : R1.formula164;
}

/**
 * 설계 측압 산정.
 *
 * @param {Object} p
 * @param {number} p.wallHeight_m    벽체 높이 H (= 1회 타설높이)
 * @param {number} p.pourRate_mph    타설속도 R (m/hr)
 * @param {number} p.temperature_C   콘크리트 온도 T (℃)
 * @param {string} [p.concreteType]  CONCRETE_TYPES 키
 * @param {string} [p.additive]      ADDITIVE_FACTORS 키
 * @param {number} [p.slump_mm]
 * @param {number} [p.wallLongSide_m]
 */
export function calculateLateralPressure({
  wallHeight_m,
  pourRate_mph,
  temperature_C,
  concreteType = 'normal',
  additive = 'none',
  slump_mm = 150,
  wallLongSide_m = 5.0,
}) {
  const concrete = CONCRETE_TYPES[concreteType] ?? CONCRETE_TYPES.normal;
  const W = concrete.unitWeight; // kN/m³
  const H = wallHeight_m;
  const R = pourRate_mph;
  const T = temperature_C;

  const gate = checkPressureApplicability({ wallLongSide_m, slump_mm, pourRate_mph: R });

  const cw = unitWeightFactor(W);
  const cc = ADDITIVE_FACTORS[additive] ?? ADDITIVE_FACTORS.none;

  const minimumPressure = R1.minimumFactor * cw.value; // 30·Cw
  const hydrostaticPressure = W * H; // W·H

  const inputs = {
    wallHeight_m: H,
    pourRate_mph: R,
    temperature_C: T,
    unitWeight_kNm3: W,
    concreteLabel: concrete.label,
    additiveLabel: cc.label,
    slump_mm,
    wallLongSide_m,
    Cw: cw.value,
    Cw_rule: cw.rule,
    Cc: cc.value,
  };

  // ── 적용범위 게이트 불통과 → 측압을 산정하지 않는다 ──────────
  if (!gate.applicable) {
    return {
      applicable: false,
      designPressure: null,
      formulaPressure: null,
      minimumPressure,
      hydrostaticPressure,
      governingCase: null,
      inputs,
      gate,
      warnings: [],
      blockingReasons: gate.blocking,
      sources: { formula: R1.source },
      verification: R1.verification,
    };
  }

  const warnings = [];

  // ── ① 공식값 P_f ────────────────────────────────────────────
  let formula;
  let formulaPressure;
  if (gate.detailedFormulaApplicable) {
    formula = selectPressureFormula({ pourRate_mph: R, wallHeight_m: H });
    formulaPressure = cw.value * cc.value * (formula.base + formula.numerator(R) / (T + 18));
  } else {
    // 슬럼프 초과 등 — 상세식 대신 일반식(정수압)
    formula = R1.formula161;
    formulaPressure = hydrostaticPressure;
    for (const f of gate.fallback) warnings.push({ level: 'warn', text: f.text, source: R1.source });
  }

  // ── ② 하한 → ③ 상한 순서로 적용 (방향 고정) ────────────────
  const afterMinimum = Math.max(formulaPressure, minimumPressure);
  const designPressure = Math.min(afterMinimum, hydrostaticPressure);

  const governingCase =
    designPressure === hydrostaticPressure && hydrostaticPressure < afterMinimum
      ? 'hydrostatic'
      : afterMinimum === minimumPressure && minimumPressure > formulaPressure
        ? 'minimum'
        : 'formula';

  const governingLabel = {
    formula: `공식 식(${formula.key})`,
    minimum: `하한 30·Cw`,
    hydrostatic: `정수압 상한 W·H`,
  }[governingCase];

  // 하한(30Cw)이 상한(W·H)보다 큰 구간 — 낮은 벽체에서 발생한다
  const capBelowMinimum = hydrostaticPressure < minimumPressure;
  if (capBelowMinimum) {
    warnings.push({
      level: 'info',
      text:
        `벽체 높이가 낮아 정수압 상한 ${hydrostaticPressure.toFixed(2)} kN/m² 가 하한 30·Cw = ${minimumPressure.toFixed(2)} kN/m² 보다 작습니다. ` +
        '측압은 정수압을 넘을 수 없으므로 상한을 최종 적용했습니다.',
      source: R1.source,
    });
  }

  return {
    applicable: true,
    /** 이후 모든 부재검토의 유일한 하중원 (kN/m²) */
    designPressure,
    formula: { key: formula.key, text: formula.text, condition: formula.condition },
    formulaPressure,
    minimumPressure,
    minimumFormula: `${R1.minimumFactor} × Cw`,
    hydrostaticPressure,
    hydrostaticFormula: 'W × H',
    afterMinimum,
    governingCase,
    governingLabel,
    capBelowMinimum,
    /** 참고값 — 부재검토에는 쓰지 않는다 */
    concreteHead_m: designPressure / W,
    concreteHeadMeta: CONCRETE_HEAD_META,
    distribution: PRESSURE_DISTRIBUTION,
    horizontalLoadNote: HORIZONTAL_LOAD_NOTE,
    inputs,
    gate,
    warnings,
    blockingReasons: [],
    sources: {
      formula: R1.source,
      Cw: UNIT_WEIGHT_FACTOR_META.source,
      Cc: ADDITIVE_FACTOR_META.source,
      unitWeight: 'KDS 21 50 00 1.6.2',
    },
    verification: R1.verification,
  };
}
