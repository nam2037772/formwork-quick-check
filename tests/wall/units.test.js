/**
 * 단위 변환 — 오류 방지 고정 테스트
 *
 * 벽체 모듈은 kN/m²(측압) ↔ N/mm²(응력) ↔ N/mm(선하중) 을 오간다.
 * 이 환산이 틀리면 모든 판정이 1,000배씩 어긋나므로 경계를 고정해 둔다.
 */
import { describe, it, expect } from 'vitest';
import {
  m_to_mm,
  mm_to_m,
  kN_to_N,
  N_to_kN,
  kNm2_to_Nmm2,
  Nmm2_to_kNm2,
  lineLoad_Nmm,
  tributaryArea_m2,
  force_kN,
  circularTubeSection,
} from '../../src/wall/units.js';

describe('길이 m ↔ mm', () => {
  it('3.0 m = 3,000 mm', () => {
    expect(m_to_mm(3.0)).toBe(3000);
    expect(mm_to_m(3000)).toBe(3);
  });

  it('왕복 변환이 원래 값을 돌려준다', () => {
    for (const v of [0.3, 1, 2.75, 6]) expect(mm_to_m(m_to_mm(v))).toBeCloseTo(v, 12);
  });
});

describe('힘 kN ↔ N', () => {
  it('10.8 kN = 10,800 N', () => {
    expect(kN_to_N(10.8)).toBeCloseTo(10800, 9);
    expect(N_to_kN(10800)).toBeCloseTo(10.8, 12);
  });
});

describe('압력 kN/m² ↔ N/mm² (MPa)', () => {
  it('30 kN/m² = 0.03 N/mm² (1,000배 차이)', () => {
    expect(kNm2_to_Nmm2(30)).toBeCloseTo(0.03, 12);
    expect(Nmm2_to_kNm2(0.03)).toBeCloseTo(30, 12);
  });

  it('1 MPa = 1,000 kN/m²', () => {
    expect(Nmm2_to_kNm2(1)).toBe(1000);
  });
});

describe('선하중 w = P × 부담폭', () => {
  it('30 kN/m² × 600mm = 18.0 N/mm', () => {
    expect(lineLoad_Nmm(30, 600)).toBeCloseTo(18, 12);
  });

  it('부담폭 1,000mm(=1m) 이면 P 의 수치가 그대로 w 가 된다', () => {
    for (const p of [5, 8.6, 27.99, 30, 72]) {
      expect(lineLoad_Nmm(p, 1000)).toBeCloseTo(p, 10);
    }
  });

  it('부담폭[m] 를 곱한 것과 같다 (슬래브 엔진과 같은 항등식)', () => {
    expect(lineLoad_Nmm(30, 290)).toBeCloseTo(30 * 0.29, 10);
  });
});

describe('부담면적과 작용력', () => {
  it('600mm × 600mm = 0.36 m²', () => {
    expect(tributaryArea_m2(600, 600)).toBeCloseTo(0.36, 12);
  });

  it('30 kN/m² × 0.36 m² = 10.8 kN', () => {
    expect(force_kN(30, 0.36)).toBeCloseTo(10.8, 12);
  });

  it('mm 단위로 곧장 계산해도 같은 값이 나온다 (환산 경로 교차검증)', () => {
    const viaM = kN_to_N(force_kN(30, tributaryArea_m2(600, 600))); // N
    const viaMm = kNm2_to_Nmm2(30) * (600 * 600); // N/mm² × mm² = N
    expect(viaM).toBeCloseTo(viaMm, 9);
    expect(viaMm).toBeCloseTo(10800, 9);
  });
});

describe('원형강관 단면성능 — 기하식 (상수 하드코딩 없음)', () => {
  const s = circularTubeSection(48.6, 2.4);

  it('Φ48.6×2.4 의 A·Z·I 가 규격표 값과 일치한다', () => {
    expect(s.d).toBeCloseTo(43.8, 12); // 내경 = D − 2t
    expect(s.A).toBeCloseTo(348.33, 1); // 3.483 cm²
    expect(s.Z).toBeCloseTo(3835.0, 0); // 3.83 cm³
    expect(s.I).toBeCloseTo(93189.6, 0); // 9.32 cm⁴
  });

  it('Z = I / (D/2) 관계가 유지된다', () => {
    expect(s.Z).toBeCloseTo(s.I / (48.6 / 2), 9);
  });

  it('두께가 커지면 단면성능도 커진다', () => {
    const thicker = circularTubeSection(48.6, 3.2);
    expect(thicker.A).toBeGreaterThan(s.A);
    expect(thicker.I).toBeGreaterThan(s.I);
  });
});
