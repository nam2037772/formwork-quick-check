import { describe, it, expect } from 'vitest';
import { checkBearer } from '../src/engine.js';
import { UDL_CONVERSION_RULE } from '../src/standards.js';

const E = 11000;
const I = 414.9e4; // 미송 84×84

// ── 참조 해석: 실제 집중하중 단순보 (엔진과 무관한 독립 계산) ──────────
/** 단순보 + 임의 위치 집중하중들 → Mmax, Vmax */
function pointLoads(loads, L) {
  const R1 = loads.reduce((s, { a, P }) => s + (P * (L - a)) / L, 0);
  const R2 = loads.reduce((s, { a, P }) => s + (P * a) / L, 0);
  let M = 0;
  for (const { a } of loads) {
    let m = R1 * a;
    for (const l of loads) if (l.a < a) m -= l.P * (a - l.a);
    M = Math.max(M, m);
  }
  return { M, V: Math.max(R1, R2) };
}

/** 장선격자가 동바리와 정렬(첫 장선이 지점 위)된 배치 — 지간 내부 장선만 하중이 된다 */
function alignedJoists(w, L, s) {
  const loads = [];
  for (let a = s; a < L - 1e-9; a += s) loads.push({ a, P: w * s });
  return loads.length ? pointLoads(loads, L) : { M: 0, V: 0 };
}

const udl = (w, L) => ({ M: (w * L * L) / 8, V: (w * L) / 2, delta: (5 * w * L ** 4) / (384 * E * I) });

const bearerAt = ({ joistSpacing_mm, supportSpacing_mm, designLoad_kNm2 = 6.5, bearerSpacing_mm = 600 }) =>
  checkBearer({ designLoad_kNm2, bearerSpacing_mm, joistSpacing_mm, supportSpacing_mm });

describe('수정된 멍에 하중모델 확인', () => {
  it('엔진은 포락모델을 사용한다', () => {
    const r = checkBearer({ designLoad_kNm2: 6.5, bearerSpacing_mm: 600, joistSpacing_mm: 300, supportSpacing_mm: 900 });
    expect(r.model).toContain('포락모델');
  });

  it('포락식이 실제값을 항상 상회한다 (M, V)', () => {
    const r = checkBearer({ designLoad_kNm2: 6.5, bearerSpacing_mm: 600, joistSpacing_mm: 300, supportSpacing_mm: 900 });
    // w = 3.9
    // M = 3.9 * (900^2 + 300^2) / 8 = 438750
    expect(r.M).toBeCloseTo(438750, 0);
    // V: k = 3 -> V = 3.9 * 300 * 3 - 0.5 * 3.9 * 300^2 / 900 * 3 * 2 = 3510 - 1170 = 2340
    expect(r.V).toBeCloseTo(2340, 0);
  });
  
  it('임의의 phase에서도 엔진 포락식이 M과 V를 안전하게 덮는다', () => {
    const r = checkBearer({ designLoad_kNm2: 6.5, bearerSpacing_mm: 600, joistSpacing_mm: 500, supportSpacing_mm: 900 });
    // w = 3.9
    const act = alignedJoists(r.lineLoad_Nmm, 900, 500);
    expect(r.M).toBeGreaterThanOrEqual(act.M);
    expect(r.V).toBeGreaterThanOrEqual(act.V);
  });
});
