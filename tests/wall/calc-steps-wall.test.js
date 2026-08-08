/**
 * 벽체 계산과정 표시 데이터 테스트
 *
 * 계산과정은 "표시"일 뿐이므로 두 가지만 본다.
 *   ① 표시되는 숫자가 계산엔진 결과와 **완전히 같은가** (표시용 재계산이 없는가)
 *   ② 공식 → 값 대입 → 결과 → 판정 네 단계가 갖춰졌는가
 */
import { describe, it, expect } from 'vitest';
import { reviewWall } from '../../src/wall/engine-wall.js';
import {
  buildWallCalculationSteps,
  buildPressureSteps,
  buildPanelFaceSteps,
  buildPanelFrameSteps,
  buildWaleSteps,
  buildFormTieSteps,
} from '../../src/wall/calc-steps-wall.js';

const BASE = {
  wallHeight_m: 3.0,
  wallThickness_mm: 300,
  wallLongSide_m: 5.0,
  pourRate_mph: 1.0,
  temperature_C: 20,
  panelKey: 'generic-600x1200',
  waleSpacing_mm: 600,
  tieSpacingH_mm: 600,
  tieType: 'through16',
  grade: 'B',
};

const result = reviewWall(BASE);
const steps = buildWallCalculationSteps(result);
const find = (list, label) => list.find((s) => s.label === label);

describe('구조 — 모든 STEP 이 같은 형식을 갖춘다', () => {
  it('측압과 4개 부재의 계산과정이 모두 만들어진다', () => {
    for (const key of ['pressure', 'panelFace', 'panelFrame', 'wale', 'formTie']) {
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

  it('판정이 붙은 항목은 비교·응력비·상태를 함께 가진다', () => {
    for (const list of Object.values(steps)) {
      for (const s of list.filter((x) => x.status)) {
        expect(s.comparison).toBeTruthy();
        expect(s.ratio).toBeTruthy();
        expect(['PASS', 'WARN', 'FAIL', 'PENDING']).toContain(s.status);
      }
    }
  });

  it('undefined / NaN 을 화면에 내보내지 않는다', () => {
    const text = JSON.stringify(buildWallCalculationSteps(reviewWall(BASE)));
    expect(text).not.toMatch(/undefined|NaN|\[object/);
  });
});

describe('숫자는 계산엔진 결과와 일치한다 (표시용 재계산 없음)', () => {
  it('STEP 1 — 측압 값이 그대로 옮겨진다', () => {
    const P = result.pressure;
    expect(find(steps.pressure, '단위중량 계수 Cw').result).toBe(P.inputs.Cw.toFixed(2));
    expect(find(steps.pressure, '첨가물 계수 Cc').result).toBe(P.inputs.Cc.toFixed(2));
    expect(find(steps.pressure, `공식 측압 P_f — 식(${P.formula.key})`).result).toBe(
      `${P.formulaPressure.toFixed(3)} kN/m²`,
    );
    expect(find(steps.pressure, '하한 (최솟값)').result).toBe(`${P.minimumPressure.toFixed(3)} kN/m²`);
    expect(find(steps.pressure, '상한 (정수압)').result).toBe(`${P.hydrostaticPressure.toFixed(3)} kN/m²`);
    expect(find(steps.pressure, '설계 측압 P').result).toBe(`${P.designPressure.toFixed(3)} kN/m²`);
    expect(find(steps.pressure, '콘크리트 헤드 H₁ (참고값)').result).toBe(`${P.concreteHead_m.toFixed(3)} m`);
  });

  it('STEP 1 — 지배조건 문구도 엔진 값을 쓴다', () => {
    expect(find(steps.pressure, '설계 측압 P').note).toContain(result.pressure.governingLabel);
  });

  it('STEP 2-1 — 면판의 M · V · δ · 응력 · 허용값이 엔진 값과 같다', () => {
    const m = result.members.panelFace;
    const list = steps.panelFace;
    expect(find(list, '선하중 w').result).toBe(`${m.lineLoad_Nmm.toFixed(3)} N/mm`);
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
  });

  it('STEP 3 — 띠장의 총 선하중 · 1본 분담 · M · V · δ 가 엔진 값과 같다', () => {
    const m = result.members.wale;
    const list = steps.wale;
    expect(find(list, '총 선하중 w_total').result).toBe(`${m.totalLineLoad_Nmm.toFixed(3)} N/mm`);
    expect(find(list, `1본 분담 선하중 w (${m.pieces}본)`).result).toBe(`${m.lineLoad_Nmm.toFixed(3)} N/mm`);
    expect(find(list, '최대 휨모멘트 M (1본)').result).toBe(`${Math.round(m.M).toLocaleString('ko-KR')} N·mm`);
    expect(find(list, '최대 전단력 V (1본)').result).toBe(`${Math.round(m.V).toLocaleString('ko-KR')} N`);
    expect(find(list, '처짐 δ').result).toBe(`${m.delta.toFixed(3)} mm`);
    expect(find(list, '휨응력 fb').result).toBe(`${m.bending.actual.toFixed(3)} MPa`);
  });

  it('STEP 4 — 폼타이 부담면적 · 작용력 · 허용값이 엔진 값과 같다', () => {
    const m = result.members.formTie;
    const list = steps.formTie;
    expect(find(list, '부담면적 A_t').result).toBe(`${m.tributaryArea_m2.toFixed(4)} m²`);
    expect(find(list, '작용 인장력 Ft').result).toBe(
      `${m.tension_kN.toFixed(3)} kN (= ${Math.round(m.tension_N).toLocaleString('ko-KR')} N)`,
    );
    expect(find(list, '허용인장하중').result).toBe(`${m.allowable_kN.toFixed(2)} kN`);
    expect(find(list, '인장 검토').status).toBe(m.status);
    expect(find(list, '인장 검토').ratio).toBe(`사용률 ${Math.round(m.utilization * 100)}%`);
  });
});

describe('대표조건 값 대입 문자열 고정', () => {
  it('측압 공식에 실제 입력값이 그대로 들어간다', () => {
    const s = find(steps.pressure, '공식 측압 P_f — 식(1.6-3)');
    expect(s.formula).toBe('P = Cw · Cc · [ 7.2 + 790·R / (T + 18) ]');
    expect(s.substitution).toBe('1.00 × 1.00 × [ 7.2 + 790 × 1.00 / (20 + 18) ]');
    expect(s.result).toBe('27.989 kN/m²');
  });

  it('설계측압은 min(max(...)) 순서를 그대로 보여준다', () => {
    const s = find(steps.pressure, '설계 측압 P');
    expect(s.formula).toBe('P = min( max(P_f , 30·Cw) , W·H )');
    expect(s.substitution).toBe('min( max(27.989 , 30.000) , 72.000 )');
    expect(s.result).toBe('30.000 kN/m²');
  });

  it('면판 처짐식에 실제 대입값이 적힌다', () => {
    const s = find(steps.panelFace, '처짐 δ');
    expect(s.formula).toBe('δ = 5 w L⁴ / (384 E I)');
    expect(s.substitution).toBe('5 × 30.000 × 290⁴ / (384 × 11,000 × 144,000)');
    expect(s.status).toBe('FAIL');
  });

  it('폼타이 부담면적·작용력에 실제 간격이 적힌다', () => {
    expect(find(steps.formTie, '부담면적 A_t').substitution).toBe('0.600 m × 0.600 m');
    expect(find(steps.formTie, '작용 인장력 Ft').substitution).toBe('30.000 kN/m² × 0.3600 m²');
    expect(find(steps.formTie, '허용인장하중').substitution).toBe('72.0 kN ÷ 2.0');
  });
});

describe('근거값이 미확정인 항목 — 숫자를 지어내지 않는다', () => {
  it('세로프레임 단면성능은 KDS 표 2.2-4 등재값을 그대로 적는다', () => {
    const s = find(steps.panelFrame, '단면성능 · 허용휨응력');
    expect(s.formula).toContain('표 2.2-4');
    expect(s.substitution).toContain('SS410');
    expect(s.result).toContain('3,630');
    expect(s.result).toContain('118,500');
    expect(s.result).toContain('271');
  });

  it('세로프레임 전단은 근거값이 없으므로 "검토하지 않음"으로 적는다', () => {
    const s = find(steps.panelFrame, '전단 검토');
    expect(s.result).toContain('검토하지 않음');
    expect(s.substitution).toContain('허용전단응력');
  });

  it('띠장 허용응력 미입력 시 프리셋(181.50)이 적용된다', () => {
    const fb = find(steps.wale, '휨응력 fb');
    expect(fb.allowable).toBe('181.50 MPa');
    expect(fb.status).toBe('PASS');
    expect(fb.result).toBe(`${result.members.wale.bending.actual.toFixed(3)} MPa`);
  });

  it('허용응력을 입력하면 정상 판정 표시로 바뀐다', () => {
    const r = reviewWall({ ...BASE, waleAllowableBending_MPa: 190, waleAllowableShear_MPa: 110 });
    const fb = find(buildWaleSteps(r), '휨응력 fb');
    expect(fb.status).toBe('PASS');
    expect(fb.allowable).toBe('190.00 MPa');
    expect(fb.ratio).toMatch(/응력비 \d+%/);
  });
});

describe('적용범위 밖 — 없는 결과를 지어내지 않는다', () => {
  const out = reviewWall({ ...BASE, wallLongSide_m: 1.5 });

  it('측압·부재 계산과정을 만들지 않는다', () => {
    expect(buildPressureSteps(out)).toEqual([]);
    expect(buildPanelFaceSteps(out)).toEqual([]);
    expect(buildPanelFrameSteps(out)).toEqual([]);
    expect(buildWaleSteps(out)).toEqual([]);
    expect(buildFormTieSteps(out)).toEqual([]);
  });
});

describe('계산과정 생성이 계산결과를 건드리지 않는다', () => {
  it('생성 전후로 result 객체가 동일하다', () => {
    const r = reviewWall(BASE);
    const before = JSON.stringify(r);
    buildWallCalculationSteps(r);
    buildPressureSteps(r);
    buildWaleSteps(r);
    buildFormTieSteps(r);
    expect(JSON.stringify(r)).toBe(before);
  });
});
