/**
 * 벽체 조립도 — 계산하지 않고 result 를 읽어 그리기만 한다.
 *
 * 확인할 것
 *   ① 필수 부재 5종이 도면에 나타나는가
 *   ② 입력값을 바꾸면 치수 표시도 따라 바뀌는가
 *   ③ 조립도가 값을 재계산하지 않는가 (모델 값 == 엔진 결과)
 */
import { describe, it, expect } from 'vitest';
import { reviewWall } from '../../src/wall/engine-wall.js';
import {
  buildWallAssemblyModel,
  renderWallElevation,
  renderWallSection,
  renderWallAssembly,
  renderWallAssemblyTable,
  WALL_ASSEMBLY_DISCLAIMER,
} from '../../src/wall/assembly-wall.js';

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

describe('조립도 모델 — 엔진 결과를 읽기만 한다', () => {
  const m = buildWallAssemblyModel(result);

  it('배치값이 엔진 layout 과 정확히 같다 (재계산 없음)', () => {
    expect(m.waleSpacing_mm).toBe(result.layout.waleSpacing_mm);
    expect(m.tieSpacingH_mm).toBe(result.layout.tieSpacingH_mm);
    expect(m.tieSpacingV_mm).toBe(result.layout.tieSpacingV_mm);
    expect(m.ribSpacing_mm).toBe(result.layout.ribSpacing_mm);
    expect(m.wallThickness_mm).toBe(result.layout.wallThickness_mm);
    expect(m.wallHeight_mm).toBe(result.layout.wallHeight_m * 1000);
    expect(m.walePieces).toBe(result.layout.walePieces);
  });

  it('부재명은 엔진이 만든 라벨을 그대로 쓴다', () => {
    expect(m.waleLabel).toBe(result.members.wale.spec.label);
    expect(m.tieLabel).toBe(result.members.formTie.tie.label);
    expect(m.panelLabel).toBe(result.panel.label);
  });

  it('띠장 단수는 벽체 높이 ÷ 띠장 수직간격 이다', () => {
    expect(m.waleTierCount).toBe(5); // 3,000 / 600
  });

  it('조립도 생성이 result 를 건드리지 않는다', () => {
    const r = reviewWall(BASE);
    const before = JSON.stringify(r);
    renderWallAssembly(r);
    expect(JSON.stringify(r)).toBe(before);
  });
});

describe('정면도', () => {
  const svg = renderWallElevation(result);

  it('SVG 로 그려지고 접근성 라벨이 있다', () => {
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('assembly-wall-elevation');
    expect(svg).toContain('role="img"');
    expect(svg).toContain('aria-label');
  });

  it('필수 부재가 모두 표시된다', () => {
    for (const name of ['유로폼', '수평 띠장', '폼타이', '콘크리트 벽']) {
      expect(svg, `정면도에 "${name}" 누락`).toContain(name);
    }
  });

  it('두 간격 치수가 표시된다', () => {
    expect(svg).toContain('띠장 @600');
    expect(svg).toContain('폼타이 @600');
    expect(svg).toContain('H=3,000');
  });

  it('부재 요소가 실제로 그려진다 (라벨만 있는 것이 아니다)', () => {
    expect(svg).toContain('data-wall="1"');
    expect(svg).toContain('data-panel-joint="1"');
    expect(svg).toContain('data-wale="1"');
    expect(svg).toContain('data-tie="1"');
  });

  it('하중전달 순서를 도면에 밝힌다', () => {
    expect(svg).toContain('콘크리트 측압 → 유로폼 패널 → 수평 띠장 → 폼타이');
  });

  it('설계 측압을 표시한다', () => {
    expect(svg).toContain('P = 30.00 kN/m²');
  });

  it('undefined / NaN 이 새어나오지 않는다', () => {
    expect(svg).not.toMatch(/undefined|NaN/);
  });
});

describe('수평 단면도', () => {
  const svg = renderWallSection(result);

  it('벽 두께와 양측 유로폼·띠장·관통 폼타이를 보여준다', () => {
    expect(svg).toContain('assembly-wall-section');
    expect(svg).toContain('t=300');
    expect(svg).toContain('양측');
    expect(svg).toContain('벽체 관통');
    expect(svg).toContain('data-wale="1"');
    expect(svg).toContain('data-tie="1"');
  });

  it('띠장 본수를 그림에 반영한다', () => {
    const two = (renderWallSection(result).match(/data-wale="1"/g) ?? []).length;
    const one = (renderWallSection(reviewWall({ ...BASE, walePieces: 1 })).match(/data-wale="1"/g) ?? []).length;
    expect(two).toBe(one * 2);
  });

  it('undefined / NaN 이 새어나오지 않는다', () => {
    expect(svg).not.toMatch(/undefined|NaN/);
  });
});

describe('입력을 바꾸면 도면 치수도 따라 바뀐다', () => {
  const changed = reviewWall({ ...BASE, waleSpacing_mm: 450, tieSpacingH_mm: 300, wallHeight_m: 4.5, wallThickness_mm: 400 });
  const svg = renderWallElevation(changed);

  it('치수 문자열이 새 입력값으로 갱신된다', () => {
    expect(svg).toContain('띠장 @450');
    expect(svg).toContain('폼타이 @300');
    expect(svg).toContain('H=4,500');
    expect(svg).not.toContain('띠장 @600');
  });

  it('띠장 단수가 늘어난다', () => {
    const before = buildWallAssemblyModel(result).waleTierCount;
    const after = buildWallAssemblyModel(changed).waleTierCount;
    expect(after).toBeGreaterThan(before); // 4,500/450 = 10 단
  });

  it('수평 단면도의 벽 두께도 갱신된다', () => {
    expect(renderWallSection(changed)).toContain('t=400');
  });
});

describe('조립도 블록 전체', () => {
  const html = renderWallAssembly(result);

  it('정면도와 수평 단면도 두 장을 담는다', () => {
    expect((html.match(/<svg/g) ?? []).length).toBe(2);
    expect(html).toContain('정면도');
    expect(html).toContain('수평 단면도');
  });

  it('설명표와 면책 안내가 붙는다', () => {
    expect(html).toContain('assembly-table');
    expect(html).toContain(WALL_ASSEMBLY_DISCLAIMER);
    expect(html).toContain('대체하지 않습니다');
  });

  it('설명표 값이 입력값과 일치한다', () => {
    const t = renderWallAssemblyTable(result);
    expect(t).toContain('H=3,000mm · t=300mm');
    expect(t).toContain('강관 Φ48.6×2.4 2본 @600');
    expect(t).toContain('290mm'); // 리브 간격
  });

  it('undefined / NaN 이 없다', () => {
    expect(html).not.toMatch(/undefined|NaN/);
  });
});
