/**
 * 회귀 고정 — 대표조건의 계산값이 바뀌지 않는지 지킨다.
 *
 * 대표조건 (지시서 §20 / TEST 1·2·3 공통 배치)
 *   슬래브 150 / 합판 12 / 장선 미송 84×84 @300 / 멍에 미송 84×84 @600 / 동바리 @900 × 600
 *
 * 이 파일이 깨지면 "계산이 바뀌었다"는 뜻이다. 값을 고치기 전에
 * 무엇이 왜 바뀌었는지부터 보고해야 한다.
 */
import { describe, it, expect } from 'vitest';
import { review } from '../src/engine.js';

const BASE = {
  slabThickness_mm: 150,
  supportHeight_mm: 3200,
  plywoodThickness_mm: 12,
  joistSection: '84x84',
  joistSpacing_mm: 300,
  bearerSection: '84x84',
  bearerSpacing_mm: 600,
  supportSpacing_mm: 900,
};

const r = review(BASE);

describe('대표조건 — 설계 연직하중', () => {
  it('p = 6.50 kN/m² (D 4.00 + Lc 2.50, 최소값 5.0 미적용)', () => {
    expect(r.load.deadLoad).toBeCloseTo(4.0, 6);
    expect(r.load.workLoad).toBe(2.5);
    expect(r.load.designLoad).toBeCloseTo(6.5, 6);
    expect(r.load.minGoverns).toBe(false);
  });
});

describe('대표조건 — 합판 12mm @장선 300', () => {
  const m = r.members.plywood;
  it('M = 73,125 N·mm', () => expect(m.M).toBeCloseTo(73125, 3));
  it('fb = 3.047 MPa', () => expect(m.bending.actual).toBeCloseTo(3.047, 3));
  it('처짐 = 0.433mm', () => expect(m.delta).toBeCloseTo(0.433, 3));
  it('허용 최대 장선간격 = 411mm', () => expect(Math.round(m.allowableSpacing_mm)).toBe(411));
});

describe('대표조건 — 장선 미송 84×84, 지간 600', () => {
  const m = r.members.joist;
  it('M = 87,750 N·mm (86,750 아님)', () => {
    expect(m.M).toBeCloseTo(87750, 3);
    expect(Math.round(m.M)).toBe(87750);
  });
  it('fb ≈ 0.888 MPa', () => expect(m.bending.actual).toBeCloseTo(0.888, 3));
  it('허용 최대 멍에간격 = 1,812mm', () => expect(Math.round(m.allowableSpacing_mm)).toBe(1812));
});

describe('대표조건 — 멍에 미송 84×84, 지간 900', () => {
  const m = r.members.bearer;
  it('M = 438,750 N·mm', () => expect(m.M).toBeCloseTo(438750, 3));
  it('fb ≈ 4.441 MPa', () => expect(m.bending.actual).toBeCloseTo(4.441, 3));
  it('전단 응력비 ≈ 64%', () => expect(Math.round(m.shear.utilization * 100)).toBe(64));
  it('허용 최대 동바리간격 = 1,435mm', () => expect(Math.round(m.allowableSpacing_mm)).toBe(1435));

  it('등분포 환산은 이 배치에서 안전측이다 (s=300 ≤ L/2=450)', () => {
    expect(m.udlConversionConservative).toBe(true);
    expect(m.loadModelCaution).toBeNull();
  });
});

describe('대표조건 — 파이프서포트 @900 × 600', () => {
  const m = r.members.pipeSupport;
  it('부담면적 0.54 m², 축력 3.51 kN', () => {
    expect(m.tributaryArea_m2).toBeCloseTo(0.54, 6);
    expect(m.axialLoad_kN).toBeCloseTo(3.51, 6);
  });
  it('허용압축력 = 40 ÷ 3 = 13.33 kN (상수 하드코딩 아님)', () => {
    expect(m.compressionCapacity_kN).toBe(40);
    expect(m.safetyFactor).toBe(3);
    expect(m.allowable_kN).toBeCloseTo(40 / 3, 9);
    expect(m.verification.allowable).toBe('derived');
  });
});

// ─────────────────────────────────────────────────────────────
// TEST 1 / 2 / 3 — 보고서 3종의 판정이 서로 모순되지 않는다
// ─────────────────────────────────────────────────────────────
describe('TEST 1 — 설치높이 3,960mm', () => {
  const t = review({ ...BASE, supportHeight_mm: 3960 });
  it('구조강도 적정 + 수평연결재 필요 → 종합 "조정 필요"', () => {
    expect(t.strength.status).toBe('PASS');
    expect(t.lateralTie.required).toBe(true);
    expect(t.overall).toBe('WARN');
  });
  it('부재 계산값은 높이와 무관하게 대표조건과 같다', () => {
    expect(t.members.bearer.M).toBeCloseTo(438750, 3);
    expect(t.members.pipeSupport.axialLoad_kN).toBeCloseTo(3.51, 6);
  });
});

describe('TEST 2 — 설치높이 3,490mm', () => {
  const t = review({ ...BASE, supportHeight_mm: 3490 });
  it('구조강도 적정 + 수평연결재 비대상 → 종합 "적정"', () => {
    expect(t.strength.status).toBe('PASS');
    expect(t.lateralTie.required).toBe(false);
    expect(t.overall).toBe('PASS');
  });
  it('판정문이 프로그램 판정기준(3,500mm 미만)으로 쓰여 있다', () => {
    expect(t.lateralTie.message).toBe(
      '동바리 설치높이 3,490mm — 본 프로그램 판정기준인 3,500mm 미만이므로 설치 대상이 아닙니다.',
    );
  });
});

describe('TEST 3 — 설치높이 4,500mm (적용불가)', () => {
  const t = review({ ...BASE, supportHeight_mm: 4500 });

  it('종합판정 부적정 + 사유 + 단일 조치', () => {
    expect(t.overall).toBe('FAIL');
    expect(t.overallReason).toBe(
      '파이프서포트 설치높이 4,500mm가 적용한계 4,000mm를 초과합니다. 시스템동바리로 변경한 후 별도의 구조검토를 받으십시오.',
    );
  });

  it('"강관동바리 불가"와 동시에 파이프서포트 결과가 존재하지 않는다', () => {
    expect(t.scope.withinScope).toBe(false);
    expect(t.members.pipeSupport).toBeUndefined();
    expect(t.lateralTie).toBeNull();
    expect(t.layout).toBeNull();
    expect(t.spliceRule).toBeNull();
  });

  it('합판·장선·멍에 계산은 동바리 형식과 무관하므로 그대로 유지된다', () => {
    expect(t.members.plywood.M).toBeCloseTo(73125, 3);
    expect(t.members.joist.M).toBeCloseTo(87750, 3);
    expect(t.members.bearer.M).toBeCloseTo(438750, 3);
  });
});
