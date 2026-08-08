/**
 * 경계값 고정 테스트
 *
 * 높이·두께 경계에서 `>` 와 `>=` 중 무엇을 쓰는지를 코드가 아니라 **테스트로 고정**한다.
 * 이 파일이 깨지면 판정정책이 바뀐 것이므로, 코드가 아니라 근거부터 다시 확인해야 한다.
 *
 * ── 고정하는 두 경계 ──────────────────────────────────────────
 * ① 수평연결재 3,500mm : **이상**(>=) — 프로그램 판정정책
 *    · 산업안전보건기준에 관한 규칙 제332조의2 제1호 다목 : "3.5미터를 초과"
 *    · KCS 14 20 12 3.2.1(6)                            : "3.5 m 이상"
 *    → 두 근거의 문언이 다르므로 안전측인 KCS(이상)를 판정정책으로 채택한다.
 *      법령 원문 문언은 sources 에 "초과" 그대로 보존한다(임의 수정 금지).
 *
 * ② 파이프서포트 적용한계 4,000mm / 슬래브 1,000mm : **초과**(>) — 원문 그대로
 *    · KCS 14 20 12 3.2.1(8) : "설치높이가 4.0 m를 **초과**하거나 슬래브 두께가 1 m를 **초과**하는 경우"
 *    → 정확히 4,000mm·1,000mm 는 적용 가능. 4,001mm·1,001mm 부터 적용불가.
 */
import { describe, it, expect } from 'vitest';
import { review, buildRecommendations, checkLateralTies, checkPipeSupportApplicability } from '../src/engine.js';
import { LATERAL_TIE_RULE, SCOPE_LIMITS } from '../src/standards.js';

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

const at = (over) => review({ ...BASE, ...over });

// ─────────────────────────────────────────────────────────────
// ① 수평연결재 — 3,500mm "이상"(>=)
// ─────────────────────────────────────────────────────────────
describe('경계 3,500mm — 수평연결재는 "이상"(>=) 으로 판정한다', () => {
  it('판정정책이 gte 로 선언되어 있다 (임의 변경 방지)', () => {
    expect(LATERAL_TIE_RULE.thresholdHeight_mm).toBe(3500);
    expect(LATERAL_TIE_RULE.thresholdComparison).toBe('gte');
  });

  it('A. 3,499mm → 설치 대상 아님', () => {
    const r = at({ supportHeight_mm: 3499 });
    expect(r.lateralTie.required).toBe(false);
    expect(r.lateralTie.status).toBe('NOT_REQUIRED');
    expect(r.lateralTie.tierCount).toBe(0);
    expect(r.installation.status).toBe('OK');
    expect(r.overall).toBe('PASS'); // 구조강도 적정 + 설치기준 해당없음
  });

  it('B. 3,500mm → 설치 대상 (정확히 경계값부터)', () => {
    const r = at({ supportHeight_mm: 3500 });
    expect(r.lateralTie.required).toBe(true);
    expect(r.lateralTie.status).toBe('REQUIRED');
    expect(r.lateralTie.tierCount).toBeGreaterThanOrEqual(1);
    expect(r.installation.status).toBe('ACTION_REQUIRED');
    expect(r.overall).toBe('WARN');
  });

  it('경계 직전/직후가 뒤집히지 않는다 (3,499 → false / 3,500 → true)', () => {
    expect(checkLateralTies({ supportHeight_mm: 3499 }).required).toBe(false);
    expect(checkLateralTies({ supportHeight_mm: 3499.999 }).required).toBe(false);
    expect(checkLateralTies({ supportHeight_mm: 3500 }).required).toBe(true);
    expect(checkLateralTies({ supportHeight_mm: 3500.001 }).required).toBe(true);
  });

  it('판정문에 법령 문언("초과")을 섞지 않는다 — 판정기준은 "3,500mm 이상"', () => {
    const req = checkLateralTies({ supportHeight_mm: 3500 });
    const not = checkLateralTies({ supportHeight_mm: 3490 });

    expect(req.message).toContain('본 프로그램 판정기준인 3,500mm 이상');
    expect(not.message).toContain('본 프로그램 판정기준인 3,500mm 미만');
    for (const m of [req.message, not.message]) {
      expect(m).not.toContain('3.5m 초과');
      expect(m).not.toContain('3,500mm 초과');
    }

    // 근거 원문은 그대로 보존한다 (법령="초과", KCS="이상")
    expect(req.sources).toContain('산업안전보건기준에 관한 규칙 제332조의2 제1호 다목 (3.5m 초과)');
    expect(req.sources).toContain('KCS 14 20 12 3.2.1(6) (3.5m 이상)');
  });
});

// ─────────────────────────────────────────────────────────────
// ② 파이프서포트 적용한계 — 4,000mm "초과"(>)
// ─────────────────────────────────────────────────────────────
describe('경계 4,000mm — 파이프서포트 적용한계는 "초과"(>) 로 판정한다', () => {
  it('한계값이 원문 그대로 선언되어 있다', () => {
    expect(SCOPE_LIMITS.systemSupportHeight_mm).toBe(4000);
    expect(SCOPE_LIMITS.systemSupportSlabThickness_mm).toBe(1000);
  });

  it('C. 4,000mm → 파이프서포트 적용 가능 + 수평연결재 설치 대상', () => {
    const r = at({ supportHeight_mm: 4000 });

    expect(r.pipeSupportApplicability.applicable).toBe(true);
    expect(r.members.pipeSupport).toBeDefined(); // STEP 5 실행됨
    expect(r.lateralTie.required).toBe(true); // STEP 6 실행됨, 4,000 ≥ 3,500
    expect(r.lateralTie.tierCount).toBe(1);
    expect(r.layout).not.toBeNull(); // 조립도 생성 가능
    expect(r.scope.withinScope).toBe(true);
    expect(r.overall).toBe('WARN'); // 구조강도 적정, 수평연결재만 조치 필요
  });

  it('D. 4,001mm → 적용불가: STEP 5·6 및 조립도 결과가 생성되지 않는다', () => {
    const r = at({ supportHeight_mm: 4001 });

    expect(r.pipeSupportApplicability.applicable).toBe(false);
    expect(r.pipeSupportApplicability.reasons[0].text).toBe(
      '파이프서포트 설치높이 4,001mm가 적용한계 4,000mm를 초과합니다.',
    );

    // STEP 5 — 압축검토 결과 없음 (키 자체가 없다)
    expect(r.members.pipeSupport).toBeUndefined();
    expect('pipeSupport' in r.members).toBe(false);

    // STEP 6 — 수평연결재 결과 없음
    expect(r.lateralTie).toBeNull();
    expect(r.installation.status).toBe('NOT_EVALUATED');
    expect(r.installation.items).toHaveLength(0);

    // 조립도 — 동바리 배치가 확정되지 않으므로 layout 자체를 주지 않는다
    expect(r.layout).toBeNull();

    // 종합판정 — 부적정 / 적용범위 초과
    expect(r.overall).toBe('FAIL');
    expect(r.strength.status).toBe('NOT_APPLICABLE');
    expect(r.overallReason).toContain('적용한계 4,000mm를 초과');
    expect(r.overallReason).toContain('시스템동바리로 변경');
  });

  it('D. 4,001mm → 개선안은 "시스템동바리로 변경" 하나뿐이다', () => {
    const fixes = buildRecommendations(at({ supportHeight_mm: 4001 }));
    expect(fixes).toHaveLength(1);
    expect(fixes[0].member).toBe('systemSupport');
    expect(fixes[0].action).toBe(SCOPE_LIMITS.systemSupportAction);
    // 간격 조정 개선안이 섞이지 않는다
    expect(fixes.some((f) => f.spacingLabel)).toBe(false);
  });

  it('3,999 / 4,000 / 4,001 이 뒤집히지 않는다', () => {
    const applicable = (h) =>
      checkPipeSupportApplicability({ supportHeight_mm: h, slabThickness_mm: 150 }).applicable;
    expect(applicable(3999)).toBe(true);
    expect(applicable(4000)).toBe(true); // 정확히 4.0m 는 "초과"가 아니다
    expect(applicable(4000.001)).toBe(false);
    expect(applicable(4001)).toBe(false);
  });
});

describe('경계 1,000mm — 슬래브 두께 적용한계도 "초과"(>)', () => {
  it('슬래브 1,000mm → 파이프서포트 적용 가능', () => {
    const r = at({ slabThickness_mm: 1000 });
    expect(r.pipeSupportApplicability.applicable).toBe(true);
    expect(r.members.pipeSupport).toBeDefined();
    expect(r.lateralTie).not.toBeNull();
    expect(r.layout).not.toBeNull();
  });

  it('슬래브 1,001mm → 적용불가, STEP 5·6·조립도 결과 없음', () => {
    const r = at({ slabThickness_mm: 1001 });
    expect(r.pipeSupportApplicability.applicable).toBe(false);
    expect(r.pipeSupportApplicability.reasons[0].text).toBe(
      '슬래브 두께 1,001mm가 적용한계 1,000mm를 초과합니다.',
    );
    expect(r.members.pipeSupport).toBeUndefined();
    expect(r.lateralTie).toBeNull();
    expect(r.layout).toBeNull();
    expect(r.overall).toBe('FAIL');
  });

  it('999 / 1,000 / 1,001 이 뒤집히지 않는다', () => {
    const applicable = (t) =>
      checkPipeSupportApplicability({ supportHeight_mm: 3200, slabThickness_mm: t }).applicable;
    expect(applicable(999)).toBe(true);
    expect(applicable(1000)).toBe(true);
    expect(applicable(1000.001)).toBe(false);
    expect(applicable(1001)).toBe(false);
  });

  it('높이·두께가 동시에 초과하면 사유를 둘 다 적는다', () => {
    const r = at({ supportHeight_mm: 4500, slabThickness_mm: 1200 });
    expect(r.pipeSupportApplicability.reasons).toHaveLength(2);
    expect(r.overallReason).toContain('설치높이 4,500mm');
    expect(r.overallReason).toContain('슬래브 두께 1,200mm');
  });
});

// ─────────────────────────────────────────────────────────────
// 두 경계가 서로 간섭하지 않는지 (3.5m 판정이 4m 관문을 넘어오지 못한다)
// ─────────────────────────────────────────────────────────────
describe('두 경계의 우선순위 — 적용한계가 항상 먼저다', () => {
  it('4m 초과이면 3.5m 이상이더라도 수평연결재 결과를 만들지 않는다', () => {
    for (const h of [4001, 4500, 5000, 6500]) {
      const r = at({ supportHeight_mm: h });
      expect(r.lateralTie, `${h}mm`).toBeNull();
      expect(r.members.pipeSupport, `${h}mm`).toBeUndefined();
      expect(r.overall, `${h}mm`).toBe('FAIL');
    }
  });

  it('3,500~4,000mm 구간에서는 정상적으로 둘 다 수행한다', () => {
    for (const h of [3500, 3700, 3960, 4000]) {
      const r = at({ supportHeight_mm: h });
      expect(r.pipeSupportApplicability.applicable, `${h}mm`).toBe(true);
      expect(r.members.pipeSupport.status, `${h}mm`).toBe('PASS');
      expect(r.lateralTie.required, `${h}mm`).toBe(true);
    }
  });
});
