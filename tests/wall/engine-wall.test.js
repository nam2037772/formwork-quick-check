/**
 * 벽체 부재검토 엔진 — 유로폼 · 띠장 · 폼타이 · 종합판정
 *
 * 하중전달 모델 β 고정:
 *   측압 → 면판(지간=리브간격) → 세로프레임(지간=띠장간격)
 *        → 띠장(지간=폼타이 수평간격) → 폼타이(부담면적=띠장간격×폼타이간격)
 */
import { describe, it, expect } from 'vitest';
import {
  reviewWall,
  buildWallRecommendations,
  checkPanelFace,
  checkPanelFrame,
  checkWale,
  checkFormTie,
  worstWallStatus,
} from '../../src/wall/engine-wall.js';
import { FORM_TIE_SAFETY_FACTOR, getFormTie, WALE_SECTIONS } from '../../src/wall/standards-wall.js';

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

/** 강종을 정한 경우 — 띠장 허용응력을 사용자가 입력한 상태 */
const WITH_WALE_STRESS = { waleAllowableBending_MPa: 190, waleAllowableShear_MPa: 110 }; // reviewWall 입력용
const WALE_STRESS = { allowableBending_MPa: 190, allowableShear_MPa: 110 }; // checkWale 직접 호출용

const P = 30; // 대표조건 설계측압 (pressure.test.js 에서 고정)

// ─────────────────────────────────────────────
describe('상태 우선순위 — 확정 불량 > 판단 불가 > 여유 부족 > 적정', () => {
  it('FAIL 이 PENDING 보다 우선한다', () => {
    expect(worstWallStatus('PASS', 'PENDING', 'FAIL')).toBe('FAIL');
  });
  it('PENDING 이 WARN 보다 우선한다 (판단 불가를 여유 부족으로 낮추지 않는다)', () => {
    expect(worstWallStatus('PASS', 'WARN', 'PENDING')).toBe('PENDING');
  });
  it('모두 PASS 면 PASS', () => {
    expect(worstWallStatus('PASS', 'PASS')).toBe('PASS');
  });
});

// ─────────────────────────────────────────────
describe('STEP 2-1. 유로폼 면판 (합판) — 대표검토', () => {
  const m = checkPanelFace({ designPressure_kNm2: P, ribSpacing_mm: 290, thickness_mm: 12, grade: 'B' });

  it('선하중 w = P × 단위폭 1,000mm = 30.0 N/mm', () => {
    expect(m.lineLoad_Nmm).toBeCloseTo(30.0, 10);
    expect(m.tributaryWidth_mm).toBe(1000);
  });

  it('지간은 패널 리브 간격이다', () => {
    expect(m.span_mm).toBe(290);
    expect(m.spacingLabel).toBe('패널 리브 간격');
  });

  it('단면성능은 단위폭 띠에서 산출한다 (Z=24,000 / I=144,000)', () => {
    expect(m.section.Z).toBeCloseTo(24000, 6);
    expect(m.section.I).toBeCloseTo(144000, 6);
  });

  it('M = wL²/8 = 315,375 N·mm, fb = 13.141 MPa', () => {
    expect(m.M).toBeCloseTo(315375, 6);
    expect(m.bending.actual).toBeCloseTo(13.1406, 3);
  });

  it('허용값은 KDS 표 2.2-2 값 (샘플의 240 kgf/cm² 를 쓰지 않는다)', () => {
    expect(m.bending.allowable).toBeCloseTo(16.8, 10);
    expect(m.shear.allowable).toBeCloseTo(0.63, 10);
  });

  it('허용처짐은 min(L/270, 6mm) 이다 (0.3cm 절대값 단독 아님)', () => {
    expect(m.deflection.allowable).toBeCloseTo(290 / 270, 8);
    expect(m.deflection.detail.governing).toContain('상대변형');
  });

  it('대표조건에서는 처짐이 지배해 부적정이 된다', () => {
    expect(m.delta).toBeCloseTo(1.7442, 3);
    expect(m.governingCheck).toBe('deflection');
    expect(m.status).toBe('FAIL');
  });

  it('리브 간격을 줄이면 적정으로 바뀐다', () => {
    const tight = checkPanelFace({ designPressure_kNm2: P, ribSpacing_mm: 200, thickness_mm: 12, grade: 'B' });
    expect(tight.status).toBe('PASS');
    expect(tight.utilization).toBeLessThan(m.utilization);
  });

  it('허용 최대 리브간격을 실제 검토식 역산으로 구한다', () => {
    expect(m.allowableSpacing_mm).toBeCloseTo(246.7, 0);
    const atLimit = checkPanelFace({ designPressure_kNm2: P, ribSpacing_mm: m.allowableSpacing_mm, thickness_mm: 12, grade: 'B' });
    expect(atLimit.utilization).toBeLessThanOrEqual(1.0);
  });
});

// ─────────────────────────────────────────────
describe('STEP 2-2. 유로폼 세로프레임 — 성능값 미확보', () => {
  const m = checkPanelFrame({ designPressure_kNm2: P, panelWidth_mm: 600, waleSpacing_mm: 600 });

  it('결정 가능한 값(부담폭·선하중·지간)은 산출한다', () => {
    expect(m.tributaryWidth_mm).toBe(600);
    expect(m.lineLoad_Nmm).toBeCloseTo(18.0, 10);
    expect(m.span_mm).toBe(600);
  });

  it('KDS 표 2.2-4 의 측면보강재 성능으로 휨·처짐을 검토한다', () => {
    expect(m.spec.steelGrade).toBe('SS410');
    expect(m.section.Z).toBe(3630);
    expect(m.section.I).toBe(118500);
    expect(m.bending.allowable).toBeCloseTo(271, 10);
    expect(m.status).toBe('PASS');
    expect(m.utilization).toBeGreaterThan(0);
  });

  it('전단은 표 2.2-4 에 근거값이 없으므로 검토하지 않는다 (값을 지어내지 않는다)', () => {
    expect(m.shearEvaluated).toBe(false);
    expect(m.shear).toBeUndefined();
    expect(m.shearNote).toMatch(/전단/);
  });
});

// ─────────────────────────────────────────────
describe('STEP 3. 수평 띠장 — 선하중 · 휨 · 전단 · 처짐', () => {
  const m = checkWale({
    designPressure_kNm2: P,
    waleSpacing_mm: 600,
    tieSpacingH_mm: 600,
    pieces: 2,
    grade: 'B',
    ...WALE_STRESS,
  });

  it('띠장 선하중 = 측압 × 띠장이 부담하는 높이(띠장 수직간격)', () => {
    expect(m.tributaryWidth_mm).toBe(600);
    expect(m.totalLineLoad_Nmm).toBeCloseTo(18.0, 10);
  });

  it('2본이 균등 분담하여 1본당 9.0 N/mm 로 검토한다', () => {
    expect(m.pieces).toBe(2);
    expect(m.lineLoad_Nmm).toBeCloseTo(9.0, 10);
    expect(m.lineLoad_Nmm).toBeCloseTo(m.totalLineLoad_Nmm / m.pieces, 12);
  });

  it('지간은 폼타이 수평간격이다 (폼타이가 띠장의 지점)', () => {
    expect(m.span_mm).toBe(600);
    expect(m.spacingLabel).toBe('폼타이 수평간격');
  });

  it('휨 — M = wL²/8 = 405,000 N·mm, fb = M/Z = 105.61 MPa', () => {
    expect(m.M).toBeCloseTo(405000, 6);
    expect(m.bending.actual).toBeCloseTo(105.607, 2);
    expect(m.bending.allowable).toBeCloseTo(190, 10);
    expect(m.bending.status).toBe('PASS');
  });

  it('전단 — V = wL/2 = 2,700 N, fs = k·V/A (원형강관 k=2.0)', () => {
    expect(m.V).toBeCloseTo(2700, 6);
    expect(m.section.shapeFactor_k).toBe(2.0);
    expect(m.shear.actual).toBeCloseTo((2.0 * 2700) / m.section.A, 8);
    expect(m.shear.actual).toBeCloseTo(15.502, 2);
    expect(m.shear.status).toBe('PASS');
  });

  it('처짐 — δ = 5wL⁴/(384EI) = 0.776mm, 허용 min(L/270, 6) = 2.222mm', () => {
    expect(m.delta).toBeCloseTo(0.776, 2);
    expect(m.deflection.allowable).toBeCloseTo(600 / 270, 8);
    expect(m.deflection.status).toBe('PASS');
  });

  it('2본 검토는 "M을 Z×n 으로 나눈 것"과 같은 결과다', () => {
    const totalM = (m.totalLineLoad_Nmm * m.span_mm ** 2) / 8;
    expect(m.bending.actual).toBeCloseTo(totalM / (m.section.Z * m.pieces), 8);
  });

  it('1본이면 응력이 2배가 된다 (본수를 강도 배수로 뭉뚱그리지 않는다)', () => {
    const single = checkWale({ designPressure_kNm2: P, waleSpacing_mm: 600, tieSpacingH_mm: 600, pieces: 1, ...WALE_STRESS });
    expect(single.bending.actual).toBeCloseTo(m.bending.actual * 2, 6);
    expect(single.delta).toBeCloseTo(m.delta * 2, 6);
  });

  it('단면성능은 기하식 derived 이고 허용응력은 preset 항목이다', () => {
    expect(WALE_SECTIONS[0].section_verification).toBe('derived');
    expect(WALE_SECTIONS[0].fb).toBe(181.5);
    expect(WALE_SECTIONS[0].fs).toBe(110);
    expect(WALE_SECTIONS[0].allowable_verification).toBe('preset');
  });
});

describe('STEP 3. 띠장 — 허용응력 기본 프리셋 적용', () => {
  const m = checkWale({ designPressure_kNm2: P, waleSpacing_mm: 600, tieSpacingH_mm: 600, pieces: 2 });

  it('발생 응력과 허용 응력을 정상 비교한다', () => {
    expect(m.bending.actual).toBeCloseTo(105.607, 2);
    expect(m.bending.allowable).toBeCloseTo(181.5, 2);
    expect(m.bending.status).toBe('PASS');
    expect(m.shear.status).toBe('PASS');
  });

  it('허용값이 있는 처짐은 정상 판정한다', () => {
    expect(m.deflection.status).toBe('PASS');
  });

  it('부재 판정은 적정이며 SGT275 프리셋임을 밝힌다', () => {
    expect(m.status).toBe('PASS');
    expect(m.bending.source).toContain('SGT275 프리셋');
  });

  it('처짐이 확정적으로 초과하면 보류가 아니라 부적정이다', () => {
    const long = checkWale({ designPressure_kNm2: P, waleSpacing_mm: 600, tieSpacingH_mm: 1500, pieces: 2 });
    expect(long.deflection.status).toBe('FAIL');
    expect(long.status).toBe('FAIL');
  });
});

// ─────────────────────────────────────────────
describe('STEP 4. 폼타이 — 부담면적 · 작용력 · 허용값', () => {
  const m = checkFormTie({ designPressure_kNm2: P, waleSpacing_mm: 600, tieSpacingH_mm: 600, tieType: 'through16' });

  it('부담면적 = 띠장 수직간격 × 폼타이 수평간격 = 0.36 m²', () => {
    expect(m.tributaryArea_m2).toBeCloseTo(0.36, 10);
    expect(m.tieVerticalSpacing_mm).toBe(600); // 폼타이 수직간격 = 띠장 수직간격
  });

  it('작용 인장력 Ft = P × 부담면적 = 10.8 kN (= 10,800 N)', () => {
    expect(m.tension_kN).toBeCloseTo(10.8, 10);
    expect(m.tension_N).toBeCloseTo(10800, 6);
  });

  it('허용인장하중 = 표 2.4-1 인장하중 ÷ 안전율 2.0 (상수 하드코딩 아님)', () => {
    expect(m.tensileLoad_kN).toBe(72.0);
    expect(m.safetyFactor).toBe(2.0);
    expect(m.allowable_kN).toBeCloseTo(36.0, 10);
    expect(m.allowable_kN).toBeCloseTo(getFormTie('through16').tensileLoad_kN / FORM_TIE_SAFETY_FACTOR.value, 12);
  });

  it('샘플 B 의 4,000 kg (≈39.2 kN) 상수를 쓰지 않는다', () => {
    for (const t of ['flat', 'embedded13', 'separable16', 'through13', 'through16']) {
      const r = checkFormTie({ designPressure_kNm2: P, waleSpacing_mm: 600, tieSpacingH_mm: 600, tieType: t });
      expect(r.allowable_kN).toBeCloseTo(r.tensileLoad_kN / 2, 10);
      expect(r.allowable_kN).not.toBeCloseTo(39.2, 1);
    }
  });

  it('사용률 30% — 적정', () => {
    expect(m.utilization).toBeCloseTo(0.3, 10);
    expect(m.status).toBe('PASS');
  });

  it('평 타이는 표 2.4-1 의 29.4 kN → 허용 14.7 kN 이다', () => {
    const flat = checkFormTie({ designPressure_kNm2: P, waleSpacing_mm: 600, tieSpacingH_mm: 600, tieType: 'flat' });
    expect(flat.tensileLoad_kN).toBeCloseTo(29.4, 10);
    expect(flat.allowable_kN).toBeCloseTo(14.7, 10);
    expect(flat.utilization).toBeCloseTo(10.8 / 14.7, 8);
  });
});

describe('STEP 4. 폼타이 — 적정 → 부적정 경계', () => {
  const at = (s) => checkFormTie({ designPressure_kNm2: P, waleSpacing_mm: 600, tieSpacingH_mm: s, tieType: 'through16' });

  it('사용률 0.90 이하는 적정', () => {
    const r = at(1750);
    expect(r.utilization).toBeCloseTo(0.875, 9);
    expect(r.status).toBe('PASS');
  });

  it('사용률 0.90 초과 1.00 이하는 여유 부족(WARN) — 아직 부적정은 아니다', () => {
    expect(at(1900).utilization).toBeCloseTo(0.95, 9);
    expect(at(1900).status).toBe('WARN');
    const edge = at(2000);
    expect(edge.utilization).toBeCloseTo(1.0, 9);
    expect(edge.status).toBe('WARN');
  });

  it('사용률이 1.00 을 넘는 순간 부적정으로 갈린다', () => {
    const r = at(2050);
    expect(r.utilization).toBeGreaterThan(1.0);
    expect(r.status).toBe('FAIL');
  });

  it('허용 최대 수평간격 역산값이 경계와 일치한다', () => {
    expect(at(600).allowableSpacing_mm).toBeCloseTo(2000, 0);
  });
});

describe('간격을 줄이면 사용률이 감소한다', () => {
  const util = (wale, tie) =>
    checkFormTie({ designPressure_kNm2: P, waleSpacing_mm: wale, tieSpacingH_mm: tie, tieType: 'through16' }).utilization;

  it('폼타이 수평간격 600 → 450 → 300 으로 줄이면 사용률이 단조 감소', () => {
    expect(util(600, 450)).toBeLessThan(util(600, 600));
    expect(util(600, 300)).toBeLessThan(util(600, 450));
  });

  it('띠장 수직간격 600 → 400 으로 줄이면 사용률이 감소', () => {
    expect(util(400, 600)).toBeLessThan(util(600, 600));
    expect(util(400, 600)).toBeCloseTo(util(600, 600) * (400 / 600), 8);
  });

  it('띠장도 간격을 줄이면 응력비가 감소한다', () => {
    const wide = checkWale({ designPressure_kNm2: P, waleSpacing_mm: 600, tieSpacingH_mm: 900, pieces: 2, ...WALE_STRESS });
    const tight = checkWale({ designPressure_kNm2: P, waleSpacing_mm: 600, tieSpacingH_mm: 600, pieces: 2, ...WALE_STRESS });
    expect(tight.utilization).toBeLessThan(wide.utilization);
    expect(tight.bending.actual).toBeLessThan(wide.bending.actual);
  });
});

// ─────────────────────────────────────────────
describe('reviewWall — 전체 흐름과 종합판정', () => {
  const r = reviewWall(BASE);

  it('측압 하나에서 모든 부재가 파생된다', () => {
    expect(r.pressure.designPressure).toBeCloseTo(30, 10);
    expect(r.members.panelFace.lineLoad_Nmm).toBeCloseTo(30 * 1.0, 10);
    expect(r.members.panelFrame.lineLoad_Nmm).toBeCloseTo(30 * 0.6, 10);
    expect(r.members.wale.totalLineLoad_Nmm).toBeCloseTo(30 * 0.6, 10);
    expect(r.members.formTie.tension_kN).toBeCloseTo(30 * 0.36, 10);
  });

  it('판정 가능한 부재가 모델 β 순서로 만들어진다', () => {
    expect(r.memberList.map((m) => m.member)).toEqual(['panelFrame', 'wale', 'formTie', 'euroform']);
    expect(r.referenceList.map((m) => m.member)).toEqual(['panelFace']);
  });

  it('폼타이 수직간격은 띠장 수직간격에서 자동 연동된다', () => {
    expect(r.layout.tieSpacingV_mm).toBe(r.layout.waleSpacing_mm);
  });

  it('한 부재라도 부적정이면 종합판정이 부적정이다', () => {
    const fail = reviewWall({ ...BASE, tieSpacingH_mm: 1400, panelAllowablePressure_kNm2: 40 });
    expect(fail.members.wale.status).toBe('FAIL');
    expect(fail.overall).toBe('FAIL');
    expect(fail.overallLabel).toBe('부적정');
  });

  it('부적정 사유에 부적정 부재와 참고검토 초과를 함께 밝힌다', () => {
    const fail = reviewWall({ ...BASE, tieSpacingH_mm: 1400 });
    expect(fail.overall).toBe('FAIL');
    expect(fail.overallReason).toContain('수평 띠장');
    expect(fail.overallReason).toContain('참고검토');
  });

  it('허용하중 미입력 시 KDS 21 50 00 2.2.4(3) 의 40.0 kN/m² 를 기본값으로 쓴다', () => {
    const ok = reviewWall({ ...BASE, waleSpacing_mm: 600, tieSpacingH_mm: 600, panelAllowablePressure_kNm2: null });
    expect(ok.members.euroform.allowable).toBeCloseTo(40.0, 10);
    expect(ok.members.euroform.userSupplied).toBe(false);
    expect(ok.members.euroform.allowableSource).toContain('2.2.4(3)');
    expect(ok.members.euroform.status).toBe('PASS');
  });

  it('사용자 입력 허용하중이 있으면 그 값이 우선한다', () => {
    const u = reviewWall({ ...BASE, panelAllowablePressure_kNm2: 25 });
    expect(u.members.euroform.allowable).toBeCloseTo(25, 10);
    expect(u.members.euroform.userSupplied).toBe(true);
    expect(u.members.euroform.status).toBe('FAIL');
  });

  it('판정 가능한 부재가 모두 만족해도 참고검토 초과가 있으면 적정으로 표시하지 않는다', () => {
    const ok = reviewWall(BASE);
    expect(ok.memberList.every((m) => m.status === 'PASS' || m.status === 'WARN')).toBe(true);
    expect(ok.members.panelFace.status).toBe('FAIL');
    expect(ok.overall).toBe('EXCEEDS');
    expect(ok.overallLabel).toBe('기준 초과 항목 있음');
    expect(ok.confirmedExceedances).toHaveLength(1);
    expect(ok.confirmedExceedances[0].member).toBe('panelFace');
  });

  it('적정 → 부적정 경계가 종합판정에 반영된다', () => {
    // 참고검토(면판)까지 만족해야 비로소 '적정' 이다 — 리브 간격을 좁혀 초과를 없앤다
    const pass = reviewWall({ ...BASE, tieSpacingH_mm: 600, ribSpacing_mm: 200, panelAllowablePressure_kNm2: 40 });
    const fail = reviewWall({ ...BASE, tieSpacingH_mm: 1400, panelAllowablePressure_kNm2: 40 });
    expect(pass.members.panelFace.status).toBe('PASS');
    expect(pass.overall).toBe('PASS');
    expect(fail.overall).toBe('FAIL');
    expect(fail.strength.failed.length).toBeGreaterThan(0);
  });

  it('적용범위 밖이면 부재검토 결과를 만들지 않는다', () => {
    const out = reviewWall({ ...BASE, wallLongSide_m: 1.5 });
    expect(out.overall).toBe('NOT_APPLICABLE');
    expect(out.members).toBeNull();
    expect(out.memberList).toEqual([]);
    expect(out.layout).toBeNull();
    expect(out.overallReason).toContain('기둥');
  });

  it('MVP 범위 밖 항목을 결과에 명시한다', () => {
    expect(r.scope.excluded.join(' ')).toContain('전도');
    expect(r.scope.loadPathModel).toContain('모델 β');
  });
});

// ─────────────────────────────────────────────
describe('개선안 — 실제 검토함수 역산값만 제시한다', () => {
  const r = reviewWall({ ...BASE, tieSpacingH_mm: 1200, ribSpacing_mm: 200, ...WITH_WALE_STRESS });
  const rec = buildWallRecommendations(r);

  it('띠장 수직간격 · 폼타이 수평간격 · 타설속도를 제시한다', () => {
    expect(rec.items.map((i) => i.key)).toEqual(
      expect.arrayContaining(['waleSpacing', 'tieSpacingH', 'pourRate']),
    );
  });

  it('제시한 폼타이 수평간격으로 다시 검토하면 실제로 만족한다', () => {
    const item = rec.items.find((i) => i.key === 'tieSpacingH');
    expect(item.solvable).toBe(true);
    const retry = reviewWall({ ...r.input, tieSpacingH_mm: item.recommended });
    for (const m of retry.memberList) {
      if (Number.isFinite(m.utilization)) expect(m.utilization, m.label).toBeLessThanOrEqual(1.0);
    }
  });

  it('허용값 경계에서 응력비가 1.0 을 넘지 않는다 (역산식과 검토식이 같다)', () => {
    const item = rec.items.find((i) => i.key === 'tieSpacingH');
    const atLimit = reviewWall({ ...r.input, tieSpacingH_mm: item.allowable });
    const worst = Math.max(
      ...atLimit.memberList.map((m) => (Number.isFinite(m.utilization) ? m.utilization : 0)),
    );
    expect(worst).toBeLessThanOrEqual(1.0 + 1e-6);
  });

  it('줄여야 하는 항목과 여유 있는 항목을 구분한다', () => {
    const tie = rec.items.find((i) => i.key === 'tieSpacingH');
    expect(tie.needsReduction).toBe(true);
    expect(tie.allowable).toBeLessThan(r.input.tieSpacingH_mm);
  });

  it('적용범위 밖에서는 간격 조정안을 제시하지 않는다', () => {
    const out = buildWallRecommendations(reviewWall({ ...BASE, pourRate_mph: 5.0 }));
    expect(out.applicable).toBe(false);
    expect(out.items.every((i) => i.key === 'scope')).toBe(true);
  });

  it('근거값이 모두 확정되면 검토보류 부재가 남지 않는다', () => {
    const rec = buildWallRecommendations(reviewWall(BASE));
    expect(rec.pendingMembers).toHaveLength(0);
  });

  // ── 2026-08 감사 회귀 고정: 개선안 문구의 방향 ──────────────────
  it('간격을 넓힐 여유가 있을 때 "줄어든다"고 쓰지 않는다', () => {
    const rec = buildWallRecommendations(reviewWall(BASE));
    for (const key of ['waleSpacing', 'tieSpacingH']) {
      const it_ = rec.items.find((i) => i.key === key);
      expect(it_.allowable, `${key} 는 여유가 있는 케이스여야 한다`).toBeGreaterThan(it_.current);
      expect(it_.needsReduction).toBe(false);
      expect(it_.hasHeadroom).toBe(true);
      expect(it_.note, `${key}: 증가 케이스인데 감소 문구`).toContain('커져');
      expect(it_.note).not.toContain('함께 줄어');
    }
  });

  it('간격을 줄여야 할 때는 "줄어든다"로 쓴다', () => {
    const tight = reviewWall({ ...BASE, waleSpacing_mm: 1200, tieSpacingH_mm: 1200 });
    const rec = buildWallRecommendations(tight);
    for (const key of ['waleSpacing', 'tieSpacingH']) {
      const it_ = rec.items.find((i) => i.key === key);
      expect(it_.allowable).toBeLessThan(it_.current);
      expect(it_.needsReduction).toBe(true);
      expect(it_.note).toContain('함께 줄어');
      expect(it_.note).not.toContain('커져');
    }
  });

  it('띠장 수직간격 역산은 세로프레임(지간 = 띠장 수직간격)을 포함한다', () => {
    const r = reviewWall(BASE);
    const rec = buildWallRecommendations(r);
    const wale = rec.items.find((i) => i.key === 'waleSpacing');
    // 세로프레임을 빼면 1,031mm 로 과대평가된다 — 포함 시 그보다 작아야 한다
    expect(wale.allowable).toBeLessThan(900);
    expect(wale.allowable).toBeCloseTo(r.members.panelFrame.allowableSpacing_mm, 0);
    expect(wale.govNote).toContain('세로프레임');
  });

  // ── 2026-08 감사 회귀 고정: 타설속도 한계값의 의미 ──────────────
  it('타설속도 한계는 "응력비 유지"가 아니라 "허용 최대 타설속도"로 설명한다', () => {
    const rec = buildWallRecommendations(reviewWall(BASE));
    const rate = rec.items.find((i) => i.key === 'pourRate');
    expect(rate.note).toContain('최대 타설속도');
    expect(rate.note).not.toContain('응력비 유지');
    // 한계 속도에서 실제로 응력비가 1.0 에 도달하는지 검증한다
    const atLimit = reviewWall({ ...BASE, pourRate_mph: rate.allowable });
    expect(atLimit.strength.maxUtilization).toBeCloseTo(1.0, 2);
    // 현재 속도에서는 훨씬 낮다 — 즉 "유지"되지 않는다
    expect(reviewWall(BASE).strength.maxUtilization).toBeLessThan(0.95);
  });

  it('측압이 하한 30·Cw 에 걸려 응력비가 실제로 불변인 구간을 함께 밝힌다', () => {
    const r = reviewWall(BASE);
    const rate = buildWallRecommendations(r).items.find((i) => i.key === 'pourRate');
    expect(rate.flatRate_mph).toBeCloseTo(1.0967, 3);
    // flatRate 이하에서는 설계측압이 정말로 같다
    const lo = reviewWall({ ...BASE, pourRate_mph: 0.5 });
    expect(lo.pressure.designPressure).toBeCloseTo(r.pressure.designPressure, 10);
    // 넘어서면 커진다
    const hi = reviewWall({ ...BASE, pourRate_mph: rate.flatRate_mph + 0.3 });
    expect(hi.pressure.designPressure).toBeGreaterThan(r.pressure.designPressure);
  });
});
