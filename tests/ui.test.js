/**
 * @vitest-environment happy-dom
 *
 * UI 스모크 테스트 — 완료 조건(지시서 §20) 확인
 * 슬래브 두께 → 장선 → 멍에 → 동바리 간격 입력 후 [구조검토] 클릭 시
 * 판정과 개선안이 화면에 표시되는지 검증한다.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const html = readFileSync(join(import.meta.dirname, '..', 'index.html'), 'utf-8');
// app.js 는 테스트에서 직접 import 하므로 <script> 태그는 제거하고 마크업만 주입한다
const bodyHtml = html
  .slice(html.indexOf('<body>') + 6, html.indexOf('</body>'))
  .replace(/<script[\s\S]*?<\/script>/g, '');

async function mount() {
  document.body.innerHTML = bodyHtml;
  vi.resetModules(); // app.js 의 초기화 부수효과를 매번 다시 실행
  await import('../src/app.js');
}

const $ = (id) => document.getElementById(id);
const setValue = (id, v) => {
  $(id).value = String(v);
  $(id).dispatchEvent(new Event('input', { bubbles: true }));
};
const submit = () => $('review-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

beforeEach(async () => {
  await mount();
});

describe('화면 초기 상태', () => {
  it('기본 현장 프리셋이 채워져 있다', () => {
    expect($('slabThickness').value).toBe('150');
    expect($('supportHeight').value).toBe('3200');
    expect($('joistSpacing').value).toBe('300');
    expect($('bearerSpacing').value).toBe('600');
    expect($('supportSpacing').value).toBe('900');
    expect($('joistSection').value).toBe('84x84');
    expect($('plywoodThickness').value).toBe('12');
  });

  it('동바리 Y간격은 멍에간격에 자동 연동된다', () => {
    expect($('supportSpacingY').textContent).toBe('600');
    setValue('bearerSpacing', 750);
    expect($('supportSpacingY').textContent).toBe('750');
  });

  it('고급설정은 접혀 있다', () => {
    expect(document.querySelector('details.advanced').open).toBe(false);
  });

  it('결과 영역은 검토 전까지 숨겨져 있다', () => {
    expect($('result').hidden).toBe(true);
  });
});

describe('구조검토 실행', () => {
  it('기본값으로 검토하면 적정 판정이 나온다', () => {
    submit();
    const box = $('result');
    expect(box.hidden).toBe(false);
    expect(box.querySelector('.verdict').className).toContain('PASS');
    expect(box.querySelector('.verdict h2').textContent).toContain('적정');
  });

  it('4개 부재의 판정이 한 화면에 표시된다', () => {
    submit();
    const items = $('result').querySelectorAll('.summary li');
    expect(items).toHaveLength(4);
    const text = $('result').querySelector('.summary').textContent;
    for (const name of ['합판', '장선', '멍에', '파이프서포트']) {
      expect(text).toContain(name);
    }
  });

  it('부재별로 현재 간격과 허용 최대 간격을 함께 보여준다', () => {
    submit();
    const first = $('result').querySelector('.summary li .nums').textContent;
    expect(first).toContain('현재 장선간격');
    expect(first).toContain('허용 최대');
  });

  it('상세 계산 보기에 적용하중·응력·처짐·근거조항이 들어있다', () => {
    submit();
    const details = $('result').querySelector('details.details');
    expect(details).toBeTruthy();
    const t = details.textContent;
    for (const key of [
      '설계 연직하중',
      '부담면적',
      '선하중',
      '최대 휨모멘트',
      '발생 휨응력',
      '허용 휨응력',
      '발생 전단응력',
      '허용 전단응력',
      '계산 처짐',
      '허용 처짐',
      '안전율',
      'KDS 21 50 00',
    ]) {
      expect(t, `상세보기에 "${key}" 누락`).toContain(key);
    }
  });

  it('허용압축력을 압축성능÷안전율 식으로 보여준다 (13.33 상수 아님)', () => {
    submit();
    const t = $('result').querySelector('details.details').textContent;
    expect(t).toContain('40 kN ÷ 3 = 13.33 kN');
  });
});

describe('계산과정 보기', () => {
  const stepBlocks = () => [...$('result').querySelectorAll('details.details .calc-steps')];

  it('STEP 1·2·3·4·5 각각에 계산과정 보기가 붙는다', () => {
    submit();
    expect(stepBlocks()).toHaveLength(5);
    for (const d of stepBlocks()) {
      expect(d.querySelector('summary').textContent).toBe('계산과정 보기');
    }
  });

  it('기본 상태에서는 모두 접혀 있다 (기본 화면이 복잡해지지 않는다)', () => {
    submit();
    expect(stepBlocks().every((d) => d.open === false)).toBe(true);
  });

  it('펼치면 공식 → 값 대입 → 결과 → 판정을 확인할 수 있다', () => {
    submit();
    const details = $('result').querySelector('details.details');
    const plywood = [...details.querySelectorAll('.calc-steps')][1]; // STEP 2. 합판
    plywood.open = true;

    const bending = [...plywood.querySelectorAll('.calc-item')].find((li) =>
      li.querySelector('.calc-label').textContent.includes('휨응력'),
    );
    const dt = [...bending.querySelectorAll('dt')].map((n) => n.textContent);
    expect(dt).toContain('공식');
    expect(dt).toContain('값 대입');
    expect(dt).toContain('결과');
    expect(dt).toContain('허용값');
    expect(dt).toContain('판정');

    const t = bending.textContent;
    expect(t).toContain('fb = M / Z');
    expect(t).toContain('73,125 / 24,000');
    expect(t).toContain('3.047 MPa');
    expect(t).toContain('16.80 MPa');
    expect(t).toContain('3.047 < 16.80');
    expect(t).toContain('응력비 18%');
    expect(t).toContain('적정');
  });

  it('계산과정의 숫자가 기존 결과표의 숫자와 같다', () => {
    submit();
    const details = $('result').querySelector('details.details');
    const step2 = details.textContent.slice(
      details.textContent.indexOf('STEP 2'),
      details.textContent.indexOf('STEP 3'),
    );
    // 결과표(발생 휨응력 3.047 / 계산 처짐 0.433)와 계산과정이 같은 값을 쓴다
    expect((step2.match(/3\.047/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect((step2.match(/0\.433/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });

  it('처짐도 같은 형식으로 공식·허용값·판정을 보여준다', () => {
    submit();
    const t = $('result').querySelector('details.details').textContent;
    expect(t).toContain('δ = 5 w L⁴ / (384 E I)');
    expect(t).toContain('5 × 6.500 × 300⁴ / (384 × 11,000 × 144,000)');
    expect(t).toContain('처짐비');
  });

  it('멍에는 엔진이 실제로 쓴 포락식을 보여준다', () => {
    submit();
    const t = $('result').querySelector('details.details').textContent;
    expect(t).toContain('M = w(L² + s²) / 8');
    expect(t).toContain('3.900 × (900² + 300²) / 8');
  });

  it('4m 초과에서는 STEP 5 계산과정도 만들지 않는다', () => {
    setValue('supportHeight', 4500);
    submit();
    expect(stepBlocks()).toHaveLength(4); // STEP 1 + 합판·장선·멍에
    expect($('result').textContent).not.toContain('허용압축력');
  });

  it('부등호가 문자로 새어나오지 않는다 (이스케이프 확인)', () => {
    submit();
    const html = $('result').querySelector('details.details').innerHTML;
    expect(html).not.toMatch(/<b>3\.047 <(?!\/)/);
    expect($('result').textContent).not.toMatch(/undefined|NaN/);
  });
});

describe('부적정일 때의 안내', () => {
  it('간격이 과대하면 부적정 판정과 개선안을 함께 보여준다', () => {
    setValue('slabThickness', 400);
    setValue('joistSpacing', 500);
    setValue('bearerSpacing', 1200);
    setValue('supportSpacing', 1800);
    submit();

    const box = $('result');
    expect(box.querySelector('.verdict').className).toContain('FAIL');
    expect(box.querySelector('.verdict h2').textContent).toContain('부적정');

    const fixes = box.querySelector('.fixes');
    expect(fixes).toBeTruthy();
    expect(fixes.textContent).toContain('개선안');
    expect(fixes.textContent).toContain('권장');
    expect(fixes.textContent).toContain('이하');
  });
});

describe('수평연결재 — 구조강도와 분리 표시', () => {
  it('3,200mm 에서는 설치 대상 아님으로 표시', () => {
    submit();
    const install = $('result').querySelector('.install');
    expect(install.className).toContain('NOT_REQUIRED');
    expect(install.textContent).toContain('설치 대상 아님');
  });

  it('3,700mm 에서는 설치 필요 + 2방향 + 2m 이내 + 전용 클램프를 안내', () => {
    setValue('supportHeight', 3700);
    submit();

    const install = $('result').querySelector('.install');
    expect(install.className).toContain('REQUIRED');
    expect(install.textContent).toContain('수평연결재 설치 대상');
    // 판정문에는 프로그램 판정기준(3,500mm 이상)만 쓴다 — 법령 문언("초과")과 섞지 않는다
    expect(install.textContent).toContain('동바리 설치높이 3,700mm');
    expect(install.textContent).toContain('본 프로그램 판정기준인 3,500mm 이상');
    expect(install.textContent).not.toContain('3,500mm 초과');
    expect(install.textContent).toContain('2개 방향');
    expect(install.textContent).toContain('2,000mm 이내');
    expect(install.textContent).toContain('전용 클램프');
    expect(install.textContent).toContain('제332조의2');
  });

  it('동바리 압축강도는 적정이면서 수평연결재만 조치 필요로 갈린다', () => {
    setValue('supportHeight', 3700);
    submit();

    const split = $('result').querySelector('.verdict-split').textContent;
    expect(split).toContain('구조강도 검토');
    expect(split).toContain('설치기준 검토');
    expect(split).toContain('조치 필요');

    // 동바리 부재 자체는 적정으로 남는다 (하나의 판정으로 합쳐지지 않음)
    const supportRow = [...$('result').querySelectorAll('.summary li')].at(-1);
    expect(supportRow.className).toContain('PASS');
    expect(supportRow.textContent).toContain('적정');
  });
});

describe('보고서 정합성 — 개요·조립도·상세계산이 같은 값을 쓴다', () => {
  it('검토 개요의 배치값이 입력값·조립도와 일치한다', () => {
    setValue('joistSpacing', 300);
    setValue('bearerSpacing', 600);
    setValue('supportSpacing', 900);
    submit();

    const overview = $('result').querySelector('.overview').textContent;
    // 장선은 자기 배치간격(@300)이지, 자신이 건너지르는 멍에간격(600)이 아니다
    expect(overview).toContain('장선 미송 84×84 @300mm');
    expect(overview).toContain('멍에 미송 84×84 @600mm');
    expect(overview).toContain('@900mm × 600mm');
    expect(overview).not.toMatch(/undefined|NaN/);

    const assembly = $('result').querySelector('details.assembly').textContent;
    expect(assembly).toContain('장선 @300');
    expect(assembly).toContain('미송 84×84 @600');
    expect(assembly).toContain('@900 × 600');
  });

  it('입력을 바꾸면 개요가 따라 바뀐다 (하드코딩·한 단계 밀림 없음)', () => {
    setValue('joistSpacing', 250);
    setValue('bearerSpacing', 500);
    setValue('supportSpacing', 750);
    submit();

    const overview = $('result').querySelector('.overview').textContent;
    expect(overview).toContain('장선 미송 84×84 @250mm');
    expect(overview).toContain('멍에 미송 84×84 @500mm');
    expect(overview).toContain('@750mm × 500mm');
  });

  it('STEP 1 근거에 같은 조항이 두 번 나오지 않는다', () => {
    submit();
    const details = $('result').querySelector('details.details').textContent;
    const step1 = details.slice(details.indexOf('STEP 1'), details.indexOf('STEP 2'));
    const line = step1.slice(step1.indexOf('근거:'));
    const clauses = line
      .replace(/^근거:\s*/, '')
      .split('·')
      .map((s) => s.trim())
      .filter(Boolean);
    expect(clauses.length).toBe(new Set(clauses).size);
    expect(clauses).toContain('KDS 21 50 00 1.6.2');
    expect(clauses).toContain('KDS 21 10 00 3.3.1');
  });

  it('수평연결재 기준 문언이 보고서 앞뒤에서 일치한다 (법령=초과 / KCS=이상)', () => {
    setValue('supportHeight', 3700);
    submit();
    const t = $('result').textContent;

    // 법령은 "초과", KCS 는 "이상" — 원문 문언을 임의로 바꾸지 않는다
    // (조항번호는 KCS 14 20 12 3.2.1(6). 3.4는 "현장 품질관리"이므로 오기였다)
    expect(t).toContain('산업안전보건기준에 관한 규칙 제332조의2 제1호 다목 (3.5m 초과)');
    expect(t).toContain('KCS 14 20 12 3.2.1(6) (3.5m 이상)');

    // 판정기준(프로그램 정책)은 근거 원문과 분리해 표기하고, 보고서 앞뒤가 같아야 한다
    expect(t).toContain('설치높이 3,500mm 이상 → 수평연결재 설치 대상');
    expect(t).toContain('안전측인 KCS 기준(3.5m 이상)을 판정정책으로 적용합니다');
    expect(t).not.toContain('법령 원문에 따라 3,500mm 초과를 적용합니다');
  });

  it('보고서 전체에 undefined / NaN 이 없다', () => {
    setValue('supportHeight', 3700);
    submit();
    expect($('result').textContent).not.toMatch(/undefined|NaN/);
  });
});

describe('보고서 제작정보 표시', () => {
  it('꼬리말에 제작·운영 주체를 한 줄로 표시한다', () => {
    const line = document.querySelector('footer .produced-by');
    expect(line).toBeTruthy();
    expect(line.textContent.trim()).toBe('제작 · 운영 : 아인산업');
  });

  it('전문 구조검토자가 작성·검토한 문서로 오인될 표현을 쓰지 않는다', () => {
    submit();
    const doc = document.body.textContent;
    for (const banned of ['작성자', '검토자', '구조검토자', '구조기술사', '기술사']) {
      expect(doc, `금지 표현 "${banned}" 사용됨`).not.toContain(banned);
    }
  });

  it('제작정보는 적용범위·한계 안내문과 별개의 줄로 구분된다', () => {
    const footer = document.querySelector('footer');
    const produced = footer.querySelector('.produced-by');
    const disclaimer = footer.querySelector('.disclaimer');

    expect(disclaimer).toBeTruthy();
    expect(produced.contains(disclaimer)).toBe(false);
    expect(disclaimer.contains(produced)).toBe(false);
    // 안내문이 제작정보보다 앞에 온다 (제작정보가 안내문을 밀어내지 않는다)
    expect(disclaimer.compareDocumentPosition(produced) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // 기존 안내문 유지
    expect(disclaimer.textContent).toContain('간편 확인용');
    expect(disclaimer.textContent).toContain('자격을 갖춘 기술자의 구조계산서 검토');
    expect(footer.textContent).toContain('적용 기준:');
  });

  it('조립도의 "대체하지 않습니다" 안내문은 그대로 유지된다', () => {
    submit();
    expect($('result').textContent).toContain('설계도서·시공상세도 또는 전문 구조도면을 대체하지 않습니다');
  });
});

describe('조립도 보기', () => {
  it('상세 계산 보기와 별개의 접힌 영역으로 나타난다', () => {
    submit();
    const box = $('result');
    const assembly = box.querySelector('details.assembly');
    expect(assembly).toBeTruthy();
    expect(assembly.open).toBe(false);
    expect(assembly.querySelector('summary').textContent).toContain('거푸집·동바리 조립도');
    expect(assembly).not.toBe(box.querySelector('details.details'));
  });

  it('개선안 다음, 상세 계산 보기 앞에 놓인다', () => {
    setValue('slabThickness', 400);
    setValue('supportSpacing', 1800);
    submit();
    const kids = [...$('result').children];
    const idx = (sel) => kids.findIndex((n) => n.matches(sel));
    expect(idx('.fixes')).toBeLessThan(idx('details.assembly'));
    expect(idx('details.assembly')).toBeLessThan(idx('details.details'));
  });

  it('3D 조립도·단면 조립도·평면 배치도가 각각 SVG 로 들어있다', () => {
    submit();
    const assembly = $('result').querySelector('details.assembly');
    expect(assembly.querySelectorAll('svg')).toHaveLength(3);
    expect(assembly.querySelector('.assembly-3d')).toBeTruthy();
    expect(assembly.querySelector('.assembly-section')).toBeTruthy();
    expect(assembly.querySelector('.assembly-plan')).toBeTruthy();
    expect(assembly.textContent).toContain('현장 조립 개념도 · 비축척');
    expect(assembly.textContent).toContain('대체하지 않습니다');
  });

  it('도면 순서는 3D → 단면 → 평면 이다', () => {
    submit();
    const svgs = [...$('result').querySelectorAll('details.assembly svg')];
    expect(svgs.map((n) => n.getAttribute('class').split(' ')[1])).toEqual([
      'assembly-3d',
      'assembly-section',
      'assembly-plan',
    ]);
  });

  it('3D 조립도에 5개 부재가 입력값과 함께 표시된다', () => {
    setValue('supportHeight', 3960);
    submit();
    const svg = $('result').querySelector('.assembly-3d');
    const t = svg.textContent;
    for (const name of ['콘크리트 슬래브', '합판', '장선', '멍에', '파이프서포트']) {
      expect(t, `3D 조립도에 "${name}" 누락`).toContain(name);
    }
    expect(t).toContain('t=150');
    expect(t).toContain('@300');
    expect(t).toContain('@600');
    expect(t).toContain('@900');
    expect(t).toContain('H=3,960');
    expect(t).not.toMatch(/undefined|NaN/);
  });

  it('화면에 입력한 값이 그대로 조립도에 나온다', () => {
    setValue('supportHeight', 3960);
    submit();
    const t = $('result').querySelector('details.assembly').textContent;
    expect(t).toContain('t=150');
    expect(t).toContain('장선 @300');
    expect(t).toContain('미송 84×84 @600');
    expect(t).toContain('@900');
    expect(t).toContain('H=3,960');
    expect(t).toContain('3,960mm');
    expect(t).not.toMatch(/undefined|NaN/);
  });

  it('수평연결재는 설치 대상일 때만 조립도에 나타난다', () => {
    submit(); // 3,200mm — 비대상
    expect($('result').querySelector('details.assembly').textContent).not.toContain('수평연결재 X·Y');

    setValue('supportHeight', 3960);
    submit();
    expect($('result').querySelector('details.assembly').textContent).toContain('수평연결재 X·Y 2방향');
  });
});

describe('적용범위 경고', () => {
  it('4m 초과 또는 5m 이상이면 최상단에 범위 초과 경고를 띄운다', () => {
    setValue('supportHeight', 5200);
    submit();
    const warn = $('result').querySelector('.scope-warning');
    expect(warn).toBeTruthy();
    expect(warn.textContent).toContain('시스템동바리 사용 의무');
    expect(warn.textContent).toContain('파이프서포트를 사용할 수 없으며');
    expect(warn.textContent).toContain('KCS 14 20 12');
  });

  it('6m 초과이어도 4m 초과 경고가 우선 적용되어 안내한다', () => {
    setValue('supportHeight', 6500);
    submit();
    expect($('result').querySelector('.scope-warning').textContent).toContain('시스템동바리');
  });
});

// ─────────────────────────────────────────────
// 파이프서포트 적용불가 — 보고서에 모순이 남지 않아야 한다
// ─────────────────────────────────────────────
describe('4m 초과 — 파이프서포트 결과가 보고서에서 완전히 사라진다', () => {
  const render4500 = () => {
    setValue('supportHeight', 4500);
    submit();
    return $('result');
  };

  it('종합판정은 부적정이고, 사유와 조치가 명시된다', () => {
    const box = render4500();
    expect(box.querySelector('.verdict').className).toContain('FAIL');
    expect(box.querySelector('.verdict h2').textContent).toContain('부적정');
    expect(box.textContent).toContain('파이프서포트 설치높이 4,500mm가 적용한계 4,000mm를 초과합니다');
    expect(box.textContent).toContain('시스템동바리로 변경한 후 별도의 구조검토를 받으십시오');
  });

  it('STEP 5(압축검토)·STEP 6(수평연결재) 결과를 출력하지 않는다', () => {
    const t = render4500().textContent;
    expect(t).not.toContain('STEP 5. 파이프서포트');
    expect(t).not.toContain('STEP 6-1');
    expect(t).not.toContain('허용압축력');
    expect(t).not.toContain('발생축력');
    expect(t).toContain('STEP 5·6. 파이프서포트 — 검토하지 않음');
  });

  it('파이프서포트 조립도를 생성하지 않는다', () => {
    const box = render4500();
    expect(box.querySelector('details.assembly')).toBeNull();
    expect(box.querySelectorAll('.assembly-svg')).toHaveLength(0);
  });

  it('"파이프서포트 적정" / "수평연결재 n단" 같은 모순 문구가 없다', () => {
    const t = render4500().textContent;
    expect(t).not.toContain('파이프서포트 (강관 단품동바리)');
    expect(t).not.toContain('수평연결재 설치 대상');
    expect(t).not.toMatch(/수평연결재[^]{0,40}단 \(/);
    // 부재 요약에는 합판·장선·멍에 3개만 남는다
    expect(render4500().querySelectorAll('.summary li')).toHaveLength(3);
  });

  it('개선안은 "시스템동바리로 변경" 하나뿐이다 — 간격 조정안을 제시하지 않는다', () => {
    const fixes = render4500().querySelector('.fixes');
    expect(fixes.querySelectorAll('.fix')).toHaveLength(1);
    expect(fixes.textContent).toContain('시스템동바리');
    expect(fixes.textContent).not.toContain('동바리간격을');
  });

  it('보고서 전체에 undefined / NaN 이 없다', () => {
    expect(render4500().textContent).not.toMatch(/undefined|NaN/);
  });

  it('슬래브 1m 초과에서도 같은 처리를 한다', () => {
    setValue('slabThickness', 1200);
    submit();
    const box = $('result');
    expect(box.textContent).toContain('슬래브 두께 1,200mm가 적용한계 1,000mm를 초과합니다');
    expect(box.querySelector('details.assembly')).toBeNull();
    expect(box.textContent).not.toContain('STEP 5. 파이프서포트');
  });
});

describe('입력 검증', () => {
  it('필수값이 비어 있으면 안내 문구를 표시하고 계산하지 않는다', () => {
    setValue('slabThickness', '');
    submit();
    const box = $('result');
    expect(box.textContent).toContain('슬래브 두께');
    expect(box.querySelector('.verdict')).toBeNull();
  });
});

describe('기본값 버튼', () => {
  it('입력을 되돌리고 결과를 숨긴다', () => {
    setValue('slabThickness', 400);
    submit();
    expect($('result').hidden).toBe(false);

    $('reset-btn').dispatchEvent(new Event('click', { bubbles: true }));
    expect($('slabThickness').value).toBe('150');
    expect($('result').hidden).toBe(true);
  });
});
