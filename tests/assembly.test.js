/**
 * 조립도 렌더링 테스트 (지시서 §19)
 *
 * 조립도는 "그리기만" 하는 모듈이므로 다음 두 가지를 함께 본다.
 *   ① 계산결과의 값이 도면에 그대로 나타나는가
 *   ② 조립도가 계산결과를 건드리지 않는가
 */
import { describe, it, expect } from 'vitest';
import { review } from '../src/engine.js';
import {
  buildAssemblyModel,
  renderAssembly,
  renderAssembly3D,
  renderAssemblySection,
  renderAssemblyPlan,
  renderAssemblyTable,
  renderAssemblyNotice,
  ASSEMBLY_DISCLAIMER,
} from '../src/assembly.js';

/** 지시서 §20 대표조건 */
const BASE = {
  slabThickness_mm: 150,
  supportHeight_mm: 3960,
  plywoodThickness_mm: 12,
  joistSection: '84x84',
  joistSpacing_mm: 300,
  bearerSection: '84x84',
  bearerSpacing_mm: 600,
  supportSpacing_mm: 900,
};

/** 수평연결재 비대상 (3.5m 이하) */
const LOW = { ...BASE, supportHeight_mm: 3200 };

const run = (input) => ({ input, result: review(input) });
const draw = (input) => {
  const { result } = run(input);
  return renderAssembly(input, result);
};

describe('조립도 데이터 — 입력·계산결과를 그대로 읽는다', () => {
  it('대표조건의 값이 모델에 그대로 담긴다', () => {
    const { input, result } = run(BASE);
    const m = buildAssemblyModel(input, result);

    expect(m.slabThickness_mm).toBe(150);
    expect(m.plywoodThickness_mm).toBe(12);
    expect(m.joistSpacing_mm).toBe(300);
    expect(m.bearerSpacing_mm).toBe(600);
    expect(m.supportSpacingX_mm).toBe(900);
    expect(m.supportSpacingY_mm).toBe(600); // 동바리 Y간격 = 멍에간격
    expect(m.supportHeight_mm).toBe(3960);
    expect(m.joistName).toBe('미송 84×84');
    expect(m.bearerName).toBe('미송 84×84');
  });

  it('수평연결재 정보는 엔진의 판정결과를 그대로 옮긴다 (재계산 없음)', () => {
    const { input, result } = run(BASE);
    const m = buildAssemblyModel(input, result);

    expect(m.tie.required).toBe(result.lateralTie.required);
    expect(m.tie.tierCount).toBe(result.lateralTie.tierCount);
    expect(m.tie.directions).toBe(result.lateralTie.directions);
    expect(m.tie.maxTierSpacing_mm).toBe(result.lateralTie.maxTierSpacing_mm);
    expect(m.tie.actualTierSpacing_mm).toBe(result.lateralTie.actualTierSpacing_mm);
  });
});

describe('3D 조립도 (아이소메트릭)', () => {
  const svg = renderAssembly3D(BASE, review(BASE));

  it('외부 3D 라이브러리·WebGL 없이 SVG 다각형만 쓴다', () => {
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('viewBox');
    expect(svg).toContain('<polygon');
    expect(svg).not.toMatch(/<canvas|<img|<foreignObject|<script/);
    // 회전·줌·드래그 없음 → 상호작용 속성이 없어야 한다
    expect(svg).not.toMatch(/onmouse|onclick|onwheel|pointer-events|<animate/);
  });

  it('5개 부재를 모두 식별할 수 있다', () => {
    for (const key of ['slab', 'plywood', 'joist', 'bearer', 'post']) {
      expect(svg, `data-iso="${key}" 누락`).toContain(`data-iso="${key}"`);
    }
    for (const name of ['콘크리트 슬래브', '합판 (거푸집 널)', '장선', '멍에', '파이프서포트']) {
      expect(svg, `부재명 "${name}" 누락`).toContain(name);
    }
  });

  it('부재 개수는 입력한 간격에서 나온다 (동바리 2경간 × 멍에 2경간)', () => {
    const count = (s, key) => (s.match(new RegExp(`data-iso="${key}"`, 'g')) ?? []).length;
    expect(count(svg, 'post')).toBe(9); // 3 × 3 교점
    expect(count(svg, 'bearer')).toBe(3);
    expect(count(svg, 'joist')).toBe(7); // 1,800mm ÷ @300 + 1

    const wide = renderAssembly3D({ ...BASE, joistSpacing_mm: 600 }, review({ ...BASE, joistSpacing_mm: 600 }));
    expect(count(wide, 'joist')).toBe(4);
  });

  it('부재를 뒤에서 앞으로 그려 가림 관계가 맞는다 (슬래브가 마지막)', () => {
    const order = ['post', 'bearer', 'joist', 'plywood', 'slab'];
    const first = order.map((k) => svg.indexOf(`data-iso="${k}"`));
    expect(first.every((v) => v > 0)).toBe(true);
    expect([...first].sort((a, b) => a - b)).toEqual(first);
  });

  it('입력값과 규격·간격이 함께 표시된다', () => {
    expect(svg).toContain('콘크리트 슬래브 t=150');
    expect(svg).toContain('합판 (거푸집 널) t=12');
    expect(svg).toContain('장선 미송 84×84 @300');
    expect(svg).toContain('멍에 미송 84×84 @600');
    expect(svg).toContain('@900 × 600');
    expect(svg).toContain('H=3,960');
    expect(svg).toContain('동바리 @900 (X)');
    expect(svg).toContain('동바리 @600 (Y)');
  });

  it('하중전달 순서를 명시한다', () => {
    expect(svg).toContain('콘크리트 → 합판 → 장선 → 멍에 → 파이프서포트 → 바닥');
  });

  it('입력을 바꾸면 3D 표시값도 따라 바뀐다', () => {
    const changed = {
      ...BASE,
      slabThickness_mm: 200,
      plywoodThickness_mm: 18,
      joistSpacing_mm: 250,
      bearerSpacing_mm: 500,
      supportSpacing_mm: 750,
      supportHeight_mm: 3200,
    };
    const s2 = renderAssembly3D(changed, review(changed));
    expect(s2).toContain('콘크리트 슬래브 t=200');
    expect(s2).toContain('합판 (거푸집 널) t=18');
    expect(s2).toContain('장선 미송 84×84 @250');
    expect(s2).toContain('멍에 미송 84×84 @500');
    expect(s2).toContain('@750 × 500');
    expect(s2).toContain('H=3,200');
  });

  it('도면 요소가 viewBox 밖으로 나가지 않는다 (인쇄에서 잘리지 않음)', () => {
    const cases = [
      BASE,
      { ...BASE, joistSpacing_mm: 150, bearerSpacing_mm: 450, supportSpacing_mm: 450 },
      { ...BASE, joistSpacing_mm: 1200, bearerSpacing_mm: 2000, supportSpacing_mm: 2500 },
      { ...BASE, joistSpacing_mm: 150, bearerSpacing_mm: 1200, supportSpacing_mm: 450 },
    ];
    for (const c of cases) {
      const s2 = renderAssembly3D(c, review(c));
      const [, w, h] = s2.match(/viewBox="0 0 (\d+) (\d+)"/).map(Number);
      for (const g of s2.matchAll(/points="([^"]+)"/g)) {
        for (const pair of g[1].split(' ')) {
          const [x, y] = pair.split(',').map(Number);
          expect(x, JSON.stringify(c)).toBeGreaterThanOrEqual(0);
          expect(x).toBeLessThanOrEqual(w);
          expect(y).toBeGreaterThanOrEqual(0);
          expect(y).toBeLessThanOrEqual(h);
        }
      }
    }
  });

  it('결과 없이 호출해도 깨지지 않는다', () => {
    const empty = renderAssembly3D({}, {});
    expect(empty).toContain('<svg');
    expect(empty).not.toMatch(/undefined|null|NaN|\[object/);
  });
});

describe('단면 조립도', () => {
  const svg = renderAssemblySection(BASE, review(BASE));

  it('SVG 로 출력된다 (외부 라이브러리 없이 native 요소만)', () => {
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('viewBox');
    expect(svg).toMatch(/<rect|<line|<circle|<text/);
    expect(svg).not.toMatch(/<canvas|<img|<foreignObject/);
  });

  it('부재를 위에서 아래로 실제 하중전달 순서대로 배치한다', () => {
    const order = ['콘크리트 슬래브', '합판', '장선', '멍에', '파이프서포트'];
    const positions = order.map((name) => svg.indexOf(name));
    expect(positions.every((p) => p >= 0)).toBe(true);
    // 하중전달 순서 안내문구
    expect(svg).toContain('거푸집 널 → 장선 → 멍에 → 동바리');
  });

  it('장선은 슬래브보다 아래, 멍에보다 위에 그려진다', () => {
    const y = (re) => Number(svg.match(re)[1]);
    const slabTop = y(/y="([\d.]+)"[^>]*fill="url\(#fq-s-conc\)"/);
    const plyTop = y(/y="([\d.]+)"[^>]*fill="#e9ebef"/);
    const joistTop = y(/y="([\d.]+)"[^>]*fill="url\(#fq-s-joist\)"/);
    const bearerTop = y(/y="([\d.]+)"[^>]*fill="url\(#fq-s-bearer\)"/);
    const postTop = y(/data-post="body"[^>]*y="([\d.]+)"/);
    // 슬래브 → 합판 → 장선 → 멍에 → 동바리 (§17 하중전달 순서)
    expect(slabTop).toBeLessThan(plyTop);
    expect(plyTop).toBeLessThan(joistTop);
    expect(joistTop).toBeLessThan(bearerTop);
    expect(bearerTop).toBeLessThan(postTop);
  });

  it('요구된 치수를 모두 표시한다 (§5)', () => {
    expect(svg).toContain('t=150'); // 슬래브 두께
    expect(svg).toContain('t=12'); // 합판 두께
    expect(svg).toContain('미송 84×84'); // 장선·멍에 규격
    expect(svg).toContain('장선 @300'); // 장선 간격
    expect(svg).toContain('@600'); // 멍에 간격
    expect(svg).toContain('@900'); // 파이프서포트 간격
    expect(svg).toContain('H=3,960'); // 동바리 설치높이
  });

  it('동바리 2경간 = 파이프서포트 3본을 그린다', () => {
    expect((svg.match(/data-post="body"/g) ?? [])).toHaveLength(3);
    expect((svg.match(/data-post="head"/g) ?? [])).toHaveLength(3); // 머리판
    expect((svg.match(/data-post="base"/g) ?? [])).toHaveLength(3); // 받침판
  });

  it('장선 단면이 장선간격에 맞춰 반복된다', () => {
    const wide = renderAssemblySection({ ...BASE, joistSpacing_mm: 600 }, review({ ...BASE, joistSpacing_mm: 600 }));
    const count = (s) => (s.match(/data-joist-sec="1"/g) ?? []).length;
    expect(count(svg)).toBe(7); // 동바리 2경간 1,800mm ÷ @300 + 1
    expect(count(wide)).toBe(4); // 1,800mm ÷ @600 + 1
    expect(wide).toContain('장선 @600');
  });
});

describe('수평연결재 표현 — 판정된 경우에만', () => {
  it('설치 대상(3,960mm)이면 단면도에 수평연결재를 그린다', () => {
    const result = review(BASE);
    const svg = renderAssemblySection(BASE, result);

    expect(result.lateralTie.required).toBe(true);
    const ties = svg.match(/data-tie="\d+"/g) ?? [];
    expect(ties).toHaveLength(result.lateralTie.tierCount);
    expect(svg).toContain('수평연결재 X·Y 2방향');
    expect(svg).toContain('높이방향 ≤ 2,000mm');
  });

  it('비대상(3,200mm)이면 수평연결재를 그리지 않는다', () => {
    const result = review(LOW);
    const svg = renderAssemblySection(LOW, result);

    expect(result.lateralTie.required).toBe(false);
    expect(svg).not.toMatch(/data-tie=/);
    expect(svg).not.toContain('수평연결재');
  });

  it('단수는 엔진이 계산한 값과 같다 (조립도가 임의로 정하지 않는다)', () => {
    for (const h of [3600, 3960, 4000]) {
      const input = { ...BASE, supportHeight_mm: h };
      const result = review(input);
      const svg = renderAssemblySection(input, result);
      expect((svg.match(/data-tie="\d+"/g) ?? []).length).toBe(result.lateralTie.tierCount);
    }
  });
});

describe('평면 배치도', () => {
  const svg = renderAssemblyPlan(BASE, review(BASE));

  it('장선과 멍에가 서로 직교한다', () => {
    const joist = svg.match(/data-joist="1" x1="([\d.]+)" y1="([\d.]+)" x2="([\d.]+)" y2="([\d.]+)"/);
    expect(joist).toBeTruthy();
    expect(joist[1]).toBe(joist[3]); // 장선은 세로선 (x 고정)

    const bearer = svg.match(/data-bearer="1" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/);
    expect(bearer).toBeTruthy();
    expect(Number(bearer[3])).toBeGreaterThan(Number(bearer[4])); // 멍에는 가로로 긴 띠
  });

  it('파이프서포트를 원형 기호로 표시한다', () => {
    const supports = svg.match(/data-support="1"/g) ?? [];
    expect(supports).toHaveLength(9); // 3 × 3 교점
    expect(svg).toContain('<circle');
  });

  it('장선·멍에·동바리 간격을 모두 표시한다', () => {
    expect(svg).toContain('장선 @300');
    expect(svg).toContain('멍에 @600');
    expect(svg).toContain('@900');
    expect(svg).toContain('동바리 간격 X');
  });

  it('방향 범례를 색이 아니라 문자·선으로 제공한다 (§8)', () => {
    expect(svg).toContain('장선 방향');
    expect(svg).toContain('멍에 방향');
    expect(svg).toContain('세로방향 ↕');
    expect(svg).toContain('가로방향 ↔');
  });

  it('간격 대소가 화면 좌표에 반영된다 (§9)', () => {
    const xs = [...svg.matchAll(/data-joist="1" x1="([\d.]+)"/g)].map((m) => Number(m[1]));
    const ys = [...svg.matchAll(/data-bearer="1" x="[\d.]+" y="([\d.]+)"/g)].map((m) => Number(m[1]));
    const joistPitch = xs[1] - xs[0]; // 300mm
    const bearerPitch = ys[1] - ys[0]; // 600mm
    expect(bearerPitch).toBeGreaterThan(joistPitch);
  });
});

describe('조립도 설명표 · 면책문구', () => {
  const html = renderAssemblyTable(BASE, review(BASE));

  it('대표조건이 표에 그대로 나온다 (§12)', () => {
    for (const t of [
      '슬래브',
      '150mm',
      '합판',
      '12mm',
      '미송 84×84 @300',
      '미송 84×84 @600',
      '파이프서포트 @900 × 600',
      '3,960mm',
      '설치 대상',
    ]) {
      expect(html, `설명표에 "${t}" 누락`).toContain(t);
    }
  });

  it('수평연결재 비대상이면 그렇게 적는다', () => {
    expect(renderAssemblyTable(LOW, review(LOW))).toContain('설치 대상 아님');
  });

  it('면책문구가 포함된다 (§13)', () => {
    expect(ASSEMBLY_DISCLAIMER).toContain('개념도');
    expect(ASSEMBLY_DISCLAIMER).toContain('대체하지 않습니다');
    expect(draw(BASE)).toContain(ASSEMBLY_DISCLAIMER);
  });

  it('비축척임을 화면에 밝힌다 (§9)', () => {
    expect(draw(BASE)).toContain('현장 조립 개념도 · 비축척');
  });
});

describe('부적정 조건에서도 현재 배치를 그린다 (§11)', () => {
  const BAD = {
    ...BASE,
    slabThickness_mm: 400,
    joistSpacing_mm: 500,
    bearerSpacing_mm: 1200,
    supportSpacing_mm: 1800,
  };

  it('경고와 권장간격을 함께 보여준다', () => {
    const result = review(BAD);
    expect(result.overall).toBe('FAIL');

    const html = renderAssembly(BAD, result);
    expect(html).toContain('거푸집·동바리 조립도');
    expect(html).toContain('⚠ 부적정 입력조건의 배치 개념도');
    expect(html).toContain('권장');
    expect(html).toContain('이하');
  });

  it('경고는 있어도 도면의 배치는 사용자 입력 그대로다 (자동 수정 없음)', () => {
    const html = renderAssembly(BAD, review(BAD));
    expect(html).toContain('@1,800'); // 입력한 동바리간격 그대로
    expect(html).toContain('장선 @500');
    expect(html).toContain('미송 84×84 @1,200');
  });

  it('적정 조건에서는 경고를 띄우지 않는다', () => {
    expect(renderAssemblyNotice(LOW, review(LOW))).toBe('');
    expect(draw(LOW)).not.toContain('조정이 필요합니다');
  });

  it('PASS/FAIL 여부가 도면의 치수를 바꾸지 않는다', () => {
    const pass = review(LOW);
    const fail = review({ ...LOW, slabThickness_mm: 1000 });
    expect(fail.overall).toBe('FAIL');

    const stripped = (svg) => svg.replace(/t=[\d,]+/g, ''); // 슬래브 두께만 다르다
    expect(stripped(renderAssemblySection(LOW, pass))).toBe(
      stripped(renderAssemblySection({ ...LOW, slabThickness_mm: 1000 }, fail)),
    );
  });
});

describe('조립도는 계산에 영향을 주지 않는다 (§18)', () => {
  it('렌더링 전후로 result 객체가 동일하다', () => {
    const result = review(BASE);
    const before = JSON.stringify(result);
    renderAssembly(BASE, result);
    renderAssembly3D(BASE, result);
    renderAssemblySection(BASE, result);
    renderAssemblyPlan(BASE, result);
    expect(JSON.stringify(result)).toBe(before);
  });

  it('렌더링을 거쳐도 review() 결과가 그대로 재현된다', () => {
    const a = JSON.stringify(review(BASE));
    renderAssembly(BASE, review(BASE));
    expect(JSON.stringify(review(BASE))).toBe(a);
  });

  it('입력 객체를 변형하지 않는다', () => {
    const input = { ...BASE };
    renderAssembly(input, review(input));
    expect(input).toEqual(BASE);
  });
});

describe('빈 값 방어 — undefined/null/NaN 을 화면에 내보내지 않는다', () => {
  const forbidden = /undefined|null|NaN|\[object/;

  it('대표조건', () => {
    expect(draw(BASE)).not.toMatch(forbidden);
  });

  it('수평연결재 비대상', () => {
    expect(draw(LOW)).not.toMatch(forbidden);
  });

  it('여러 조건 조합', () => {
    const cases = [
      { ...BASE, joistSection: '45x90', bearerSection: '90x170', plywoodThickness_mm: 18 },
      { ...BASE, supportHeight_mm: 5200, slabThickness_mm: 800 },
      { ...BASE, joistSpacing_mm: 150, bearerSpacing_mm: 450, supportSpacing_mm: 450 },
      { ...BASE, joistSpacing_mm: 1200, bearerSpacing_mm: 2000, supportSpacing_mm: 2500 },
    ];
    for (const c of cases) {
      const html = draw(c);
      expect(html, JSON.stringify(c)).not.toMatch(forbidden);
      expect(html).toContain('<svg');
    }
  });

  it('결과 없이 호출해도 깨지지 않는다', () => {
    const html = renderAssembly({}, {});
    expect(html).toContain('<svg');
    expect(html).not.toMatch(forbidden);
  });
});
