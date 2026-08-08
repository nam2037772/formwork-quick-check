/**
 * 벽체 유로폼 — 수기 검산 대조 로그
 *
 * 대표 입력조건 하나를 손으로 계산한 값과 엔진 결과를 나란히 찍는다.
 * (테스트로도 고정되어 있다 — tests/wall/hand-calculation.test.js)
 */
import { reviewWall, buildWallRecommendations } from './src/wall/engine-wall.js';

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
const P = r.pressure;

console.log('=== 대표조건 ===');
console.log(JSON.stringify(REPRESENTATIVE, null, 2));

console.log('\n=== STEP 1. 설계 측압 ===');
console.log('Cw                :', P.inputs.Cw, `(${P.inputs.Cw_rule})`);
console.log('Cc                :', P.inputs.Cc);
console.log('적용식            :', P.formula.key, P.formula.text);
console.log('공식값 P_f        :', P.formulaPressure.toFixed(4), 'kN/m²   [수기 27.9895]');
console.log('하한 30Cw         :', P.minimumPressure.toFixed(4), 'kN/m²   [수기 30.0000]');
console.log('상한 W·H          :', P.hydrostaticPressure.toFixed(4), 'kN/m²   [수기 72.0000]');
console.log('설계측압 P        :', P.designPressure.toFixed(4), 'kN/m²   [수기 30.0000]');
console.log('지배조건          :', P.governingCase, '/', P.governingLabel, '  [수기 minimum]');
console.log('콘크리트 헤드 H₁  :', P.concreteHead_m.toFixed(4), 'm       [수기 1.2500]');

const face = r.members.panelFace;
console.log('\n=== STEP 2-1. 유로폼 면판 (합판 12mm) ===');
console.log('리브 간격 L       :', face.span_mm, 'mm');
console.log('선하중 w          :', face.lineLoad_Nmm.toFixed(3), 'N/mm   [수기 30.000]');
console.log('M                 :', face.M.toFixed(0), 'N·mm  [수기 315,375]');
console.log('fb / 허용         :', face.bending.actual.toFixed(3), '/', face.bending.allowable.toFixed(2), 'MPa  [수기 13.141 / 16.80]');
console.log('V                 :', face.V.toFixed(0), 'N     [수기 4,350]');
console.log('fs / 허용         :', face.shear.actual.toFixed(3), '/', face.shear.allowable.toFixed(2), 'MPa  [수기 0.544 / 0.63]');
console.log('δ / 허용          :', face.delta.toFixed(3), '/', face.deflection.allowable.toFixed(3), 'mm   [수기 1.744 / 1.074]');
console.log('판정              :', face.status, ' 지배:', face.governingCheck, ' 응력비', (face.utilization * 100).toFixed(1) + '%');
console.log('허용 최대 리브간격:', face.allowableSpacing_mm.toFixed(1), 'mm  [수기 246.6]');

const frame = r.members.panelFrame;
console.log('\n=== STEP 2-2. 유로폼 세로프레임 ===');
console.log('부담폭            :', frame.tributaryWidth_mm, 'mm');
console.log('선하중 w          :', frame.lineLoad_Nmm.toFixed(3), 'N/mm   [수기 18.000]');
console.log('지간 L            :', frame.span_mm, 'mm');
console.log('단면 Z / I        :', frame.section.Z, '/', frame.section.I, ' [KDS 표 2.2-4: 3,630 / 118,500]');
console.log('fb / 허용         :', frame.bending.actual.toFixed(3), '/', frame.bending.allowable.toFixed(2), 'MPa  [수기 223.140 / 271.00]');
console.log('δ / 허용          :', frame.delta.toFixed(3), '/', frame.deflection.allowable.toFixed(3), 'mm  [수기 1.221 / 2.222]');
console.log('전단              : 미검토 (표 2.2-4 에 단면적·허용전단응력 없음)');
console.log('판정              :', frame.status, ' 지배:', frame.governingCheck, ' 응력비', (frame.utilization * 100).toFixed(1) + '%');
console.log('허용 최대 띠장간격:', frame.allowableSpacing_mm.toFixed(1), 'mm');

const euro = r.members.euroform;
console.log('\n=== STEP 2-3. 유로폼 패널 허용하중 ===');
console.log('설계측압 / 허용    :', euro.actual.toFixed(3), '/', euro.allowable.toFixed(2), 'kN/m²  [KDS 2.2.4(3) 40.0]');
console.log('출처              :', euro.allowableSource);
console.log('사용률            :', (euro.utilization * 100).toFixed(1) + '%   판정:', euro.status);

const wale = r.members.wale;
console.log('\n=== STEP 3. 수평 띠장 (강관 Φ48.6×2.4, 2본) ===');
console.log('단면 A / Z / I    :', wale.spec.A.toFixed(2), '/', wale.spec.Z.toFixed(1), '/', wale.spec.I.toFixed(0));
console.log('                    [수기 348.33 / 3,835.0 / 93,189.6]');
console.log('부담폭            :', wale.tributaryWidth_mm, 'mm');
console.log('총 선하중         :', wale.totalLineLoad_Nmm.toFixed(3), 'N/mm  [수기 18.000]');
console.log('1본 분담 w        :', wale.lineLoad_Nmm.toFixed(3), 'N/mm  [수기 9.000]');
console.log('지간 L (폼타이간격):', wale.span_mm, 'mm');
console.log('M (1본)           :', wale.M.toFixed(0), 'N·mm  [수기 405,000]');
console.log('fb                :', wale.bending.actual.toFixed(3), 'MPa   [수기 105.61]  허용:', wale.bending.allowable ?? '미확정');
console.log('V (1본)           :', wale.V.toFixed(0), 'N     [수기 2,700]');
console.log('fs                :', wale.shear.actual.toFixed(3), 'MPa   [수기 15.503]  허용:', wale.shear.allowable ?? '미확정');
console.log('δ / 허용          :', wale.delta.toFixed(3), '/', wale.deflection.allowable.toFixed(3), 'mm  [수기 0.776 / 2.222]');
console.log('판정              :', wale.status, wale.pending ? `— ${wale.pending.title}` : '');

const tie = r.members.formTie;
console.log('\n=== STEP 4. 폼타이 (관통형 Φ16) ===');
console.log('부담면적          :', tie.tributaryArea_m2.toFixed(4), 'm²   [수기 0.3600]');
console.log('작용 인장력 Ft    :', tie.tension_kN.toFixed(3), 'kN   [수기 10.800]');
console.log('                   ', tie.tension_N.toFixed(0), 'N    [수기 10,800]');
console.log('기준 인장하중     :', tie.tensileLoad_kN, 'kN / 안전율', tie.safetyFactor);
console.log('허용인장하중      :', tie.allowable_kN.toFixed(3), 'kN   [수기 36.000]');
console.log('사용률            :', (tie.utilization * 100).toFixed(1) + '%  [수기 30.0%]');
console.log('판정              :', tie.status);
console.log('허용 최대 수평간격:', tie.allowableSpacing_mm.toFixed(1), 'mm  [수기 2,000.0]');

console.log('\n=== 종합판정 ===');
console.log(r.overall, '—', r.overallLabel);
console.log(r.overallReason);
console.log('최대 확정 응력비  :', r.strength.maxUtilization === null ? '—' : (r.strength.maxUtilization * 100).toFixed(1) + '%');
console.log('지배부재          :', r.strength.governingLabel);

console.log('\n=== 개선안 (실제 검토함수 역산) ===');
for (const it of buildWallRecommendations(r).items) {
  console.log(
    `· ${it.label}: 현재 ${it.current}${it.unit} → 허용 ${it.allowable === null ? '—' : Number(it.allowable).toFixed(1)}${it.unit}` +
      ` / 권장 ${it.recommended ?? '—'}${it.unit}`,
  );
  console.log(`  ${it.note}`);
}

// ── 경계 확인 ────────────────────────────────────────────────
console.log('\n=== 측압 분기 경계 ===');
const cases = [
  { name: 'R=2.1 H=4.1 (식1.6-3)', pourRate_mph: 2.1, wallHeight_m: 4.1 },
  { name: 'R=2.1 H=4.2 (식1.6-4)', pourRate_mph: 2.1, wallHeight_m: 4.2 },
  { name: 'R=2.2 H=3.0 (식1.6-4)', pourRate_mph: 2.2, wallHeight_m: 3.0 },
  { name: 'H=1.0 정수압상한', pourRate_mph: 1.0, wallHeight_m: 1.0 },
  { name: 'R=4.6 적용범위 밖', pourRate_mph: 4.6, wallHeight_m: 3.0 },
  { name: '장변 1.5m (기둥)', pourRate_mph: 1.0, wallHeight_m: 3.0, wallLongSide_m: 1.5 },
  { name: '슬럼프 180mm', pourRate_mph: 1.0, wallHeight_m: 3.0, slump_mm: 180 },
];
for (const c of cases) {
  const rr = reviewWall({ ...REPRESENTATIVE, ...c });
  const p = rr.pressure;
  console.log(
    `[${c.name}] applicable=${p.applicable}` +
      (p.applicable
        ? ` 식=${p.formula.key} P=${p.designPressure.toFixed(3)} 지배=${p.governingCase}`
        : ` 사유=${p.blockingReasons.map((x) => x.key).join(',')}`),
  );
}
