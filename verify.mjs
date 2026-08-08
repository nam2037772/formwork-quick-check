import { review } from './src/engine.js';

// 1. 대표 현장값 실계산 검산
const input1 = {
  slabThickness_mm: 150,
  supportHeight_mm: 3960,
  plywoodThickness_mm: 12,
  joistSection: '84x84',
  joistSpacing_mm: 300,
  bearerSection: '84x84',
  bearerSpacing_mm: 600,
  supportSpacing_mm: 900,
  concreteType: 'normal',
};

const res1 = review(input1);
console.log('=== 1. 기본 실계산 검산 ===');
console.log('콘크리트 자중:', res1.load.concreteLoad, 'kN/m2');
console.log('거푸집 자중:', res1.load.formworkLoad, 'kN/m2');
console.log('작업하중:', res1.load.workLoad, 'kN/m2');
console.log('최종 연직하중:', res1.load.designLoad, 'kN/m2');

console.log('\n[합판]');
console.log('발생 휨/전단/처짐:', res1.members.plywood.M.toFixed(2), '/', res1.members.plywood.V.toFixed(2), '/', res1.members.plywood.delta.toFixed(3));
console.log('허용 휨/전단/처짐:', res1.members.plywood.bending.allowable.toFixed(2), '/', res1.members.plywood.shear.allowable.toFixed(2), '/', res1.members.plywood.deflection.allowable.toFixed(3));

console.log('\n[장선]');
console.log('발생 휨/전단/처짐:', res1.members.joist.M.toFixed(2), '/', res1.members.joist.V.toFixed(2), '/', res1.members.joist.delta.toFixed(3));
console.log('허용 휨/전단/처짐:', res1.members.joist.bending.allowable.toFixed(2), '/', res1.members.joist.shear.allowable.toFixed(2), '/', res1.members.joist.deflection.allowable.toFixed(3));

console.log('\n[멍에]');
console.log('발생 휨/전단/처짐:', res1.members.bearer.M.toFixed(2), '/', res1.members.bearer.V.toFixed(2), '/', res1.members.bearer.delta.toFixed(3));
console.log('허용 휨/전단/처짐:', res1.members.bearer.bending.allowable.toFixed(2), '/', res1.members.bearer.shear.allowable.toFixed(2), '/', res1.members.bearer.deflection.allowable.toFixed(3));

console.log('\n[동바리]');
console.log('부담면적:', res1.members.pipeSupport.tributaryArea_m2, 'm2');
console.log('발생축력:', res1.members.pipeSupport.axialLoad_kN.toFixed(2), 'kN');
console.log('허용압축력:', res1.members.pipeSupport.allowable_kN.toFixed(2), 'kN');
console.log('최종 PASS/FAIL:', res1.overall);

console.log('\n[허용간격 역산]');
console.log('합판 (현재/허용최대/권장):', res1.members.plywood.actualSpacing_mm, '/', res1.members.plywood.allowableSpacing_mm.toFixed(1), '/', res1.members.plywood.recommendedSpacing_mm, '지배:', res1.members.plywood.spacingGoverningCheck, '현재지배:', res1.members.plywood.governingCheck);
console.log('장선 (현재/허용최대/권장):', res1.members.joist.actualSpacing_mm, '/', res1.members.joist.allowableSpacing_mm.toFixed(1), '/', res1.members.joist.recommendedSpacing_mm, '지배:', res1.members.joist.spacingGoverningCheck, '현재지배:', res1.members.joist.governingCheck);
console.log('멍에 (현재/허용최대/권장):', res1.members.bearer.actualSpacing_mm, '/', res1.members.bearer.allowableSpacing_mm.toFixed(1), '/', res1.members.bearer.recommendedSpacing_mm, '지배:', res1.members.bearer.spacingGoverningCheck, '현재지배:', res1.members.bearer.governingCheck);


// 2. 규정 분기 테스트
console.log('\n=== 2. 규정 분기 테스트 ===');

const testCases = [
  { name: '3.5m 분기 - 3.49m', input: { ...input1, supportHeight_mm: 3490 } },
  { name: '3.5m 분기 - 3.50m (NOT_REQUIRED)', input: { ...input1, supportHeight_mm: 3500 } },
  { name: '3.5m 분기 - 3.51m', input: { ...input1, supportHeight_mm: 3510 } },
  { name: '4.0m 분기 - 3.99m', input: { ...input1, supportHeight_mm: 3990 } },
  { name: '4.0m 분기 - 4.00m', input: { ...input1, supportHeight_mm: 4000 } },
  { name: '4.0m 분기 - 4.01m', input: { ...input1, supportHeight_mm: 4010 } },
  { name: '5.0m 분기 - 4.99m', input: { ...input1, supportHeight_mm: 4990 } },
  { name: '5.0m 분기 - 5.00m', input: { ...input1, supportHeight_mm: 5000 } },
  { name: '5.0m 분기 - 5.01m', input: { ...input1, supportHeight_mm: 5010 } },
];

for (const tc of testCases) {
  const r = review(tc.input);
  console.log(`[${tc.name}]`);
  // 파이프서포트 적용불가(4.0m 초과)이면 엔진이 STEP 5·6 을 아예 실행하지 않는다
  if (r.lateralTie === null) {
    console.log(`  파이프서포트: 적용불가 — STEP 5·6 미실행`);
    r.pipeSupportApplicability.reasons.forEach((x) => console.log(`  - 사유: ${x.text}`));
    console.log(`  조치: ${r.pipeSupportApplicability.action}`);
    console.log(`  STEP 5 결과: ${r.members.pipeSupport === undefined ? '없음' : '있음(오류)'}`);
    console.log(`  조립도 layout: ${r.layout === null ? '없음' : '있음(오류)'}`);
  } else {
    console.log(`  수평연결재: ${r.lateralTie.required ? 'REQUIRED' : 'NOT_REQUIRED'} (${r.lateralTie.message})`);
  }
  console.log(`  Scope Within: ${r.scope.withinScope}`);
  if (r.scope.warnings.length > 0) {
    r.scope.warnings.forEach(w => console.log(`  - 경고: ${w.title}`));
  }
}
