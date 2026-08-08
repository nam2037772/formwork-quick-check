/**
 * 콘크리트 측압 — 대표값 · 상하한 · 공식 분기 경계 고정
 *
 * 분석문서 §9 에서 지적한 샘플 오류를 코드가 반복하지 않는지 확인한다.
 *   ③ 정수압을 MAX 로 잡는 오류 (방향 반대)
 *   ④ 하한 30·Cw 미적용
 *   ⑤ H ≥ 4.2m 에서 식(1.6-3) 을 계속 쓰는 오류
 */
import { describe, it, expect } from 'vitest';
import {
  calculateLateralPressure,
  checkPressureApplicability,
  selectPressureFormula,
} from '../../src/wall/pressure.js';
import { unitWeightFactor, ADDITIVE_FACTORS, PRESSURE_RULES } from '../../src/wall/standards-wall.js';

const BASE = {
  wallHeight_m: 3.0,
  pourRate_mph: 1.0,
  temperature_C: 20,
  concreteType: 'normal',
  additive: 'none',
  slump_mm: 150,
  wallLongSide_m: 5.0,
};

describe('단위중량 계수 Cw — 표 1.6-1', () => {
  it('보통콘크리트 24 kN/m³ → 1.0', () => {
    expect(unitWeightFactor(24).value).toBe(1.0);
  });

  it('22.5 초과 24 이하 구간은 1.0 으로 평탄하다', () => {
    expect(unitWeightFactor(22.6).value).toBe(1.0);
    expect(unitWeightFactor(23.9).value).toBe(1.0);
  });

  it('22.5 이하 → 0.5×[1+(W/23)] , 하한 0.8', () => {
    expect(unitWeightFactor(20).value).toBeCloseTo(0.5 * (1 + 20 / 23), 10);
    expect(unitWeightFactor(17).value).toBeCloseTo(0.5 * (1 + 17 / 23), 10);
    // 아주 가벼운 콘크리트에서도 0.8 밑으로 내려가지 않는다
    expect(unitWeightFactor(5).value).toBe(0.8);
  });

  it('24 초과 → W/23', () => {
    expect(unitWeightFactor(25).value).toBeCloseTo(25 / 23, 10);
  });
});

describe('첨가물 계수 Cc — 표 1.6-2', () => {
  it('5개 구분이 1.0 / 1.2 / 1.4 로 정의되어 있다', () => {
    expect(ADDITIVE_FACTORS.none.value).toBe(1.0);
    expect(ADDITIVE_FACTORS.retarder.value).toBe(1.2);
    expect(ADDITIVE_FACTORS.blended.value).toBe(1.2);
    expect(ADDITIVE_FACTORS.retarderBlended.value).toBe(1.4);
    expect(ADDITIVE_FACTORS.highReplacement.value).toBe(1.4);
  });

  it('Cc 가 커지면 공식 측압도 비례해 커진다', () => {
    const a = calculateLateralPressure({ ...BASE, additive: 'none' });
    const b = calculateLateralPressure({ ...BASE, additive: 'highReplacement' });
    expect(b.formulaPressure).toBeCloseTo(a.formulaPressure * 1.4, 10);
  });
});

// ─────────────────────────────────────────────
describe('대표조건 측압 — 수기 검산값 고정', () => {
  const r = calculateLateralPressure(BASE);

  it('식(1.6-3) 이 적용된다 (R ≤ 2.1 이고 H < 4.2)', () => {
    expect(r.formula.key).toBe('1.6-3');
  });

  it('공식값 P_f = 1.0 × 1.0 × [7.2 + 790×1.0/(20+18)] = 27.9895 kN/m²', () => {
    expect(r.formulaPressure).toBeCloseTo(7.2 + 790 / 38, 10);
    expect(r.formulaPressure).toBeCloseTo(27.9895, 4);
  });

  it('하한 30·Cw = 30.0 / 상한 W·H = 72.0', () => {
    expect(r.minimumPressure).toBeCloseTo(30.0, 10);
    expect(r.hydrostaticPressure).toBeCloseTo(72.0, 10);
  });

  it('설계측압 P = 30.0 kN/m², 하한이 지배한다', () => {
    expect(r.designPressure).toBeCloseTo(30.0, 10);
    expect(r.governingCase).toBe('minimum');
  });

  it('콘크리트 헤드 H₁ = P/W = 1.25 m (참고값)', () => {
    expect(r.concreteHead_m).toBeCloseTo(1.25, 10);
  });
});

describe('최소 측압 (하한 30·Cw) 적용', () => {
  it('공식값이 30 미만이면 30·Cw 가 채택된다', () => {
    const r = calculateLateralPressure({ ...BASE, pourRate_mph: 0.5, temperature_C: 25 });
    expect(r.formulaPressure).toBeLessThan(30);
    expect(r.designPressure).toBeCloseTo(r.minimumPressure, 10);
    expect(r.governingCase).toBe('minimum');
  });

  it('경량콘크리트는 Cw 가 작아 하한도 함께 낮아진다', () => {
    const r = calculateLateralPressure({ ...BASE, concreteType: 'light2', pourRate_mph: 0.5 });
    const cw = unitWeightFactor(17).value;
    expect(r.minimumPressure).toBeCloseTo(30 * cw, 10);
    expect(r.minimumPressure).toBeLessThan(30);
  });

  it('공식값이 30 을 넘으면 하한이 지배하지 않는다', () => {
    const r = calculateLateralPressure({ ...BASE, pourRate_mph: 2.0, temperature_C: 15 });
    expect(r.formulaPressure).toBeGreaterThan(30);
    expect(r.governingCase).toBe('formula');
    expect(r.designPressure).toBeCloseTo(r.formulaPressure, 10);
  });
});

describe('정수압 상한 (W·H) — MAX 가 아니라 MIN 이다', () => {
  it('낮은 벽체에서는 정수압 상한이 설계측압을 결정한다', () => {
    const r = calculateLateralPressure({ ...BASE, wallHeight_m: 1.0 });
    expect(r.hydrostaticPressure).toBeCloseTo(24.0, 10);
    expect(r.designPressure).toBeCloseTo(24.0, 10);
    expect(r.governingCase).toBe('hydrostatic');
    expect(r.capBelowMinimum).toBe(true); // 하한 30 > 상한 24 인 구간
  });

  it('상한이 하한보다 작을 때 정수압을 최종 적용했음을 알린다', () => {
    const r = calculateLateralPressure({ ...BASE, wallHeight_m: 1.0 });
    expect(r.warnings.some((w) => w.text.includes('정수압'))).toBe(true);
  });

  it('어떤 조건에서도 설계측압은 정수압을 넘지 않는다 (샘플 B 의 MAX 방식 폐기)', () => {
    for (const H of [0.5, 1, 1.5, 2, 3, 4.2, 6, 10]) {
      for (const R of [0.5, 1, 2.1, 3, 4.5]) {
        const r = calculateLateralPressure({ ...BASE, wallHeight_m: H, pourRate_mph: R });
        expect(r.designPressure, `H=${H} R=${R}`).toBeLessThanOrEqual(r.hydrostaticPressure + 1e-9);
      }
    }
  });

  it('높은 벽체에서는 정수압이 커서 상한이 지배하지 않는다', () => {
    const r = calculateLateralPressure({ ...BASE, wallHeight_m: 6.0 });
    expect(r.governingCase).not.toBe('hydrostatic');
  });
});

// ─────────────────────────────────────────────
describe('상세식 분기 경계 — H = 4.2m / R = 2.1 m/hr', () => {
  const key = (over) => calculateLateralPressure({ ...BASE, ...over }).formula.key;

  it('R ≤ 2.1 이고 H < 4.2 → 식(1.6-3)', () => {
    expect(key({ pourRate_mph: 2.1, wallHeight_m: 4.19 })).toBe('1.6-3');
    expect(key({ pourRate_mph: 1.0, wallHeight_m: 4.199 })).toBe('1.6-3');
  });

  it('H = 4.2 (경계 포함) → 식(1.6-4)', () => {
    expect(key({ pourRate_mph: 2.1, wallHeight_m: 4.2 })).toBe('1.6-4');
    expect(key({ pourRate_mph: 1.0, wallHeight_m: 4.2 })).toBe('1.6-4');
  });

  it('R > 2.1 이면 높이와 무관하게 식(1.6-4)', () => {
    expect(key({ pourRate_mph: 2.11, wallHeight_m: 2.0 })).toBe('1.6-4');
    expect(key({ pourRate_mph: 4.5, wallHeight_m: 1.5 })).toBe('1.6-4');
  });

  it('selectPressureFormula 가 같은 분기를 준다', () => {
    expect(selectPressureFormula({ pourRate_mph: 2.1, wallHeight_m: 4.1 }).key).toBe('1.6-3');
    expect(selectPressureFormula({ pourRate_mph: 2.1, wallHeight_m: 4.2 }).key).toBe('1.6-4');
  });

  it('샘플 A′ 의 오류(H=6.0m 인데 식 1.6-3 사용)를 반복하지 않는다', () => {
    const r = calculateLateralPressure({ ...BASE, wallHeight_m: 6.0, pourRate_mph: 1.0, temperature_C: 25 });
    expect(r.formula.key).toBe('1.6-4');
    // 식(1.6-4) 값 = 1.0×1.0×[7.2 + (1160+240)/43] = 39.76 kN/m²
    expect(r.formulaPressure).toBeCloseTo(7.2 + (1160 + 240) / 43, 8);
    expect(r.formulaPressure).toBeGreaterThan(27.99); // 식(1.6-3) 오적용값보다 크다
  });
});

// ─────────────────────────────────────────────
describe('적용범위 게이트', () => {
  it('벽체 장변 2.0m 는 적용 가능, 1.99m 는 기둥 대상', () => {
    expect(checkPressureApplicability({ wallLongSide_m: 2.0, slump_mm: 150, pourRate_mph: 1 }).applicable).toBe(true);
    const ng = checkPressureApplicability({ wallLongSide_m: 1.99, slump_mm: 150, pourRate_mph: 1 });
    expect(ng.applicable).toBe(false);
    expect(ng.blocking[0].key).toBe('wallLongSide');
    expect(ng.blocking[0].action).toContain('기둥');
  });

  it('타설속도 4.5 는 적용 가능, 4.51 은 범위 밖', () => {
    expect(checkPressureApplicability({ wallLongSide_m: 5, slump_mm: 150, pourRate_mph: 4.5 }).applicable).toBe(true);
    expect(checkPressureApplicability({ wallLongSide_m: 5, slump_mm: 150, pourRate_mph: 4.51 }).applicable).toBe(false);
  });

  it('슬럼프 175 는 상세식 적용, 176 은 일반식(정수압)으로 대체', () => {
    expect(checkPressureApplicability({ wallLongSide_m: 5, slump_mm: 175, pourRate_mph: 1 }).detailedFormulaApplicable).toBe(true);
    const over = checkPressureApplicability({ wallLongSide_m: 5, slump_mm: 176, pourRate_mph: 1 });
    expect(over.applicable).toBe(true); // 검토는 계속한다
    expect(over.detailedFormulaApplicable).toBe(false);
  });

  it('게이트 불통과 시 측압 결과를 만들지 않는다 (숨기는 것이 아니라 미생성)', () => {
    const r = calculateLateralPressure({ ...BASE, pourRate_mph: 5.0 });
    expect(r.applicable).toBe(false);
    expect(r.designPressure).toBeNull();
    expect(r.governingCase).toBeNull();
    expect(r.blockingReasons.length).toBeGreaterThan(0);
  });

  it('슬럼프 초과는 일반식 P = W·H 로 대체하고 경고를 남긴다', () => {
    const r = calculateLateralPressure({ ...BASE, slump_mm: 180 });
    expect(r.applicable).toBe(true);
    expect(r.formula.key).toBe('1.6-1');
    expect(r.designPressure).toBeCloseTo(72.0, 10);
    expect(r.warnings.some((w) => w.text.includes('슬럼프'))).toBe(true);
  });

  it('적용범위 상수가 기준값 그대로다', () => {
    expect(PRESSURE_RULES.minWallLongSide_m).toBe(2.0);
    expect(PRESSURE_RULES.maxSlump_mm).toBe(175);
    expect(PRESSURE_RULES.maxPourRate_mph).toBe(4.5);
    expect(PRESSURE_RULES.rateBranch_mph).toBe(2.1); // 샘플의 "2 m/hr" 가 아니다
    expect(PRESSURE_RULES.heightBranch_m).toBe(4.2);
    expect(PRESSURE_RULES.minimumFactor).toBe(30);
  });
});

describe('측압은 수평하중 0.5 kN/m² 를 가산하지 않는다', () => {
  it('샘플 A/A′ 의 P + 0.5 처리를 따르지 않는다', () => {
    const r = calculateLateralPressure({ ...BASE, wallHeight_m: 6.0, temperature_C: 25 });
    expect(r.designPressure).toBeCloseTo(r.formulaPressure, 10);
    expect(r.horizontalLoadNote.applied).toBe(false);
    expect(r.horizontalLoadNote.value).toBe(0.5);
  });
});
