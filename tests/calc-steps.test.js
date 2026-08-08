/**
 * 계산과정 표시 데이터 테스트
 *
 * 계산과정은 "표시"일 뿐이므로 다음 두 가지만 본다.
 *   ① 표시되는 숫자가 계산엔진 결과와 **완전히 같은가** (표시용 재계산이 없는가)
 *   ② 공식 → 값 대입 → 결과 → 판정 네 단계가 갖춰졌는가
 */
import { describe, it, expect } from 'vitest';
import { review } from '../src/engine.js';
import {
  buildCalculationSteps,
  buildLoadSteps,
  buildMemberSteps,
  buildPipeSupportSteps,
} from '../src/calc-steps.js';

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

const result = review(BASE);
const steps = buildCalculationSteps(result);
const find = (list, label) => list.find((s) => s.label === label);

describe('구조 — 모든 STEP 이 같은 형식을 갖춘다', () => {
  it('STEP 1 과 4개 부재의 계산과정이 모두 만들어진다', () => {
    for (const key of ['load', 'plywood', 'joist', 'bearer', 'pipeSupport']) {
      expect(steps[key].length, `${key} 계산과정 없음`).toBeGreaterThan(0);
    }
  });

  it('모든 항목이 공식·값 대입·결과를 가진다', () => {
    for (const [key, list] of Object.entries(steps)) {
      for (const s of list) {
        expect(s.label, key).toBeTruthy();
        expect(s.formula, `${key} / ${s.label}`).toBeTruthy();
        expect(s.substitution, `${key} / ${s.label}`).toBeTruthy();
        expect(s.result, `${key} / ${s.label}`).toBeTruthy();
      }
    }
  });

  it('판정이 붙은 항목은 허용값·비교·응력비·상태를 함께 가진다', () => {
    for (const list of Object.values(steps)) {
      for (const s of list.filter((x) => x.status)) {
        expect(s.allowable).toBeTruthy();
        expect(s.comparison).toMatch(/[<>]/);
        expect(s.ratio).toMatch(/%/);
        expect(['PASS', 'WARN', 'FAIL']).toContain(s.status);
      }
    }
  });

  it('undefined / NaN 을 화면에 내보내지 않는다', () => {
    const text = JSON.stringify(buildCalculationSteps(review(BASE)));
    expect(text).not.toMatch(/undefined|NaN|\[object/);
  });
});

describe('숫자는 계산엔진 결과와 일치한다 (표시용 재계산 없음)', () => {
  const p = result.load.designLoad;

  it('STEP 1 — 하중 값이 그대로 옮겨진다', () => {
    const L = result.load;
    expect(find(steps.load, '콘크리트 자중').result).toBe(`${L.concreteLoad.toFixed(2)} kN/m²`);
    expect(find(steps.load, '고정하중 D').result).toBe(`${L.deadLoad.toFixed(2)} kN/m²`);
    expect(find(steps.load, '작업하중 Lc').result).toBe(`${L.workLoad.toFixed(2)} kN/m²`);
    expect(find(steps.load, 'D + Lc').result).toBe(`${L.sum.toFixed(2)} kN/m²`);
    expect(find(steps.load, '설계 연직하중 p').result).toBe(`${L.designLoad.toFixed(2)} kN/m²`);
  });

  it('합판·장선·멍에 — M, V, δ, 응력, 허용값이 엔진 값과 같다', () => {
    for (const key of ['plywood', 'joist', 'bearer']) {
      const m = result.members[key];
      const list = steps[key];
      expect(find(list, '최대 휨모멘트 M').result).toBe(`${Math.round(m.M).toLocaleString('ko-KR')} N·mm`);
      expect(find(list, '최대 전단력 V').result).toBe(`${Math.round(m.V).toLocaleString('ko-KR')} N`);
      expect(find(list, '처짐 δ').result).toBe(`${m.delta.toFixed(3)} mm`);
      expect(find(list, '휨응력 fb').result).toBe(`${m.bending.actual.toFixed(3)} MPa`);
      expect(find(list, '휨응력 fb').allowable).toBe(`${m.bending.allowable.toFixed(2)} MPa`);
      expect(find(list, '전단응력 fs').result).toBe(`${m.shear.actual.toFixed(3)} MPa`);
      expect(find(list, '처짐 δ').allowable).toBe(`${m.deflection.allowable.toFixed(3)} mm`);
      // 판정도 엔진 판정을 그대로 쓴다
      expect(find(list, '휨응력 fb').status).toBe(m.bending.status);
      expect(find(list, '전단응력 fs').status).toBe(m.shear.status);
      expect(find(list, '처짐 δ').status).toBe(m.deflection.status);
    }
  });

  it('STEP 5 — 부담면적·축력·허용압축력이 엔진 값과 같다', () => {
    const s = result.members.pipeSupport;
    expect(find(steps.pipeSupport, '부담면적 A').result).toBe(`${s.tributaryArea_m2.toFixed(3)} m²`);
    expect(find(steps.pipeSupport, '작용 축력 N').result).toBe(`${s.axialLoad_kN.toFixed(2)} kN`);
    expect(find(steps.pipeSupport, '허용압축력').result).toBe(`${s.allowable_kN.toFixed(2)} kN`);
    expect(find(steps.pipeSupport, '압축 검토').status).toBe(s.status);
  });

  it('선하중 w 는 엔진이 실제로 쓴 lineLoad_Nmm 이다', () => {
    for (const key of ['plywood', 'joist', 'bearer']) {
      expect(find(steps[key], '선하중 w').result).toBe(
        `${result.members[key].lineLoad_Nmm.toFixed(3)} N/mm`,
      );
    }
  });

  it('부적정 조건에서도 판정이 엔진과 같다', () => {
    const bad = review({ ...BASE, slabThickness_mm: 400, joistSpacing_mm: 500, bearerSpacing_mm: 1200, supportSpacing_mm: 1800 });
    const list = buildMemberSteps(bad.members.plywood, bad.load.designLoad);
    expect(bad.members.plywood.status).toBe('FAIL');
    expect(find(list, '휨응력 fb').status).toBe(bad.members.plywood.bending.status);
    expect(find(list, '처짐 δ').status).toBe(bad.members.plywood.deflection.status);
  });
});

describe('대표조건 합판 계산과정 — 값 대입 문자열까지 고정', () => {
  const ply = steps.plywood;

  it('공식과 값 대입이 실제 계산과 같은 항으로 적힌다', () => {
    expect(find(ply, '최대 휨모멘트 M').formula).toBe('M = w L² / 8');
    expect(find(ply, '최대 휨모멘트 M').substitution).toBe('6.500 × 300² / 8');
    expect(find(ply, '최대 휨모멘트 M').result).toBe('73,125 N·mm');

    expect(find(ply, '휨응력 fb').substitution).toBe('73,125 / 24,000');
    expect(find(ply, '휨응력 fb').result).toBe('3.047 MPa');
    expect(find(ply, '휨응력 fb').allowable).toBe('16.80 MPa');
    expect(find(ply, '휨응력 fb').comparison).toBe('3.047 < 16.80');
    expect(find(ply, '휨응력 fb').ratio).toBe('응력비 18%');

    expect(find(ply, '처짐 δ').formula).toBe('δ = 5 w L⁴ / (384 E I)');
    expect(find(ply, '처짐 δ').substitution).toBe('5 × 6.500 × 300⁴ / (384 × 11,000 × 144,000)');
    expect(find(ply, '처짐 δ').result).toBe('0.433 mm');
    expect(find(ply, '처짐 δ').allowable).toBe('1.111 mm');
    expect(find(ply, '처짐 δ').ratio).toBe('처짐비 39%');
    expect(find(ply, '처짐 δ').status).toBe('PASS');
  });

  it('허용처짐 산출근거(상대변형/절대변형)를 함께 보여준다', () => {
    const d = find(ply, '허용 처짐 δa');
    expect(d.substitution).toBe('min(300 / 270 , 6.00)');
    expect(d.result).toBe('1.111 mm');
    expect(d.note).toContain('상대변형 L/270');
  });
});

describe('멍에 — 엔진이 실제로 쓴 하중모델을 그대로 표시한다', () => {
  it('포락식과 대입값(k)이 엔진 계산과 일치한다', () => {
    const m = result.members.bearer;
    const M = find(steps.bearer, '최대 휨모멘트 M');
    const V = find(steps.bearer, '최대 전단력 V');

    expect(m.loadModel.pointLoadSpacing_mm).toBe(BASE.joistSpacing_mm);
    expect(m.loadModel.pointLoadCount_k).toBe(Math.ceil(BASE.supportSpacing_mm / BASE.joistSpacing_mm));
    expect(M.formula).toBe(m.loadModel.M_formula);
    expect(M.substitution).toBe('3.900 × (900² + 300²) / 8');
    expect(V.formula).toBe(m.loadModel.V_formula);
    expect(V.substitution).toContain(`×${m.loadModel.pointLoadCount_k}`);
    // 등분포 단순보 공식이 아니라 포락식이 표시되어야 한다
    expect(M.formula).not.toBe('M = w L² / 8');
  });
});

describe('파이프서포트 적용불가 조건 (4m 초과) — 없는 결과를 지어내지 않는다', () => {
  const over = review({ ...BASE, supportHeight_mm: 4500 });

  it('STEP 5 계산과정을 만들지 않는다', () => {
    expect(over.members.pipeSupport).toBeUndefined();
    expect(buildPipeSupportSteps(over)).toEqual([]);
    expect(buildCalculationSteps(over).pipeSupport).toEqual([]);
  });

  it('합판·장선·멍에 계산과정은 그대로 만들어진다', () => {
    const s = buildCalculationSteps(over);
    expect(s.plywood.length).toBeGreaterThan(0);
    expect(s.joist.length).toBeGreaterThan(0);
    expect(s.bearer.length).toBeGreaterThan(0);
  });
});

describe('계산과정 생성이 계산결과를 건드리지 않는다', () => {
  it('생성 전후로 result 객체가 동일하다', () => {
    const r = review(BASE);
    const before = JSON.stringify(r);
    buildCalculationSteps(r);
    buildLoadSteps(r);
    buildMemberSteps(r.members.plywood, r.load.designLoad);
    buildPipeSupportSteps(r);
    expect(JSON.stringify(r)).toBe(before);
  });
});
