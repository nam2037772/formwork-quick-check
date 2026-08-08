/**
 * 수기 검산 대조 — 대표조건 하나를 손으로 계산한 값과 엔진 결과를 고정한다.
 *
 * 아래 숫자는 코드에서 가져온 것이 아니라 **손으로 먼저 계산한 값**이며,
 * 실행 로그는 `node verify-wall.mjs` 로 확인할 수 있다.
 *
 * ── 대표조건 ─────────────────────────────────────────────
 *   벽체 H = 3.0 m, 두께 300mm, 장변 5.0 m
 *   R = 1.0 m/hr, T = 20 ℃, 보통콘크리트 W = 24 kN/m³
 *   유로폼 600×1200 (면판 합판 12mm, 리브 @290)
 *   띠장 강관 Φ48.6×2.4 2본 @600, 폼타이 관통형 Φ16 @600, B급
 *
 * ── 수기 계산 ────────────────────────────────────────────
 *   ① 측압
 *      Cw = 1.0 (22.5 < 24 ≤ 24),  Cc = 1.0
 *      P_f = 1.0×1.0×[7.2 + 790×1.0/(20+18)] = 7.2 + 20.78947 = 27.98947 kN/m²
 *      하한 30·Cw = 30.0 ,  상한 W·H = 24×3.0 = 72.0
 *      P = min(max(27.98947, 30.0), 72.0) = 30.0 kN/m²   ← 하한 지배
 *      H₁ = 30.0/24 = 1.25 m
 *
 *   ② 띠장 선하중 (부담폭 = 띠장 수직간격 600mm = 0.6m)
 *      w_total = 30.0 × 0.6 = 18.0 N/mm
 *      2본 균등분담 → w = 18.0/2 = 9.0 N/mm
 *
 *   ③ 띠장 모멘트 (지간 = 폼타이 수평간격 600mm, 단순보)
 *      M = wL²/8 = 9.0 × 600²/8 = 9.0 × 45,000 = 405,000 N·mm
 *      V = wL/2 = 9.0 × 300 = 2,700 N
 *      Φ48.6×2.4 : d = 43.8
 *        A = π/4(48.6² − 43.8²) = π/4 × 443.52 = 348.33 mm²
 *        I = π/64(48.6⁴ − 43.8⁴) = 93,189.6 mm⁴
 *        Z = I/(D/2) = 93,189.6/24.3 = 3,835.0 mm³
 *      fb = 405,000 / 3,835.0 = 105.61 MPa
 *      fs = 2.0 × 2,700 / 348.33 = 15.50 MPa
 *      δ  = 5×9.0×600⁴/(384×210,000×93,189.6) = 0.776 mm   (E: KDS 14 30 05 표 3.3-6)
 *      허용처짐(B급) = min(600/270, 6) = 2.222 mm
 *
 *   ④ 폼타이 부담면적
 *      A_t = 0.6 m × 0.6 m = 0.36 m²
 *
 *   ⑤ 폼타이 작용력
 *      Ft = 30.0 × 0.36 = 10.8 kN = 10,800 N
 *      허용 = 72.0 kN ÷ 2.0 = 36.0 kN  →  사용률 30.0%
 * ─────────────────────────────────────────────────────────
 */
import { describe, it, expect } from 'vitest';
import { reviewWall } from '../../src/wall/engine-wall.js';

const REPRESENTATIVE = {
  wallHeight_m: 3.0,
  wallThickness_mm: 300,
  wallLongSide_m: 5.0,
  pourRate_mph: 1.0,
  temperature_C: 20,
  concreteType: 'normal',
  additive: 'none',
  slump_mm: 150,
  panelKey: 'generic-600x1200',
  waleSpacing_mm: 600,
  tieSpacingH_mm: 600,
  tieType: 'through16',
  grade: 'B',
};

const r = reviewWall(REPRESENTATIVE);

describe('수기 검산 ① 측압', () => {
  it('P_f = 27.98947 kN/m²', () => {
    expect(r.pressure.formulaPressure).toBeCloseTo(27.98947, 4);
  });
  it('하한 30.0 / 상한 72.0 kN/m²', () => {
    expect(r.pressure.minimumPressure).toBeCloseTo(30.0, 6);
    expect(r.pressure.hydrostaticPressure).toBeCloseTo(72.0, 6);
  });
  it('설계측압 P = 30.0 kN/m² (하한 지배)', () => {
    expect(r.pressure.designPressure).toBeCloseTo(30.0, 6);
    expect(r.pressure.governingCase).toBe('minimum');
  });
  it('콘크리트 헤드 H₁ = 1.25 m', () => {
    expect(r.pressure.concreteHead_m).toBeCloseTo(1.25, 6);
  });
});

describe('수기 검산 ② 띠장 선하중', () => {
  const w = r.members.wale;
  it('총 선하중 18.0 N/mm', () => {
    expect(w.totalLineLoad_Nmm).toBeCloseTo(18.0, 6);
  });
  it('2본 분담 후 1본당 9.0 N/mm', () => {
    expect(w.lineLoad_Nmm).toBeCloseTo(9.0, 6);
  });
});

describe('수기 검산 ③ 띠장 모멘트·응력·처짐', () => {
  const w = r.members.wale;
  it('단면성능 A=348.33 / Z=3,835.0 / I=93,189.6', () => {
    expect(w.section.A).toBeCloseTo(348.33, 1);
    expect(w.section.Z).toBeCloseTo(3835.0, 0);
    expect(w.section.I).toBeCloseTo(93189.6, 0);
  });
  it('M = 405,000 N·mm', () => {
    expect(w.M).toBeCloseTo(405000, 3);
  });
  it('V = 2,700 N', () => {
    expect(w.V).toBeCloseTo(2700, 3);
  });
  it('fb = 105.61 MPa', () => {
    expect(w.bending.actual).toBeCloseTo(105.61, 1);
  });
  it('fs = 15.50 MPa (원형강관 k=2.0)', () => {
    expect(w.shear.actual).toBeCloseTo(15.50, 1);
  });
  it('δ = 0.776 mm , 허용 2.222 mm', () => {
    expect(w.delta).toBeCloseTo(0.776, 3);
    expect(w.deflection.allowable).toBeCloseTo(2.2222, 3);
  });
});

describe('수기 검산 ④ 폼타이 부담면적', () => {
  it('A_t = 0.36 m²', () => {
    expect(r.members.formTie.tributaryArea_m2).toBeCloseTo(0.36, 6);
  });
});

describe('수기 검산 ⑤ 폼타이 작용력', () => {
  const t = r.members.formTie;
  it('Ft = 10.8 kN = 10,800 N', () => {
    expect(t.tension_kN).toBeCloseTo(10.8, 6);
    expect(t.tension_N).toBeCloseTo(10800, 3);
  });
  it('허용 36.0 kN (72.0 ÷ 2.0), 사용률 30.0%', () => {
    expect(t.allowable_kN).toBeCloseTo(36.0, 6);
    expect(t.utilization).toBeCloseTo(0.3, 6);
  });
});

describe('수기 검산 ⑥ 유로폼 면판 (참고 — 리브 @290)', () => {
  const f = r.members.panelFace;
  it('w = 30.0 N/mm , M = 315,375 N·mm , fb = 13.14 MPa', () => {
    expect(f.lineLoad_Nmm).toBeCloseTo(30.0, 6);
    expect(f.M).toBeCloseTo(315375, 3);
    expect(f.bending.actual).toBeCloseTo(13.14, 2);
  });
  it('δ = 1.744 mm > 허용 1.074 mm → 처짐 지배 부적정', () => {
    expect(f.delta).toBeCloseTo(1.744, 3);
    expect(f.deflection.allowable).toBeCloseTo(1.0741, 3);
    expect(f.status).toBe('FAIL');
  });
});
