/**
 * @vitest-environment happy-dom
 *
 * 벽체 유로폼 UI 스모크 테스트
 * 검토 대상 전환 → 입력 → [구조검토] → 보고서 표시까지 확인한다.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const html = readFileSync(join(import.meta.dirname, '..', '..', 'index.html'), 'utf-8');
const bodyHtml = html
  .slice(html.indexOf('<body>') + 6, html.indexOf('</body>'))
  .replace(/<script[\s\S]*?<\/script>/g, '');

async function mount() {
  document.body.innerHTML = bodyHtml;
  vi.resetModules();
  await import('../../src/app.js');
}

const $ = (id) => document.getElementById(id);
const setValue = (id, v) => {
  $(id).value = String(v);
  $(id).dispatchEvent(new Event('input', { bubbles: true }));
};
const click = (id) => $(id).dispatchEvent(new Event('click', { bubbles: true }));
const submitWall = () => $('wall-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

beforeEach(async () => {
  await mount();
});

describe('검토 대상 전환', () => {
  it('처음에는 슬래브 화면이 열려 있다', () => {
    expect($('slab-panel').hidden).toBe(false);
    expect($('wall-panel').hidden).toBe(true);
    expect($('mode-slab').className).toContain('is-active');
  });

  it('벽체 유로폼을 누르면 벽체 입력만 나타난다', () => {
    click('mode-wall');
    expect($('slab-panel').hidden).toBe(true);
    expect($('wall-panel').hidden).toBe(false);
    expect($('mode-wall').getAttribute('aria-selected')).toBe('true');
    expect($('mode-slab').getAttribute('aria-selected')).toBe('false');
  });

  it('다시 슬래브로 돌아올 수 있고 슬래브 입력은 그대로다', () => {
    click('mode-wall');
    click('mode-slab');
    expect($('slab-panel').hidden).toBe(false);
    expect($('slabThickness').value).toBe('150');
  });
});

describe('벽체 화면 초기 상태', () => {
  it('현장 프리셋이 채워져 있다', () => {
    expect($('wallHeight').value).toBe('3');
    expect($('wallPourRate').value).toBe('1');
    expect($('wallTemperature').value).toBe('20');
    expect($('wallWaleSpacing').value).toBe('600');
    expect($('wallTieSpacingH').value).toBe('600');
    expect($('wallRibSpacing').value).toBe('290');
    expect($('wallTieType').value).toBe('through16');
  });

  it('폼타이 수직간격은 띠장 수직간격에 자동 연동된다', () => {
    expect($('wallTieSpacingV').textContent).toBe('600');
    setValue('wallWaleSpacing', 450);
    expect($('wallTieSpacingV').textContent).toBe('450');
  });

  it('유로폼 규격을 바꾸면 리브 간격 기준값이 따라온다', () => {
    $('wallPanel').value = 'generic-300x1200';
    $('wallPanel').dispatchEvent(new Event('change', { bubbles: true }));
    expect($('wallRibSpacing').value).toBeTruthy();
  });

  it('결과 영역은 검토 전까지 숨겨져 있다', () => {
    expect($('wall-result').hidden).toBe(true);
  });

  it('띠장 허용응력은 비어 있고 적용될 프리셋 값을 알린다', () => {
    expect($('wallWaleFb').value).toBe('');
    expect($('wallWaleFb').placeholder).toContain('181.5');
    expect($('wallWaleFb').placeholder).toContain('SGT275');
  });
});

describe('벽체 구조검토 실행', () => {
  it('기본값으로 검토하면 보고서가 표시된다', () => {
    submitWall();
    const box = $('wall-result');
    expect(box.hidden).toBe(false);
    expect(box.querySelector('.report-title').textContent).toBe('벽체 유로폼 구조 안전성 간편 검토서');
    expect(box.querySelector('.verdict')).toBeTruthy();
  });

  it('보고서에 요구된 목차가 모두 들어있다', () => {
    submitWall();
    const t = $('wall-result').textContent;
    for (const title of [
      '1. 검토 개요',
      '2. 입력조건',
      '3. 설계 측압',
      '4. 유로폼 검토',
      '5. 띠장 검토',
      '6. 폼타이 검토',
      '7. 종합판정',
      '8. 벽체 유로폼 조립도',
      '9. 상세 계산과정',
      '10. 적용기준 및 주의사항',
    ]) {
      expect(t, `보고서에 "${title}" 누락`).toContain(title);
    }
  });

  it('측압 산정 결과를 상·하한과 함께 보여준다', () => {
    submitWall();
    const t = $('wall-result').textContent;
    expect(t).toContain('P = Cw · Cc · [ 7.2 + 790·R / (T + 18) ]');
    expect(t).toContain('27.989');
    expect(t).toContain('30.000');
    expect(t).toContain('72.000');
    expect(t).toContain('하한 30·Cw');
  });

  it('판정 가능한 부재 4종 + 참고검토 1종이 한 화면에 나온다', () => {
    submitWall();
    const items = $('wall-result').querySelectorAll('.summary li');
    expect(items).toHaveLength(5);
    const t = $('wall-result').querySelector('.summary').textContent;
    for (const name of ['유로폼 세로프레임', '수평 띠장', '폼타이', '유로폼 패널', '유로폼 면판']) {
      expect(t, `요약에 "${name}" 누락`).toContain(name);
    }
    expect(t).toContain('참고검토');
  });

  it('폼타이 부담면적·작용력·허용값·사용률을 모두 보여준다', () => {
    submitWall();
    const t = $('wall-result').textContent;
    expect(t).toContain('부담면적');
    expect(t).toContain('작용 인장력');
    expect(t).toContain('72.0 kN ÷ 2.0 = 36.00 kN'); // 상수가 아니라 식으로
    expect(t).toContain('사용률');
    expect(t).not.toContain('4000 kg');
  });

  it('확정된 기준초과를 "확인 필요"로 뭉개지 않고 별도로 드러낸다', () => {
    submitWall();
    const box = $('wall-result');
    // 판정 가능한 부재는 모두 만족하지만 면판 참고검토가 초과 → 적정으로 표시하지 않는다
    expect(box.querySelector('.verdict').className).toContain('EXCEEDS');
    expect(box.textContent).toContain('기준 초과 항목 있음');
    expect(box.querySelector('.verdict-exceed')).toBeTruthy();
    expect(box.textContent).toContain('이미 확인된 기준 초과');
    expect(box.textContent).toContain('제품자료 확인 필요');
  });

  it('띠장 허용응력을 입력하면 띠장이 사용자 입력값으로 판정된다', () => {
    submitWall();
    const before = [...$('wall-result').querySelectorAll('.summary li')][0]; // 0번째가 띠장
    expect(before.className).toContain('PASS');

    setValue('wallWaleFb', 190);
    setValue('wallWaleFs', 110);
    submitWall();
    const after = [...$('wall-result').querySelectorAll('.summary li')][0];
    expect(after.className).toContain('PASS');
    expect(after.textContent).toContain('적정');
  });

  it('부적정 부재가 있으면 종합판정이 부적정이고 개선안이 붙는다', () => {
    setValue('wallTieSpacingH', 2000); // 의도적 부적정 유발
    submitWall();
    const box = $('wall-result');
    expect(box.querySelector('.verdict').className).toContain('FAIL');
    const fixes = box.querySelector('.fixes');
    expect(fixes).toBeTruthy();
    expect(fixes.textContent).toContain('개선안');
    expect(fixes.textContent).toContain('띠장 수직간격');
    expect(fixes.textContent).toContain('폼타이 수평간격');
    expect(fixes.textContent).toContain('타설속도');
  });

  it('조립도와 상세 계산과정이 별개의 접힌 영역으로 나온다', () => {
    submitWall();
    const box = $('wall-result');
    const assembly = box.querySelector('details.assembly');
    const details = box.querySelector('details.details');
    expect(assembly.open).toBe(false);
    expect(details.open).toBe(false);
    expect(assembly.querySelectorAll('svg')).toHaveLength(2);
    expect(assembly.querySelector('.assembly-wall-elevation')).toBeTruthy();
    expect(assembly.querySelector('.assembly-wall-section')).toBeTruthy();
  });

  it('조립도 치수가 입력값을 따라간다', () => {
    setValue('wallWaleSpacing', 450);
    setValue('wallTieSpacingH', 300);
    submitWall();
    const t = $('wall-result').querySelector('details.assembly').textContent;
    expect(t).toContain('띠장 @450');
    expect(t).toContain('폼타이 @300');
  });

  it('계산과정은 기본 접힘이고 공식 → 값 대입 → 결과 → 판정을 담는다', () => {
    submitWall();
    const blocks = [...$('wall-result').querySelectorAll('details.details .calc-steps')];
    expect(blocks.length).toBe(5); // 측압 + 면판 + 세로프레임 + 띠장 + 폼타이
    expect(blocks.every((d) => d.open === false)).toBe(true);

    blocks[0].open = true;
    const item = [...blocks[0].querySelectorAll('.calc-item')].find((li) =>
      li.querySelector('.calc-label').textContent.includes('설계 측압 P'),
    );
    const dt = [...item.querySelectorAll('dt')].map((n) => n.textContent);
    expect(dt).toContain('공식');
    expect(dt).toContain('값 대입');
    expect(dt).toContain('결과');
    expect(item.textContent).toContain('min( max(27.989 , 30.000) , 72.000 )');
  });

  it('보고서 출력 버튼이 있다', () => {
    submitWall();
    expect($('wall-result').querySelector('.print-btn')).toBeTruthy();
  });

  it('보고서 전체에 undefined / NaN 이 없다', () => {
    submitWall();
    expect($('wall-result').textContent).not.toMatch(/undefined|NaN/);
  });

  it('부등호가 문자로 새어나오지 않는다 (이스케이프 확인)', () => {
    submitWall();
    const t = $('wall-result').textContent;
    expect(t).toContain('P = min( max(P_f , 30·Cw) , W·H )');
  });
});

describe('적용범위 밖 — 결과를 지어내지 않는다', () => {
  it('벽체 장변 2m 미만이면 기둥 검토 안내만 하고 부재검토를 하지 않는다', () => {
    click('mode-wall');
    setValue('wallLongSide', 1.5);
    submitWall();
    const box = $('wall-result');
    expect(box.querySelector('.scope-warning')).toBeTruthy();
    expect(box.textContent).toContain('기둥 거푸집');
    expect(box.querySelector('.summary')).toBeNull();
    expect(box.querySelector('details.assembly')).toBeNull();
    expect(box.textContent).not.toMatch(/undefined|NaN/);
  });

  it('타설속도 4.5 초과이면 검토하지 않는다', () => {
    setValue('wallPourRate', 5);
    submitWall();
    const box = $('wall-result');
    expect(box.textContent).toContain('4.5');
    expect(box.querySelector('.summary')).toBeNull();
  });

  it('슬럼프 175mm 초과는 정수압으로 대체하고 경고한다', () => {
    setValue('wallSlump', 200);
    submitWall();
    const t = $('wall-result').textContent;
    expect(t).toContain('P = W · H');
    expect(t).toContain('슬럼프');
    expect($('wall-result').querySelector('.summary')).toBeTruthy(); // 검토는 계속한다
  });
});

describe('벽체 입력 검증', () => {
  it('필수값이 비어 있으면 안내만 하고 계산하지 않는다', () => {
    setValue('wallHeight', '');
    submitWall();
    const box = $('wall-result');
    expect(box.textContent).toContain('벽체 높이');
    expect(box.querySelector('.verdict')).toBeNull();
  });

  it('측압식 분모가 0 이 되는 온도를 막는다', () => {
    setValue('wallTemperature', -18);
    submitWall();
    expect($('wall-result').textContent).toContain('-18℃');
  });
});

describe('벽체 기본값 버튼', () => {
  it('입력을 되돌리고 결과를 숨긴다', () => {
    setValue('wallWaleSpacing', 300);
    submitWall();
    expect($('wall-result').hidden).toBe(false);

    click('wall-reset-btn');
    expect($('wallWaleSpacing').value).toBe('600');
    expect($('wall-result').hidden).toBe(true);
  });
});

describe('MVP 범위를 넘어서지 않는다', () => {
  it('전도·버팀대·갱폼 등은 검토하지 않음을 명시한다', () => {
    submitWall();
    const t = $('wall-result').textContent;
    expect(t).toContain('본 검토에 포함되지 않은 항목');
    expect(t).toContain('전도 안정성');
    expect(t).toContain('갱폼');
  });

  it('전문 구조검토자가 작성·검토한 문서로 오인될 표현을 쓰지 않는다', () => {
    submitWall();
    const doc = document.body.textContent;
    for (const banned of ['작성자', '검토자', '구조검토자', '구조기술사', '기술사']) {
      expect(doc, `금지 표현 "${banned}" 사용됨`).not.toContain(banned);
    }
  });

  // ── 2026-08 감사 회귀 고정: 내부 검증태그 비노출 ────────────────
  it('내부 검증태그(candidate/derived/verified/pending)를 화면·보고서에 노출하지 않는다', () => {
    submitWall();
    const doc = document.body.textContent;
    for (const banned of ['candidate', 'derived', 'verified', 'pending']) {
      expect(doc, `내부 태그 "${banned}" 노출됨`).not.toContain(banned);
      expect(doc.toLowerCase(), `내부 태그 "${banned}" 노출됨`).not.toContain(banned);
    }
  });

  it('근거값 검증상태 범례를 보고서에 싣지 않는다', () => {
    submitWall();
    expect(document.body.textContent).not.toContain('근거값 검증상태');
  });

  it('불확실한 값은 평이한 한국어로 안내한다', () => {
    submitWall();
    const doc = document.body.textContent;
    expect(doc).toContain('제품자료 확인 필요');
    expect(doc).toContain('현장에서 반드시 확인할 값');
  });
});
