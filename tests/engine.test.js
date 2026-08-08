import { describe, it, expect } from 'vitest';
import {
  calculateVerticalLoad,
  allowableDeflection,
  checkPlywood,
  checkJoist,
  checkBearer,
  checkPipeSupport,
  checkLateralTies,
  checkScope,
  calculateAllowableSpacing,
  review,
  buildRecommendations,
} from '../src/engine.js';
import { PIPE_SUPPORT, allowableCompression_kN, LATERAL_TIE_RULE } from '../src/standards.js';

const DEFAULT_INPUT = {
  slabThickness_mm: 150,
  supportHeight_mm: 3200,
  plywoodThickness_mm: 12,
  joistSection: '84x84',
  joistSpacing_mm: 300,
  bearerSection: '84x84',
  bearerSpacing_mm: 600,
  supportSpacing_mm: 900,
};

// ─────────────────────────────────────────────
// STEP 1. 연직하중  [KDS 21 50 00 1.6.2]
// ─────────────────────────────────────────────
describe('연직하중 계산', () => {
  it('보통콘크리트 슬래브 150mm: D = 24×0.15 + 0.4 = 4.0 kN/m²', () => {
    const r = calculateVerticalLoad({ slabThickness_mm: 150 });
    expect(r.concreteLoad).toBeCloseTo(3.6, 6);
    expect(r.formworkLoad).toBe(0.4);
    expect(r.deadLoad).toBeCloseTo(4.0, 6);
  });

  it('경량콘크리트 단위중량이 반영된다 (제1종 20, 제2종 17 kN/m³)', () => {
    expect(calculateVerticalLoad({ slabThickness_mm: 200, concreteType: 'light1' }).concreteLoad).toBeCloseTo(4.0, 6);
    expect(calculateVerticalLoad({ slabThickness_mm: 200, concreteType: 'light2' }).concreteLoad).toBeCloseTo(3.4, 6);
  });

  it('거푸집 자중은 0.4 kN/m² 미만으로 내려갈 수 없다', () => {
    const r = calculateVerticalLoad({ slabThickness_mm: 150, formworkSelfWeight_kNm2: 0.1 });
    expect(r.formworkLoad).toBe(0.4);
  });

  describe('작업하중 구간 — 타설높이 기준 (펌프카/충격 구분 아님)', () => {
    it('타설높이 < 0.5m → 2.5 kN/m²', () => {
      expect(calculateVerticalLoad({ slabThickness_mm: 150 }).workLoad).toBe(2.5);
      expect(calculateVerticalLoad({ slabThickness_mm: 499 }).workLoad).toBe(2.5);
    });
    it('0.5m ≤ 타설높이 < 1.0m → 3.5 kN/m²', () => {
      expect(calculateVerticalLoad({ slabThickness_mm: 500 }).workLoad).toBe(3.5);
      expect(calculateVerticalLoad({ slabThickness_mm: 999 }).workLoad).toBe(3.5);
    });
    it('타설높이 ≥ 1.0m → 5.0 kN/m²', () => {
      expect(calculateVerticalLoad({ slabThickness_mm: 1000 }).workLoad).toBe(5.0);
    });
    it('타설높이를 별도로 지정하면 슬래브 두께 대신 그 값을 쓴다', () => {
      const r = calculateVerticalLoad({ slabThickness_mm: 150, pourHeight_m: 1.2 });
      expect(r.workLoad).toBe(5.0);
      expect(r.concreteLoad).toBeCloseTo(3.6, 6); // 자중은 슬래브 두께 기준 유지
    });
  });

  describe('연직하중 최소값 5.0 kN/m²', () => {
    it('D+Lc 가 5.0 미만이면 5.0으로 올린다', () => {
      // 슬래브 30mm: D = 0.72+0.4 = 1.12, Lc = 2.5 → 3.62 < 5.0
      const r = calculateVerticalLoad({ slabThickness_mm: 30 });
      expect(r.sum).toBeCloseTo(3.62, 6);
      expect(r.designLoad).toBe(5.0);
      expect(r.minGoverns).toBe(true);
    });
    it('D+Lc 가 5.0 이상이면 그대로 쓴다', () => {
      const r = calculateVerticalLoad({ slabThickness_mm: 150 });
      expect(r.sum).toBeCloseTo(6.5, 6);
      expect(r.designLoad).toBeCloseTo(6.5, 6);
      expect(r.minGoverns).toBe(false);
    });
  });

  it('하중조합은 CASE 1, 허용응력 증가계수 1.00 (1.33 아님)', () => {
    const r = calculateVerticalLoad({ slabThickness_mm: 150 });
    expect(r.combination.factor).toBe(1.0);
    expect(r.combination.source).toBe('KDS 21 10 00 3.3.1');
  });
});

// ─────────────────────────────────────────────
// 허용처짐  [KDS 21 50 00 표 1.9-1]
// ─────────────────────────────────────────────
describe('허용처짐', () => {
  it('상대변형과 절대변형 중 작은 값을 쓴다', () => {
    expect(allowableDeflection(300, 'B').value).toBeCloseTo(300 / 270, 6); // 1.111mm
    expect(allowableDeflection(3000, 'B').value).toBe(6); // 절대변형 지배
  });
  it('A급 절대변형은 3mm (구자료 6mm 아님)', () => {
    expect(allowableDeflection(5000, 'A').value).toBe(3);
    expect(allowableDeflection(5000, 'C').value).toBe(13);
  });
  it('등급별 상대변형 비 A=360, B=270, C=180', () => {
    expect(allowableDeflection(1800, 'A').relative).toBeCloseTo(5, 6);
    expect(allowableDeflection(1800, 'B').relative).toBeCloseTo(6.667, 3);
    expect(allowableDeflection(1800, 'C').relative).toBeCloseTo(10, 6);
  });
});

// ─────────────────────────────────────────────
// STEP 2. 합판
// ─────────────────────────────────────────────
describe('합판 검토', () => {
  const p = 6.5; // 슬래브 150mm 기준 설계 연직하중

  it('휨: 단위폭 1m, 12mm, 장선간격 300mm → fb = 3.05 MPa ≤ 16.8', () => {
    const r = checkPlywood({ designLoad_kNm2: p, joistSpacing_mm: 300 });
    // w = 6.5 N/mm, M = wL²/8 = 73,125 N·mm, Z = 1000×12²/6 = 24,000 mm³
    expect(r.M).toBeCloseTo(73125, 3);
    expect(r.section.Z).toBeCloseTo(24000, 6);
    expect(r.bending.actual).toBeCloseTo(3.047, 3);
    expect(r.bending.allowable).toBe(16.8);
    expect(r.bending.status).toBe('PASS');
  });

  it('전단: k=1.5, fs = 1.5·V/A ≤ 0.63 MPa', () => {
    const r = checkPlywood({ designLoad_kNm2: p, joistSpacing_mm: 300 });
    expect(r.V).toBeCloseTo(975, 6); // wL/2
    expect(r.shear.actual).toBeCloseTo((1.5 * 975) / 12000, 6);
    expect(r.shear.allowable).toBe(0.63);
  });

  it('처짐: δ = 5wL⁴/(384EI)', () => {
    const r = checkPlywood({ designLoad_kNm2: p, joistSpacing_mm: 300 });
    const I = (1000 * 12 ** 3) / 12;
    expect(r.delta).toBeCloseTo((5 * 6.5 * 300 ** 4) / (384 * 11000 * I), 6);
    expect(r.deflection.allowable).toBeCloseTo(300 / 270, 6);
  });

  it('허용 최대 장선간격을 산출하고, 그 지간에서는 응력비가 1.0에 수렴한다', () => {
    const r = checkPlywood({ designLoad_kNm2: p, joistSpacing_mm: 300 });
    expect(r.allowableSpacing_mm).toBeGreaterThan(300);
    const atLimit = checkPlywood({ designLoad_kNm2: p, joistSpacing_mm: r.allowableSpacing_mm });
    expect(atLimit.utilization).toBeLessThanOrEqual(1.0);
    expect(atLimit.utilization).toBeGreaterThan(0.99);
    expect(r.governingCheck).toBe('deflection'); // 얇은 합판은 처짐 지배
  });

  it('장선간격이 허용치를 넘으면 FAIL', () => {
    const r = checkPlywood({ designLoad_kNm2: p, joistSpacing_mm: 600 });
    expect(r.status).toBe('FAIL');
    expect(r.utilization).toBeGreaterThan(1);
  });

  it('합판이 두꺼울수록 허용 장선간격이 커진다', () => {
    const a = checkPlywood({ designLoad_kNm2: p, joistSpacing_mm: 300, thickness_mm: 12 });
    const b = checkPlywood({ designLoad_kNm2: p, joistSpacing_mm: 300, thickness_mm: 18 });
    expect(b.allowableSpacing_mm).toBeGreaterThan(a.allowableSpacing_mm);
  });
});

// ─────────────────────────────────────────────
// STEP 3. 장선
// ─────────────────────────────────────────────
describe('장선 검토', () => {
  const p = 6.5;

  it('선하중 w = p × 장선간격 (부담폭)', () => {
    const r = checkJoist({ designLoad_kNm2: p, joistSpacing_mm: 300, bearerSpacing_mm: 600 });
    expect(r.lineLoad_Nmm).toBeCloseTo(1.95, 6);
    expect(r.tributaryWidth_mm).toBe(300);
  });

  it('미송 84×84 단면성능이 KDS 표 2.3-1과 일치 (Z=98.8×10³, I=414.9×10⁴, fb=10.6)', () => {
    const r = checkJoist({ designLoad_kNm2: p, joistSpacing_mm: 300, bearerSpacing_mm: 600 });
    expect(r.section.Z).toBeCloseTo(98.8e3, 3);
    expect(r.section.I).toBeCloseTo(414.9e4, 3);
    expect(r.section.fb).toBe(10.6);
    expect(r.section.fs).toBe(0.78);
    expect(r.section.A).toBe(7056);
  });

  it('단순보로 계산한다 (연속보 완화 금지) — M = wL²/8', () => {
    const r = checkJoist({ designLoad_kNm2: p, joistSpacing_mm: 300, bearerSpacing_mm: 600 });
    expect(r.M).toBeCloseTo((1.95 * 600 ** 2) / 8, 3);
    expect(r.model).toBe('등분포하중 단순보');
  });

  it('기본 배치(장선 300 / 멍에 600)는 여유있게 만족', () => {
    const r = checkJoist({ designLoad_kNm2: p, joistSpacing_mm: 300, bearerSpacing_mm: 600 });
    expect(r.status).toBe('PASS');
    expect(r.utilization).toBeLessThan(0.2);
  });

  it('단면이 작을수록 허용 멍에간격이 작아진다', () => {
    const big = checkJoist({ designLoad_kNm2: p, joistSpacing_mm: 300, bearerSpacing_mm: 600, sectionKey: '105x105' });
    const small = checkJoist({ designLoad_kNm2: p, joistSpacing_mm: 300, bearerSpacing_mm: 600, sectionKey: '45x45' });
    expect(big.allowableSpacing_mm).toBeGreaterThan(small.allowableSpacing_mm);
  });
});

// ─────────────────────────────────────────────
// STEP 4. 멍에
// ─────────────────────────────────────────────
describe('멍에 검토', () => {
  const p = 6.5;

  it('선하중 w = p × 멍에간격', () => {
    const r = checkBearer({ designLoad_kNm2: p, bearerSpacing_mm: 600, joistSpacing_mm: 300, supportSpacing_mm: 900 });
    expect(r.lineLoad_Nmm).toBeCloseTo(3.9, 6);
  });

  it('장선 집중하중을 등분포로 환산한다 (절차서 §3.3) — M = wL²/8', () => {
    const r = checkBearer({ designLoad_kNm2: p, bearerSpacing_mm: 600, joistSpacing_mm: 300, supportSpacing_mm: 900 });
    expect(r.joistCount).toBe(2); // 지간 내부에 놓이는 장선 개수 (동바리 위 장선 제외)
    expect(r.model).toBe('집중하중 포락모델 (위상 고려)');
    expect(r.M).toBeGreaterThan((3.9 * 900 ** 2) / 8);
  });

  /**
   * ⚠ 아래 두 케이스는 s = L/2 와 s = L/3 만 확인한다.
   *    "항상 안전측"이 아니라 **s ≤ L/2 구간에서만** 안전측이며,
   *    s > L/2 에서는 등분포 환산이 위험측이다.
   *    → 전체 감사와 위험측 구간 고정은 tests/bearer-load-model.test.js 참조
   */
  describe('등분포 환산의 보수성 — 장선간격 ≤ 멍에지간/2 구간에 한함', () => {
    // 지간 내부 장선 n개, 각 장선이 부담하는 집중하중 P = w × 장선간격
    const w = 3.9; // N/mm
    const I = 414.9e4;
    const E = 11000;

    it('장선 1개(중앙 재하, L=2s): 휨은 동일, 전단·처짐은 등분포가 크다', () => {
      const L = 600;
      const P = w * 300;
      expect((w * L ** 2) / 8).toBeCloseTo((P * L) / 4, 6); // 휨 동일
      expect((w * L) / 2).toBeGreaterThan(P / 2); // 전단
      expect((5 * w * L ** 4) / (384 * E * I)).toBeGreaterThan((P * L ** 3) / (48 * E * I)); // 처짐
    });

    it('장선 2개(3등분점, L=3s): 등분포 M = wL²/8 > 집중하중 M = wL²/9', () => {
      const L = 900;
      const a = L / 3;
      const P = w * 300;
      expect((w * L ** 2) / 8).toBeGreaterThan(P * a);
    });
  });

  it('허용 동바리간격 이하의 모든 지간은 만족한다', () => {
    const r = checkBearer({ designLoad_kNm2: p, bearerSpacing_mm: 600, joistSpacing_mm: 300, supportSpacing_mm: 900 });
    for (let s = 100; s <= r.allowableSpacing_mm; s += 25) {
      const t = checkBearer({ designLoad_kNm2: p, bearerSpacing_mm: 600, joistSpacing_mm: 300, supportSpacing_mm: s });
      expect(t.utilization).toBeLessThanOrEqual(1.0);
    }
  });

  it('동바리간격이 과대하면 FAIL 하고 개선 간격을 제시한다', () => {
    const r = checkBearer({ designLoad_kNm2: p, bearerSpacing_mm: 600, joistSpacing_mm: 300, supportSpacing_mm: 2000 });
    expect(r.status).toBe('FAIL');
    expect(r.recommendedSpacing_mm).toBeLessThanOrEqual(r.allowableSpacing_mm);
    expect(r.recommendedSpacing_mm % 50).toBe(0);
  });
});

// ─────────────────────────────────────────────
// STEP 5. 파이프서포트
// ─────────────────────────────────────────────
describe('파이프서포트 검토', () => {
  const p = 6.5;

  it('부담면적 = 동바리간격 × 멍에간격', () => {
    const r = checkPipeSupport({ designLoad_kNm2: p, supportSpacing_mm: 900, bearerSpacing_mm: 600 });
    expect(r.tributaryArea_m2).toBeCloseTo(0.54, 6);
  });

  it('축력 N = p × 부담면적', () => {
    const r = checkPipeSupport({ designLoad_kNm2: p, supportSpacing_mm: 900, bearerSpacing_mm: 600 });
    expect(r.axialLoad_kN).toBeCloseTo(3.51, 6);
  });

  it('허용압축력 = 압축성능 40kN ÷ 안전율 3.0 (13.33 하드코딩 아님)', () => {
    const r = checkPipeSupport({ designLoad_kNm2: p, supportSpacing_mm: 900, bearerSpacing_mm: 600 });
    expect(r.compressionCapacity_kN).toBe(40);
    expect(r.safetyFactor).toBe(3.0);
    expect(r.allowable_kN).toBeCloseTo(40 / 3, 9);
    expect(r.verification.allowable).toBe('derived');
  });

  it('안전율을 바꾸면 허용압축력이 따라 바뀐다 (파생값 검증)', () => {
    const r = checkPipeSupport({ designLoad_kNm2: p, supportSpacing_mm: 900, bearerSpacing_mm: 600, safetyFactor: 2.5 });
    expect(r.allowable_kN).toBeCloseTo(16, 9);
    expect(allowableCompression_kN(PIPE_SUPPORT.compressionCapacity_kN, 2.5)).toBeCloseTo(16, 9);
  });

  it('축력이 허용압축력을 넘으면 FAIL', () => {
    const r = checkPipeSupport({ designLoad_kNm2: p, supportSpacing_mm: 2500, bearerSpacing_mm: 1500 });
    expect(r.axialLoad_kN).toBeCloseTo(6.5 * 3.75, 6);
    expect(r.status).toBe('FAIL');
  });

  it('허용 최대 동바리간격 = 허용압축력 ÷ (p × 멍에간격)', () => {
    const r = checkPipeSupport({ designLoad_kNm2: p, supportSpacing_mm: 900, bearerSpacing_mm: 600 });
    expect(r.allowableSpacing_mm).toBeCloseTo((40 / 3 / (6.5 * 0.6)) * 1000, 3);
  });
});

// ─────────────────────────────────────────────
// STEP 6. 수평연결재 (설치기준)
// ─────────────────────────────────────────────
describe('수평연결재 설치기준 판정', () => {
  it('3,500mm 이하이면 설치 대상 아님', () => {
    const r = checkLateralTies({ supportHeight_mm: 3200 });
    expect(r.required).toBe(false);
    expect(r.status).toBe('NOT_REQUIRED');
    expect(r.tierCount).toBe(0);
  });

  it('3,500mm 이상이면 설치 대상 (안전측 기준인 KCS 적용)', () => {
    expect(checkLateralTies({ supportHeight_mm: 3500 }).required).toBe(true);
    expect(checkLateralTies({ supportHeight_mm: 3501 }).required).toBe(true);
    expect(checkLateralTies({ supportHeight_mm: 3700 }).required).toBe(true);
    expect(LATERAL_TIE_RULE.thresholdHeight_mm).toBe(3500);
  });

  it('설치높이 3,700mm → 2m 이내 간격, 2개 방향, 최소 1단', () => {
    const r = checkLateralTies({ supportHeight_mm: 3700 });
    expect(r.tierCount).toBe(1);
    expect(r.actualTierSpacing_mm).toBeCloseTo(1850, 6);
    expect(r.actualTierSpacing_mm).toBeLessThanOrEqual(r.maxTierSpacing_mm);
    expect(r.directions).toBe(2);
  });

  it('높이가 커지면 단수가 늘고 단 간격은 항상 2m 이내', () => {
    for (const h of [3501, 4000, 4500, 5000, 5500, 6000]) {
      const r = checkLateralTies({ supportHeight_mm: h });
      expect(r.actualTierSpacing_mm).toBeLessThanOrEqual(2000 + 1e-9);
    }
    expect(checkLateralTies({ supportHeight_mm: 6000 }).tierCount).toBe(2);
  });

  it('전용철물 결속 요구사항과 근거조항을 함께 제공한다', () => {
    const r = checkLateralTies({ supportHeight_mm: 3700 });
    expect(r.requirements.some((t) => t.includes('전용 클램프'))).toBe(true);
    expect(r.requirements.some((t) => t.includes('2개 방향'))).toBe(true);
    expect(r.sources.some((s) => s.includes('KCS 14 20 12'))).toBe(true);
    expect(r.sources.some((s) => s.includes('제332조의2'))).toBe(true);
  });

  it('구조강도 검토와 분리된 항목으로 표시된다', () => {
    expect(checkLateralTies({ supportHeight_mm: 3700 }).kind).toBe('installation');
  });
});

// ─────────────────────────────────────────────
// 적용범위
// ─────────────────────────────────────────────
describe('적용범위 경고', () => {
  it('5m 미만은 범위 내 (4m 이하)', () => {
    expect(checkScope({ supportHeight_mm: 3900, slabThickness_mm: 150 }).withinScope).toBe(true);
  });
  it('4m 초과는 시스템동바리 사용 의무 경고', () => {
    const s = checkScope({ supportHeight_mm: 4001, slabThickness_mm: 150 });
    expect(s.withinScope).toBe(false);
    expect(s.warnings[0].title).toContain('시스템동바리');
  });
  it('슬래브 1m 초과는 시스템동바리 사용 의무 경고', () => {
    const s = checkScope({ supportHeight_mm: 3200, slabThickness_mm: 1001 });
    expect(s.withinScope).toBe(false);
    expect(s.warnings[0].title).toContain('시스템동바리');
  });
  it('5m 이상은 3차원 해석 필요 경고 (KDS 21 50 00 1.10(1)) - 4m 초과 룰에 의해 시스템동바리 경고가 우선 표시됨', () => {
    const s = checkScope({ supportHeight_mm: 5000, slabThickness_mm: 150 });
    expect(s.withinScope).toBe(false);
    expect(s.warnings[0].title).toContain('시스템동바리');
  });
  it('6m 초과는 시스템동바리 경고 표시 (우선 순위)', () => {
    const s = checkScope({ supportHeight_mm: 6500, slabThickness_mm: 150 });
    expect(s.warnings[0].title).toContain('시스템동바리');
  });
});

// ─────────────────────────────────────────────
// 허용간격 역산 유틸
// ─────────────────────────────────────────────
describe('calculateAllowableSpacing', () => {
  it('첫 초과 지점을 찾는다 (단조 증가 함수)', () => {
    const f = (x) => ({ utilization: x / 1000 });
    expect(calculateAllowableSpacing(f)).toBeCloseTo(1000, 1);
  });
  it('시작점부터 초과면 0을 반환', () => {
    expect(calculateAllowableSpacing(() => ({ utilization: 5 }))).toBe(0);
  });
  it('끝까지 만족하면 상한을 반환', () => {
    expect(calculateAllowableSpacing(() => ({ utilization: 0.1 }), { hi: 4000 })).toBe(4000);
  });
});

// ─────────────────────────────────────────────
// 전체 통합 — PASS / FAIL 판정
// ─────────────────────────────────────────────
describe('전체 검토 (review)', () => {
  it('기본 현장 프리셋은 적정 판정', () => {
    const r = review(DEFAULT_INPUT);
    expect(r.load.designLoad).toBeCloseTo(6.5, 6);
    expect(r.strength.status).toBe('PASS');
    expect(r.lateralTie.required).toBe(false);
    expect(r.overall).toBe('PASS');
  });

  it('하중이 하나의 값(p)에서 전 부재로 전달된다 (추적성)', () => {
    const r = review(DEFAULT_INPUT);
    const p = r.load.designLoad;
    expect(r.members.plywood.lineLoad_Nmm).toBeCloseTo(p * 1.0, 9);
    expect(r.members.joist.lineLoad_Nmm).toBeCloseTo(p * 0.3, 9);
    expect(r.members.bearer.lineLoad_Nmm).toBeCloseTo(p * 0.6, 9);
    expect(r.members.pipeSupport.axialLoad_kN).toBeCloseTo(p * 0.9 * 0.6, 9);
  });

  it('동바리 직각방향 간격은 멍에간격과 같다', () => {
    const r = review(DEFAULT_INPUT);
    expect(r.layout.supportSpacingY_mm).toBe(DEFAULT_INPUT.bearerSpacing_mm);
    expect(r.members.pipeSupport.tributaryArea_m2).toBeCloseTo(0.9 * 0.6, 9);
  });

  it('부재 하나가 FAIL 이면 종합판정도 부적정', () => {
    const r = review({ ...DEFAULT_INPUT, joistSpacing_mm: 600 });
    expect(r.members.plywood.status).toBe('FAIL');
    expect(r.overall).toBe('FAIL');
    const rec = buildRecommendations(r);
    expect(rec[0].member).toBe('plywood');
    expect(rec[0].action).toContain('장선간격');
  });

  it('구조강도 PASS 이더라도 3.5m 이상이면 수평연결재가 별도로 표시된다', () => {
    const r = review({ ...DEFAULT_INPUT, supportHeight_mm: 3700 });
    expect(r.strength.status).toBe('PASS'); // 구조강도는 적정
    expect(r.installation.status).toBe('ACTION_REQUIRED'); // 설치기준은 조치 필요
    expect(r.lateralTie.required).toBe(true);
    expect(r.overall).toBe('WARN');
    expect(r.overallReason).toContain('수평연결재');
    // 하나의 숫자로 합쳐지지 않는다
    expect(r.strength.maxUtilization).toBeLessThan(1);
  });

  it('수평연결재 필요 여부는 동바리 축력 응력비에 영향을 주지 않는다', () => {
    const low = review({ ...DEFAULT_INPUT, supportHeight_mm: 3200 });
    const high = review({ ...DEFAULT_INPUT, supportHeight_mm: 3700 });
    expect(high.members.pipeSupport.utilization).toBeCloseTo(low.members.pipeSupport.utilization, 12);
  });

  it('4m 초과(4001mm)이면 시스템동바리 사용 의무 경고와 함께 부적정으로 처리한다', () => {
    const r = review({ ...DEFAULT_INPUT, supportHeight_mm: 4001 });
    expect(r.scope.withinScope).toBe(false);
    expect(r.overall).toBe('FAIL');
    expect(r.overallReason).toContain('적용한계');
    expect(r.overallReason).toContain('시스템동바리');
    // STEP 6(수평연결재)은 아예 실행되지 않는다 — 결과 자체가 없다
    expect(r.lateralTie).toBeNull();
  });

  describe('경계조건 집중 테스트', () => {
    it('3499 / 3500 / 3501 (수평연결재)', () => {
      expect(checkLateralTies({ supportHeight_mm: 3499 }).required).toBe(false);
      expect(checkLateralTies({ supportHeight_mm: 3500 }).required).toBe(true);
      expect(checkLateralTies({ supportHeight_mm: 3501 }).required).toBe(true);
    });

    it('3999 / 4000 / 4001 (시스템동바리 전환 - 4m)', () => {
      expect(checkScope({ supportHeight_mm: 3999, slabThickness_mm: 150 }).withinScope).toBe(true);
      expect(checkScope({ supportHeight_mm: 4000, slabThickness_mm: 150 }).withinScope).toBe(true);
      expect(checkScope({ supportHeight_mm: 4001, slabThickness_mm: 150 }).withinScope).toBe(false);
    });

    it('4999 / 5000 / 5001 (3차원 해석 - 5m, 시스템동바리 조건으로 이미 차단됨)', () => {
      expect(checkScope({ supportHeight_mm: 4999, slabThickness_mm: 150 }).withinScope).toBe(false);
      expect(checkScope({ supportHeight_mm: 5000, slabThickness_mm: 150 }).withinScope).toBe(false);
      expect(checkScope({ supportHeight_mm: 5001, slabThickness_mm: 150 }).withinScope).toBe(false);
    });

    it('1000 / 1001 (시스템동바리 전환 - 슬래브 두께 1m)', () => {
      expect(checkScope({ supportHeight_mm: 3000, slabThickness_mm: 1000 }).withinScope).toBe(true);
      expect(checkScope({ supportHeight_mm: 3000, slabThickness_mm: 1001 }).withinScope).toBe(false);
    });
  });

  it('두꺼운 슬래브 + 넓은 간격은 부적정, 개선안을 제시한다', () => {
    const r = review({
      ...DEFAULT_INPUT,
      slabThickness_mm: 400,
      joistSpacing_mm: 450,
      bearerSpacing_mm: 1200,
      supportSpacing_mm: 1500,
    });
    expect(r.overall).toBe('FAIL');
    const rec = buildRecommendations(r);
    expect(rec.length).toBeGreaterThan(0);
    for (const item of rec) {
      if (item.member === 'lateralTie') continue;
      expect(item.recommended).toBeLessThanOrEqual(Math.max(50, item.allowable));
    }
  });

  it('표면등급 A는 B보다 허용 장선간격이 작다', () => {
    const a = review({ ...DEFAULT_INPUT, grade: 'A' });
    const b = review({ ...DEFAULT_INPUT, grade: 'B' });
    expect(a.members.plywood.allowableSpacing_mm).toBeLessThan(b.members.plywood.allowableSpacing_mm);
  });
});
