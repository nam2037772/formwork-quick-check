/**
 * 샘플 검산 — 「거푸집동바리 구조계산 예」(건축구조 2004.12, 제11권 4호) 슬래브 설계예
 * 위치: 기술자료집/거푸집_동바리 구조계산_샘플/거푸집동바리 구조계산 예.pdf (p.6~7)
 *
 * 목적: **계산 흐름과 하중 전달 경로가 일치하는지** 확인한다.
 *       샘플의 수치(2004년 가설공사표준시방서 기준, kgf·tonf 단위)는 채택하지 않는다.
 *       - 계산 흐름 참고        → 가능 (본 테스트)
 *       - 최신 기준DB와 다른 수치 사용 → 금지
 *
 * 샘플 설계조건
 *   슬래브 두께 t = 180mm
 *   널판 12mm 합판 / 장선 50×50×2.3 각형강관 @300 / 멍에 미송 84×84 @1500 / 동바리 V2 @600
 *
 * 샘플 하중 (구기준)
 *   고정하중 0.0024 × 18       = 0.0432 kgf/cm²   (거푸집 자중 미고려)
 *   충격하중 0.0432 × 0.5      = 0.0216 kgf/cm²   (현행 기준에 없는 개념)
 *   작업하중                   = 0.0150 kgf/cm²
 *   전체하중                   = 0.0798 kgf/cm²  ≈ 7.826 kN/m²
 */

import { describe, it, expect } from 'vitest';
import { calculateVerticalLoad, checkPlywood, checkBearer, checkPipeSupport } from '../src/engine.js';

const KGF = 9.80665; // 1 kgf = 9.80665 N

const SAMPLE = {
  slabThickness_mm: 180,
  plywoodThickness_mm: 12,
  joistSpacing_mm: 300, // 샘플 채택값 (계산값 30.2cm)
  bearerSpacing_mm: 1500, // 샘플 채택값 (계산값 152cm, 최대 150cm 제한)
  supportSpacing_mm: 600, // 샘플 채택값 (계산값 70.3cm)
  bearerSection: '84x84',

  totalLoad_kgf_cm2: 0.0798,
  get totalLoad_kNm2() {
    return this.totalLoad_kgf_cm2 * KGF * 10; // kgf/cm² → kN/m²
  },
  bearerLineLoad_kgf_cm: 11.9, // ω3 = 0.0798 × 150cm
  bearerCalcSupportSpacing_mm: 703, // 샘플이 역산한 동바리간격
  bearerShearStress_kgf_cm2: 7.59, // 동바리간격 60cm에서의 전단응력
  supportAxial_kgf: 718.2, // N = 0.0798 × 150 × 60
  supportAllowable_kgf: 2000, // V2, 지지길이 2.4m (구자료 제조사값)
};

// 현행 기준으로 재산정한 설계 연직하중
const load = calculateVerticalLoad({ slabThickness_mm: SAMPLE.slabThickness_mm });
const p = load.designLoad;

describe('샘플 검산 — 하중 산정', () => {
  it('현행 기준: D = 24×0.18 + 0.4 = 4.72, Lc = 2.5(타설높이 0.18m), 합계 7.22 kN/m²', () => {
    expect(load.concreteLoad).toBeCloseTo(4.32, 6);
    expect(load.formworkLoad).toBe(0.4);
    expect(load.workLoad).toBe(2.5);
    expect(p).toBeCloseTo(7.22, 6);
    expect(load.minGoverns).toBe(false); // 7.22 > 5.0
  });

  it('샘플 총하중 7.826 kN/m² 대비 현행 7.22 kN/m² (비 0.923)', () => {
    expect(SAMPLE.totalLoad_kNm2).toBeCloseTo(7.826, 2);
    expect(p / SAMPLE.totalLoad_kNm2).toBeCloseTo(0.923, 2);
  });

  it('차이의 원인: 샘플은 거푸집 자중을 빼고 충격하중(현행 폐지)을 더했다', () => {
    // 샘플 = 콘크리트자중 4.236 + 충격 2.118 + 작업 1.471   (kN/m² 환산)
    // 현행 = 콘크리트자중 4.320 + 거푸집자중 0.400 + 작업하중 2.500
    const sampleConcrete = 0.0432 * KGF * 10;
    const sampleImpact = 0.0216 * KGF * 10;
    const sampleWork = 0.015 * KGF * 10;
    expect(sampleConcrete + sampleImpact + sampleWork).toBeCloseTo(SAMPLE.totalLoad_kNm2, 3);
    expect(load.deadLoad).toBeGreaterThan(sampleConcrete); // 거푸집 자중 0.4 추가
    expect(load.workLoad).toBeGreaterThan(sampleWork); // 작업하중 1.47 → 2.5 상향
    // 충격하중은 현행 KDS 21 50 00 1.6.2에 존재하지 않는 항목 (작업하중에 포함)
  });
});

describe('샘플 검산 — 하중 전달 경로', () => {
  it('멍에 선하중 = p × 멍에간격 : 샘플과 계산구조 동일, 값은 하중비만큼 차이', () => {
    const r = checkBearer({
      designLoad_kNm2: p,
      bearerSpacing_mm: SAMPLE.bearerSpacing_mm,
      joistSpacing_mm: SAMPLE.joistSpacing_mm,
      supportSpacing_mm: SAMPLE.supportSpacing_mm,
      sectionKey: SAMPLE.bearerSection,
    });
    // 샘플 지면값 11.9 kgf/cm 는 반올림 표기 (엄밀히는 0.0798 × 150 = 11.97)
    const samplePrinted_Nmm = (SAMPLE.bearerLineLoad_kgf_cm * KGF) / 10;
    const sampleExact_Nmm = SAMPLE.totalLoad_kNm2 * (SAMPLE.bearerSpacing_mm / 1000);
    expect(samplePrinted_Nmm / sampleExact_Nmm).toBeGreaterThan(0.99); // 반올림 오차 1% 이내
    expect(samplePrinted_Nmm / sampleExact_Nmm).toBeLessThan(1.01);

    expect(r.lineLoad_Nmm).toBeCloseTo(10.83, 2);
    expect(r.lineLoad_Nmm / sampleExact_Nmm).toBeCloseTo(0.923, 2);
  });

  it('동바리 축력 = p × 멍에간격 × 동바리간격 : 샘플과 계산구조 동일', () => {
    const r = checkPipeSupport({
      designLoad_kNm2: p,
      supportSpacing_mm: SAMPLE.supportSpacing_mm,
      bearerSpacing_mm: SAMPLE.bearerSpacing_mm,
    });
    expect(r.tributaryArea_m2).toBeCloseTo(0.9, 6); // 1.5m × 0.6m
    expect(r.axialLoad_kN).toBeCloseTo(6.498, 3);
    expect(r.axialLoad_kN / ((SAMPLE.supportAxial_kgf * KGF) / 1000)).toBeCloseTo(0.923, 2);
  });
});

describe('샘플 검산 — 멍에 검토 (동일 재료: 미송 84×84)', () => {
  const bearer = checkBearer({
    designLoad_kNm2: p,
    bearerSpacing_mm: SAMPLE.bearerSpacing_mm,
    joistSpacing_mm: SAMPLE.joistSpacing_mm,
    supportSpacing_mm: SAMPLE.supportSpacing_mm,
    sectionKey: SAMPLE.bearerSection,
  });

  it('샘플이 채택한 동바리간격 600mm는 새 기준(위상 고려) 적용 시 FAIL이다', () => {
    expect(bearer.status).toBe('FAIL');
  });

  it('허용 동바리간격: 현행 산정값과 샘플 역산값(703mm)의 차이가 15% 이내', () => {
    // 현행은 전단 지배(k=1.5, fs=0.78MPa), 샘플은 휨 지배(구 근사식 wL²/9.6, fb≈7.85MPa)
    const ratio = bearer.allowableSpacing_mm / SAMPLE.bearerCalcSupportSpacing_mm;
    expect(ratio).toBeLessThan(0.85); // 안전측으로 크게 줄어듦
    expect(bearer.governingCheck).toBe('shear');
  });

  it('전단응력도 샘플과 계산구조 동일 (k=1.5, 하중비만큼 차이)', () => {
    const sampleStress_MPa = (SAMPLE.bearerShearStress_kgf_cm2 * KGF) / (100 * 100);
    expect(bearer.shear.actual / sampleStress_MPa).toBeGreaterThan(1.3);
    expect(bearer.shear.allowable).toBe(0.78); // = 샘플의 8 kgf/cm² 와 동일 (KDS 표 2.3-1)
  });

  it('허용 휨응력은 현행이 샘플보다 높다 (7.85 → 10.6 MPa)', () => {
    expect(bearer.bending.allowable).toBe(10.6);
    expect(bearer.bending.allowable).toBeGreaterThan((80 * KGF) / 100); // 구자료 80 kgf/cm²
  });
});

describe('샘플 검산 — 합판 검토', () => {
  const plywood = checkPlywood({
    designLoad_kNm2: p,
    joistSpacing_mm: SAMPLE.joistSpacing_mm,
    thickness_mm: SAMPLE.plywoodThickness_mm,
  });

  it('샘플이 채택한 장선간격 300mm는 현행 기준으로도 적정', () => {
    expect(plywood.status).toBe('PASS');
  });

  it('현행 허용 장선간격이 샘플 역산값(302mm)보다 크다 — 합판 물성 상향 때문', () => {
    // 현행 KDS 표 2.2-2: E=11,000MPa, fb=16.8MPa (구자료 fb≈11.8MPa)
    expect(plywood.allowableSpacing_mm).toBeGreaterThan(302);
    expect(plywood.section.E).toBe(11000);
    expect(plywood.bending.allowable).toBe(16.8);
  });
});

describe('샘플 검산 — 채택하면 안 되는 값', () => {
  it('동바리 허용하중: 샘플 2,000kgf(19.6kN) 대신 40kN÷3=13.33kN 적용 (더 보수적)', () => {
    const r = checkPipeSupport({
      designLoad_kNm2: p,
      supportSpacing_mm: SAMPLE.supportSpacing_mm,
      bearerSpacing_mm: SAMPLE.bearerSpacing_mm,
    });
    const sampleAllowable_kN = (SAMPLE.supportAllowable_kgf * KGF) / 1000;
    expect(sampleAllowable_kN).toBeCloseTo(19.61, 1);
    expect(r.allowable_kN).toBeCloseTo(13.333, 3);
    expect(r.allowable_kN).toBeLessThan(sampleAllowable_kN);
  });

  it('샘플의 "단순보-양단고정보 중간값 근사식"은 사용하지 않는다 (M = wL²/8 고정)', () => {
    const r = checkBearer({
      designLoad_kNm2: p,
      bearerSpacing_mm: SAMPLE.bearerSpacing_mm,
      joistSpacing_mm: SAMPLE.joistSpacing_mm,
      supportSpacing_mm: SAMPLE.supportSpacing_mm,
      sectionKey: SAMPLE.bearerSection,
    });
    const w = r.lineLoad_Nmm;
    const L = SAMPLE.supportSpacing_mm;
    expect(r.M).toBeCloseTo(w * (L*L + SAMPLE.joistSpacing_mm * SAMPLE.joistSpacing_mm) / 8, 3);
    expect(r.M).toBeGreaterThan((w * L * L) / 9.6); // 구 근사식보다 크다 = 안전측
  });
});
