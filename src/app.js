/**
 * 화면 로직. 계산은 전부 engine.js 가 담당한다 (UI와 계산식 분리).
 */
import { review, buildRecommendations, GOVERNING_LABELS } from './engine.js';
import { renderAssembly } from './assembly.js';
import { buildLoadSteps, buildMemberSteps, buildPipeSupportSteps } from './calc-steps.js';
import {
  PLYWOOD,
  TIMBER_SECTIONS,
  TIMBER_NOTE,
  CONCRETE_TYPES,
  SURFACE_GRADES,
  LATERAL_TIE_RULE,
  PIPE_SUPPORT_SPLICE_RULE,
  SCOPE_LIMITS,
} from './standards.js';
import { reviewWall } from './wall/engine-wall.js';
import { renderWallReport } from './wall/report-wall.js';
import {
  EUROFORM_PANELS,
  FORM_TIES,
  WALE_SECTIONS,
  ADDITIVE_FACTORS,
  WALL_DEFAULTS,
} from './wall/standards-wall.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, html) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html != null) n.innerHTML = html;
  return n;
};

const DEFAULTS = {
  slabThickness: 150,
  supportHeight: 3200,
  plywoodThickness: 12,
  joistSection: '84x84',
  joistSpacing: 300,
  bearerSection: '84x84',
  bearerSpacing: 600,
  supportSpacing: 900,
  concreteType: 'normal',
  pourHeight: '',
  formworkWeight: 0.4,
  grade: 'B',
  compressionCapacity: 40,
  safetyFactor: 3,
};

const mm = (v) => `${Math.round(v).toLocaleString('ko-KR')}mm`;
const n2 = (v) => (Number.isFinite(v) ? v.toFixed(2) : '—');
const n3 = (v) => (Number.isFinite(v) ? v.toFixed(3) : '—');
const pct = (v) => `${Math.round(v * 100)}%`;
const VERDICT = {
  PASS: { icon: '🟢', text: '적정' },
  WARN: { icon: '🟡', text: '조정 필요' },
  FAIL: { icon: '🔴', text: '부적정' },
};

// ── 선택지 채우기 ──────────────────────────────
function fillOptions() {
  $('plywoodThickness').innerHTML = PLYWOOD.thicknesses_mm
    .map((t) => `<option value="${t}">${t}mm</option>`)
    .join('');

  const timber = TIMBER_SECTIONS.map((s) => `<option value="${s.key}">${s.label}</option>`).join('');
  $('joistSection').innerHTML = timber;
  $('bearerSection').innerHTML = timber;

  $('concreteType').innerHTML = Object.entries(CONCRETE_TYPES)
    .map(([k, v]) => `<option value="${k}">${v.label} (${v.unitWeight} kN/m³)</option>`)
    .join('');

  $('grade').innerHTML = Object.entries(SURFACE_GRADES)
    .map(([k, v]) => `<option value="${k}">${v.label}</option>`)
    .join('');
}

function applyDefaults() {
  for (const [id, value] of Object.entries(DEFAULTS)) {
    if ($(id)) $(id).value = String(value); // select 는 문자열 값으로만 매칭된다
  }
  syncDerived();
}

/** 동바리 Y간격은 멍에간격에서 자동 연동 */
function syncDerived() {
  $('supportSpacingY').textContent = $('bearerSpacing').value || '—';
}

// ── 입력 수집·검증 ─────────────────────────────
function readInput() {
  const num = (id) => Number($(id).value);
  const pourHeight_mm = $('pourHeight').value.trim();

  return {
    slabThickness_mm: num('slabThickness'),
    supportHeight_mm: num('supportHeight'),
    plywoodThickness_mm: num('plywoodThickness'),
    joistSection: $('joistSection').value,
    joistSpacing_mm: num('joistSpacing'),
    bearerSection: $('bearerSection').value,
    bearerSpacing_mm: num('bearerSpacing'),
    supportSpacing_mm: num('supportSpacing'),
    concreteType: $('concreteType').value,
    pourHeight_m: pourHeight_mm === '' ? undefined : Number(pourHeight_mm) / 1000,
    formworkSelfWeight_kNm2: num('formworkWeight'),
    grade: $('grade').value,
    compressionCapacity_kN: num('compressionCapacity'),
    safetyFactor: num('safetyFactor'),
  };
}

function validate(input) {
  const errors = [];
  const req = [
    ['slabThickness_mm', '슬래브 두께'],
    ['supportHeight_mm', '동바리 설치높이'],
    ['joistSpacing_mm', '장선 간격'],
    ['bearerSpacing_mm', '멍에 간격'],
    ['supportSpacing_mm', '동바리 간격 X'],
    ['plywoodThickness_mm', '합판 두께'],
  ];
  for (const [key, label] of req) {
    if (!Number.isFinite(input[key]) || input[key] <= 0) errors.push(`${label}을(를) 입력하십시오.`);
  }
  if (input.safetyFactor <= 0) errors.push('안전율은 0보다 커야 합니다.');
  if (input.compressionCapacity_kN <= 0) errors.push('압축성능은 0보다 커야 합니다.');
  return errors;
}

const row = (label, value, unit = '') =>
  `<tr><th>${label}</th><td class="num">${value}${unit ? ` ${unit}` : ''}</td></tr>`;

/** 계산과정 문자열은 부등호(<)를 포함하므로 반드시 이스케이프해서 넣는다 */
const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

/**
 * 계산과정 보기 — 기본 접힘. 숫자는 calc-steps.js 가 엔진 결과에서 그대로 옮겨온 값이며
 * 여기서는 배치만 한다 (재계산 없음).
 */
function calcSteps(steps) {
  if (!Array.isArray(steps) || steps.length === 0) return '';
  const items = steps
    .map((s) => {
      const rows = [
        ['공식', esc(s.formula), 'calc-formula'],
        ['값 대입', `= ${esc(s.substitution)}`, ''],
        ['결과', `= <b>${esc(s.result)}</b>`, 'calc-result'],
      ];
      if (s.allowable) rows.push(['허용값', esc(s.allowable), '']);
      if (s.comparison) {
        const v = VERDICT[s.status];
        rows.push([
          '판정',
          `${esc(s.comparison)}${s.ratio ? ` · ${esc(s.ratio)}` : ''}` +
            (v ? ` → <b>${v.icon} ${v.text}</b>` : ''),
          `calc-verdict ${s.status ?? ''}`,
        ]);
      }
      if (s.note) rows.push(['비고', esc(s.note), 'calc-note']);
      return (
        `<li class="calc-item"><p class="calc-label">${esc(s.label)}</p><dl>` +
        rows.map(([k, v, cls]) => `<dt>${k}</dt><dd class="${cls}">${v}</dd>`).join('') +
        `</dl></li>`
      );
    })
    .join('');
  // "보기"는 화면 조작 문구이므로 인쇄 보고서에서는 감춘다 ("계산과정" 만 남는다)
  return (
    `<details class="calc-steps"><summary>계산과정<span class="calc-open-hint"> 보기</span></summary>` +
    `<ol class="calc-list">${items}</ol></details>`
  );
}

/** 근거 조항 나열 — 같은 조항이 여러 경로로 들어와도 한 번만 표시한다 */
const sourceList = (...list) => [...new Set(list.filter(Boolean))].join(' · ');

function table(rows) {
  return `<div class="table-wrap"><table><tbody>${rows.join('')}</tbody></table></div>`;
}

function renderOverview(result) {
  const inp = result.input;
  const m = result.members;
  const cType = CONCRETE_TYPES[inp.concreteType];
  const rows = [
    row('슬래브 두께', mm(inp.slabThickness_mm)),
    row('동바리 설치높이', mm(inp.supportHeight_mm)),
    row('합판 두께 및 종류', m.plywood.label),
    // m.*.actualSpacing_mm 는 그 부재가 "건너지르는 지간"(= 한 단계 아래 부재의 간격)이다.
    // 개요에 필요한 값은 부재 자신의 배치간격이므로, 엔진이 선하중 w = p × 부담폭 을
    // 계산할 때 실제로 사용한 tributaryWidth_mm 를 그대로 읽는다.
    // (장선 = joistSpacing_mm, 멍에 = bearerSpacing_mm → 조립도·상세계산과 동일한 값)
    row('장선 규격 / 간격', `${m.joist.label} @${mm(m.joist.tributaryWidth_mm)}`),
    row('멍에 규격 / 간격', `${m.bearer.label} @${mm(m.bearer.tributaryWidth_mm)}`),
    // 파이프서포트 적용불가 조건에서는 엔진이 layout(동바리 배치)을 만들지 않는다.
    // 배치가 확정되지 않았으므로 입력값을 "검토된 배치"인 것처럼 적지 않는다.
    result.layout
      ? row('파이프서포트 간격', `@${mm(result.layout.supportSpacingX_mm)} × ${mm(result.layout.supportSpacingY_mm)}`)
      : row('동바리 형식', '<b>시스템동바리 (별도 구조검토 대상)</b>'),
  ];
  if (inp.formworkSelfWeight_kNm2) rows.push(row('거푸집 자중', `${n2(inp.formworkSelfWeight_kNm2)} kN/m²`));
  if (inp.concreteType) rows.push(row('콘크리트 종류', `${cType ? cType.label : ''} (${cType ? cType.unitWeight : ''} kN/m³)`));

  const n = el('div', 'overview');
  n.innerHTML = `<h3>1. 검토 개요</h3>` + table(rows);
  return n;
}

// ── 결과 렌더링 ────────────────────────────────
function render(result) {
  const box = $('result');
  box.innerHTML = '';
  box.hidden = false;

  const reportTitle = el('h1', 'report-title', '거푸집 및 동바리 구조 안전성 검토서');
  box.append(reportTitle);

  const btnWrap = el('div', 'print-actions');
  const printBtn = el('button', 'print-btn', '🖨️ 보고서 출력');
  printBtn.onclick = () => {
    document.querySelectorAll('#result details').forEach((d) => { d.open = true; });
    setTimeout(() => window.print(), 50);
  };
  btnWrap.append(printBtn);
  box.append(btnWrap);

  // 적용범위 경고 (최상단)
  for (const w of result.scope.warnings) {
    const n = el('div', 'scope-warning');
    n.append(el('h3', null, `⚠ ${w.title}`), el('p', null, w.body), el('p', 'src', `근거: ${w.source}`));
    box.append(n);
  }

  box.append(renderOverview(result));
  box.append(renderVerdict(result));

  // 파이프서포트 적용불가면 수평연결재(STEP 6) 결과가 애초에 존재하지 않는다.
  // 조립도도 파이프서포트 배치도이므로 생성하지 않는다 (엔진이 layout 을 주지 않는다).
  const pipeSupportApplicable = isPipeSupportApplicable(result);

  // 부재 목록에 파이프서포트가 없는 이유를 목록 앞에 밝힌다
  if (!pipeSupportApplicable) {
    box.append(
      el(
        'p',
        'summary-scope',
        '아래 검토는 <strong>거푸집 널·장선·멍에</strong>에 한합니다. 동바리는 시스템동바리로 별도 구조검토가 필요합니다.',
      ),
    );
  }
  box.append(renderSummary(result));
  box.append(pipeSupportApplicable ? renderInstallation(result) : renderSystemSupportNotice(result));

  const fixes = buildRecommendations(result);
  if (fixes.length) box.append(renderFixes(fixes));

  if (pipeSupportApplicable) box.append(renderAssemblyBlock(result));
  box.append(renderDetails(result));
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/** 엔진이 파이프서포트 결과를 만들었는지 — UI 는 판단하지 않고 결과 유무만 본다 */
const isPipeSupportApplicable = (result) => result.pipeSupportApplicability?.applicable !== false;

/** 적용불가 안내 — 제시하는 조치는 "시스템동바리로 변경하여 별도 검토" 하나뿐 */
function renderSystemSupportNotice(result) {
  const a = result.pipeSupportApplicability;
  const n = el('div', 'install NOT_APPLICABLE');
  n.append(el('h3', null, `⛔ ${a.title}`));
  const ul = el('ul');
  for (const r of a.reasons) ul.append(el('li', null, r.text));
  n.append(ul);
  n.append(el('p', null, `<strong>필요 조치 — ${a.action}</strong>`));
  n.append(
    el('p', null, '본 조건에서는 파이프서포트 압축검토·수평연결재 검토·조립도를 제공하지 않습니다.'),
    el('p', 'src', `근거: ${a.source}`),
  );
  return n;
}

function renderVerdict(result) {
  const v = VERDICT[result.overall];
  const n = el('div', `verdict ${result.overall}`);
  n.append(
    el('p', null, '종합 판정'),
    el('h2', null, `${v.icon} ${v.text}`),
    el('p', null, result.overallReason),
  );

  // 구조강도 / 설치기준을 하나의 숫자로 합치지 않고 분리 표시
  const split = el('div', 'verdict-split');

  if (!isPipeSupportApplicable(result)) {
    // 파이프서포트 검토를 하지 않았으므로 "구조강도 적정"이라고 쓰지 않는다
    split.append(
      el(
        'div',
        null,
        `<strong>구조강도 검토</strong><span>⛔ 검토 불가</span>` +
          `<small>동바리는 시스템동바리로 별도 검토</small>`,
      ),
      el(
        'div',
        null,
        `<strong>설치기준 검토</strong><span>⛔ 미실시</span><small>파이프서포트 적용 대상 아님</small>`,
      ),
    );
    n.append(split);
    return n;
  }

  const strengthV = VERDICT[result.strength.status];
  split.append(
    el(
      'div',
      null,
      `<strong>구조강도 검토</strong><span>${strengthV.icon} ${strengthV.text}</span>` +
        `<small>최대 응력비 ${pct(result.strength.maxUtilization)}</small>`,
    ),
    el(
      'div',
      null,
      `<strong>설치기준 검토</strong>` +
        (result.lateralTie.required
          ? `<span>⚠ 조치 필요</span><small>수평연결재 설치 대상</small>`
          : `<span>✅ 해당 없음</span><small>${mm(LATERAL_TIE_RULE.thresholdHeight_mm)} 미만</small>`),
    ),
  );
  n.append(split);
  return n;
}

function renderSummary(result) {
  const ul = el('ul', 'summary');
  for (const m of Object.values(result.members)) {
    const v = VERDICT[m.status];
    const li = el('li', m.status);
    const nums =
      m.member === 'pipeSupport'
        ? `발생축력 <b>${n2(m.axialLoad_kN)} kN</b> / 허용압축력 <b>${n2(m.allowable_kN)} kN</b>`
        : `현재 ${m.spacingLabel} <b>${mm(m.actualSpacing_mm)}</b> <small>(${GOVERNING_LABELS[m.governingCheck]} 지배)</small> / ${m.label.split(' ')[0]} 검토 기준 허용 최대 <b>${mm(m.allowableSpacing_mm)}</b> <small>(${GOVERNING_LABELS[m.spacingGoverningCheck]} 지배)</small>`;
    li.append(
      el('span', 'name', m.label),
      el('span', 'nums', `${nums}`),
      el('span', 'tag', `${v.icon} ${v.text}`),
    );
    ul.append(li);
  }
  return ul;
}

function renderInstallation(result) {
  const t = result.lateralTie;
  const n = el('div', `install ${t.status}`);

  if (!t.required) {
    n.append(
      el('h3', null, '✅ 수평연결재 — 설치 대상 아님'),
      el('p', null, t.message),
      el('p', 'criterion', `판정기준: ${t.policy.criterion}`),
      el('p', 'src', `근거(원문 문언): ${t.sources.join(' / ')}`),
      el('p', 'src', t.policy.note),
    );
    return n;
  }

  n.append(
    el('h3', null, '⚠ 수평연결재 설치 대상'),
    el('p', null, t.message),
    el('p', 'criterion', `판정기준: ${t.policy.criterion}`),
  );
  const ul = el('ul');
  ul.append(
    el('li', null, `서로 직교하는 <strong>${t.directions}개 방향</strong>(X·Y)으로 설치`),
    el('li', null, `높이 <strong>${mm(t.maxTierSpacing_mm)} 이내</strong> 간격 — 최소 <strong>${t.tierCount}단</strong> (예: 약 ${mm(t.actualTierSpacing_mm)} 간격)`),
    el('li', null, '접합부는 철선 임시고정이 아니라 <strong>전용 클램프 등 전용철물</strong>로 견고하게 결속'),
    el('li', null, '수평연결재의 변위가 일어나지 않도록 이음부를 견고하게 연결'),
  );
  n.append(ul);
  n.append(
    el('p', 'src', `근거(원문 문언): ${t.sources.join(' / ')}`),
    el('p', 'src', t.policy.note),
  );
  return n;
}

function renderFixes(fixes) {
  const n = el('div', 'fixes');
  n.append(el('h3', null, '개선안'));
  for (const f of fixes) {
    const d = el('div', 'fix');
    d.append(el('h4', null, f.title));
    if (f.member === 'systemSupport') {
      for (const r of f.reasons ?? []) d.append(el('p', null, r));
      d.append(el('p', null, `<strong>${f.action}</strong>`));
      d.append(el('p', 'src', `근거: ${f.source}`));
    } else if (f.member === 'lateralTie') {
      d.append(el('p', null, f.action));
    } else {
      d.append(
        el(
          'p',
          null,
          `현재 ${f.spacingLabel} <span class="big">${mm(f.current)}</span> <small>(${GOVERNING_LABELS[f.governingCheck]} 지배)</small> → ` +
            `권장 <span class="big">${mm(f.recommended)} 이하</span> ` +
            `<small>(${f.member === 'pipeSupport' ? '파이프서포트 압축성능' : '구조검토'} 기준 허용 최대 ${mm(f.allowable)}, ${GOVERNING_LABELS[f.spacingGoverningCheck]} 지배)</small>`,
        ),
      );
    }
    n.append(d);
  }
  return n;
}

// ── 조립도 ─────────────────────────────────────
/** 계산은 하지 않는다. 이미 나온 result 를 assembly.js 가 그림으로만 옮긴다. */
function renderAssemblyBlock(result) {
  const d = el('details', 'assembly');
  d.append(el('summary', null, '2. 거푸집·동바리 조립도'));
  const body = el('div', 'assembly-body');
  body.innerHTML = renderAssembly(result.input, result);
  d.append(body);
  return d;
}

// ── 상세 계산 ──────────────────────────────────

function renderDetails(result) {
  const d = el('details', 'details');
  // 인쇄 보고서에도 그대로 실리므로 웹 UI 문구("… 보기")가 아니라 보고서용 제목을 쓴다
  d.append(el('summary', null, '3. 상세 구조계산'));
  const body = el('div');

  const L = result.load;
  body.insertAdjacentHTML(
    'beforeend',
    `<h3>STEP 1. 설계 연직하중</h3>` +
      table([
        row('콘크리트 자중', `${L.concreteUnitWeight} kN/m³ × ${result.input.slabThickness_mm / 1000} m = ${n2(L.concreteLoad)}`, 'kN/m²'),
        row('거푸집 자중', n2(L.formworkLoad), 'kN/m²'),
        row('고정하중 D', n2(L.deadLoad), 'kN/m²'),
        row(`작업하중 Lc <small>(${L.workLoadBasis})</small>`, n2(L.workLoad), 'kN/m²'),
        row('D + Lc', n2(L.sum), 'kN/m²'),
        row('연직하중 최소값', `${n2(L.minRequired)} ${L.minGoverns ? '<b>(적용됨)</b>' : '(미적용)'}`, 'kN/m²'),
        row('<b>설계 연직하중 p</b>', `<b>${n2(L.designLoad)}</b>`, 'kN/m²'),
        row('하중조합', `CASE 1 (${L.combination.label}), 허용응력 증가계수 ${n2(L.combination.factor)}`),
      ]) +
      // 계산과정은 근거 줄보다 앞에 둔다 (근거 조항 나열과 섞이지 않게)
      calcSteps(buildLoadSteps(result)) +
      // 고정하중·작업하중은 근거 조항이 같다(KDS 21 50 00 1.6.2) — 중복 표기하지 않는다
      `<p class="src-line">근거: ${sourceList(L.sources.deadLoad, L.sources.workLoad, L.sources.combination)}</p>`,
  );

  const steps = [
    ['STEP 2. 합판', result.members.plywood],
    ['STEP 3. 장선', result.members.joist],
    ['STEP 4. 멍에', result.members.bearer],
  ];
  for (const [title, m] of steps) {
    const def = m.deflection.detail;
    body.insertAdjacentHTML(
      'beforeend',
      `<h3>${title} — ${m.label}</h3>` +
        table([
          row('부담폭', mm(m.tributaryWidth_mm)),
          row('선하중 w = p × 부담폭', n3(m.lineLoad_Nmm), 'N/mm'),
          row('지간 L (=현재 ' + m.spacingLabel + ')', mm(m.span_mm)),
          row('해석 모델', m.model),
          ...(m.loadModelNote ? [row('하중 환산', `<small>${m.loadModelNote}</small>`)] : []),
          row('최대 휨모멘트 M = wL²/8', Math.round(m.M).toLocaleString('ko-KR'), 'N·mm'),
          row('단면계수 Z', Math.round(m.section.Z).toLocaleString('ko-KR'), 'mm³'),
          row('발생 휨응력 fb', n3(m.bending.actual), 'MPa'),
          row('허용 휨응력', `${n2(m.bending.allowable)} <small>(응력비 ${pct(m.bending.utilization)})</small>`, 'MPa'),
          row('최대 전단력 V = wL/2', Math.round(m.V).toLocaleString('ko-KR'), 'N'),
          row(`발생 전단응력 fs = k·V/A <small>(k=${m.section.shapeFactor_k})</small>`, n3(m.shear.actual), 'MPa'),
          row('허용 전단응력', `${n2(m.shear.allowable)} <small>(응력비 ${pct(m.shear.utilization)})</small>`, 'MPa'),
          row('단면2차모멘트 I', Math.round(m.section.I).toLocaleString('ko-KR'), 'mm⁴'),
          row('계산 처짐 δ = 5wL⁴/(384EI)', n3(m.delta), 'mm'),
          row(`허용 처짐 <small>(${def.label}, ${def.governing})</small>`, `${n3(m.deflection.allowable)} <small>(응력비 ${pct(m.deflection.utilization)})</small>`, 'mm'),
          row('<b>현재 배치 지배항목</b>', `<b>${GOVERNING_LABELS[m.governingCheck]}</b> (응력비 ${pct(m.utilization)})`),
          row(`<b>${m.label.split(' ')[0]} 검토 기준 허용 최대 ${m.spacingLabel}</b>`, `<b>${mm(m.allowableSpacing_mm)}</b> <small>(${GOVERNING_LABELS[m.spacingGoverningCheck]} 지배)</small>`),
        ]) +
        calcSteps(buildMemberSteps(m, result.load.designLoad)) +
        (m.loadModelCaution ? `<p class="src-line caution">⚠ ${m.loadModelCaution}</p>` : '') +
        `<p class="src-line">근거: ${m.bending.source} · ${m.shear.source} · ${m.deflection.source}</p>`,
    );
  }

  // 파이프서포트 적용불가 → STEP 5·6 결과가 존재하지 않으므로 출력하지 않는다
  if (!isPipeSupportApplicable(result)) {
    const a = result.pipeSupportApplicability;
    body.insertAdjacentHTML(
      'beforeend',
      `<h3>STEP 5·6. 파이프서포트 — 검토하지 않음</h3>` +
        `<p class="src-line">${a.reasons.map((r) => r.text).join(' ')}</p>` +
        `<p class="src-line">강관 단품동바리 검토 대상이 아니므로 압축검토(STEP 5)와 수평연결재 검토(STEP 6)를 수행하지 않았습니다. ${a.action}</p>` +
        `<p class="src-line">근거: ${a.source}</p>`,
    );
    body.insertAdjacentHTML('beforeend', renderScopeNotes(result));
    d.append(body);
    return d;
  }

  const s = result.members.pipeSupport;
  body.insertAdjacentHTML(
    'beforeend',
    `<h3>STEP 5. 파이프서포트</h3>` +
      table([
        row('부담면적', `${s.tributaryNote} = ${n3(s.tributaryArea_m2)}`, 'm²'),
        row('발생 축력 N = p × 부담면적', n2(s.axialLoad_kN), 'kN'),
        row('압축성능 (극한)', n2(s.compressionCapacity_kN), 'kN'),
        row('안전율', n2(s.safetyFactor)),
        row('허용압축력', `${s.allowableFormula}`),
        row('<b>응력비</b>', `<b>${pct(s.utilization)}</b>`),
        row('<b>파이프서포트 압축성능 기준 허용 최대 동바리간격</b>', `<b>${mm(s.allowableSpacing_mm)}</b>`),
      ]) +
      calcSteps(buildPipeSupportSteps(result)) +
      `<p class="src-line">근거: ${sourceList(s.sources.capacity, s.sources.safetyFactor, s.sources.allowable)}` +
      `. 허용압축력은 고정 상수가 아니라 압축성능÷안전율로 매번 산출합니다.</p>`,
  );

  const t = result.lateralTie;
  body.insertAdjacentHTML(
    'beforeend',
    `<h3>STEP 6-1. 설치기준 — 수평연결재</h3>` +
      table([
        row('동바리 설치높이', mm(t.supportHeight_mm)),
        row('<b>판정기준</b> <small>(본 프로그램 정책)</small>', `<b>${t.policy.criterion}</b>`),
        row('판정', t.required ? '<b>설치 대상</b>' : '설치 대상 아님'),
        ...(t.required
          ? [
              row('설치 방향', `직교 ${t.directions}개 방향`),
              row('최대 단 간격', mm(t.maxTierSpacing_mm)),
              row('최소 단수', `${t.tierCount}단 (단 간격 약 ${mm(t.actualTierSpacing_mm)})`),
            ]
          : []),
      ]) +
      // 근거 원문(법령="초과" / KCS="이상")과 프로그램 판정기준을 섞지 않고 분리해 적는다
      `<p class="src-line">근거(원문 문언):</p>` +
      `<ul class="src-list">${t.sources.map((s2) => `<li>${s2}</li>`).join('')}</ul>` +
      `<p class="src-line">${t.policy.note}</p>` +
      `<p class="src-line">${t.clampNote.text} (${t.clampNote.source})</p>` +
      `<p class="src-line">참고: ${t.exemptionNote.text}</p>` +
      `<h3>STEP 6-2. 설치기준 — 동바리 본체 이음 제한</h3>` +
      table([
        row('연결 개수 제한', `파이프서포트를 <strong>${PIPE_SUPPORT_SPLICE_RULE.maxPieces_LAW}개 이상</strong> 이어서 사용하지 않음`),
        row('체결 방법', `이어 사용하는 경우 <strong>${PIPE_SUPPORT_SPLICE_RULE.boltCount}개 이상</strong>의 볼트 또는 전용철물 사용`),
      ]) +
      `<p class="src-line">근거: ${PIPE_SUPPORT_SPLICE_RULE.sources.join(' · ')}</p>` +
      `<p class="src-line">주의: 수평연결재 설치와 무관하게 파이프서포트를 이어 사용하는 경우에만 적용됩니다.</p>`,
  );

  body.insertAdjacentHTML('beforeend', renderScopeNotes(result));

  d.append(body);
  return d;
}

/** 보고서 말미 — 적용범위 및 한계 */
function renderScopeNotes(result) {
  // 수평연결재는 파이프서포트 설치기준이다. 파이프서포트를 쓸 수 없는 조건에서는
  // 판정기준 설명을 싣지 않는다 (본 건의 판정으로 오해될 여지를 없앤다).
  const tieNote = isPipeSupportApplicable(result)
    ? `<p class="src-line">· 수평연결재 판정기준: <b>${LATERAL_TIE_RULE.policy.criterion}</b><br>` +
      `&nbsp;&nbsp;근거(원문 문언) — ${LATERAL_TIE_RULE.sources.join(' / ')}.<br>` +
      `&nbsp;&nbsp;${LATERAL_TIE_RULE.policy.note}</p>`
    : '';

  return (
    `<h3>적용범위 및 한계</h3>` +
    `<p class="src-line">· 대상: ${SCOPE_LIMITS.supportedSystems.join(', ')}</p>` +
    `<p class="src-line">· 파이프서포트 설치높이 ${mm(SCOPE_LIMITS.systemSupportHeight_mm)} 초과 또는 슬래브 두께 ${mm(SCOPE_LIMITS.systemSupportSlabThickness_mm)} 초과 → 강관동바리 사용 불가, 시스템동바리 적용 대상 (${SCOPE_LIMITS.systemSupport_source})</p>` +
    `<p class="src-line">· 높이 ${mm(SCOPE_LIMITS.threeDimensionalAnalysisHeight_mm)} 이상 동바리는 3차원 구조해석 필수 (${SCOPE_LIMITS.threeDimensionalAnalysis_source})</p>` +
    `<p class="src-line">· 하중조합 CASE 1(D+Lc+M)만 적용. 풍하중·적설하중(CASE 2·3)이 지배하는 조건은 전문 구조검토 대상입니다.</p>` +
    `<p class="src-line">· 목재·합판은 KDS 21 50 00 3.1.1(7)에 따라 전부 단순보로 검토합니다(연속보 완화 없음).</p>` +
    `<p class="src-line">· ${TIMBER_NOTE}</p>` +
    `<p class="src-line">· ${SCOPE_LIMITS.steelColumnShoringNote}</p>` +
    tieNote
  );
}

// ─────────────────────────────────────────────
// 벽체 유로폼 — 입력 수집과 결과 표시만 한다 (계산은 wall/engine-wall.js)
// ─────────────────────────────────────────────

const WALL_INPUT_DEFAULTS = {
  wallHeight: WALL_DEFAULTS.wallHeight_m,
  wallPourRate: WALL_DEFAULTS.pourRate_mph,
  wallTemperature: WALL_DEFAULTS.temperature_C,
  wallConcreteType: WALL_DEFAULTS.concreteType,
  wallPanel: WALL_DEFAULTS.panelKey,
  wallPanelAllowablePressure: '',
  wallRibSpacing: '', // 비우면 선택한 유로폼 규격의 기준값을 쓴다
  wallWaleSpacing: WALL_DEFAULTS.waleSpacing_mm,
  wallTieSpacingH: WALL_DEFAULTS.tieSpacingH_mm,
  wallTieType: WALL_DEFAULTS.tieType,
  wallThickness: WALL_DEFAULTS.wallThickness_mm,
  wallLongSide: WALL_DEFAULTS.wallLongSide_m,
  wallAdditive: WALL_DEFAULTS.additive,
  wallSlump: WALL_DEFAULTS.slump_mm,
  wallWaleKey: WALL_DEFAULTS.waleKey,
  wallWalePieces: WALL_DEFAULTS.walePieces,
  wallWaleFb: '',
  wallWaleFs: '',
  wallGrade: WALL_DEFAULTS.grade,
};

function fillWallOptions() {
  $('wallConcreteType').innerHTML = Object.entries(CONCRETE_TYPES)
    .map(([k, v]) => `<option value="${k}">${v.label} (${v.unitWeight} kN/m³)</option>`)
    .join('');

  $('wallPanel').innerHTML = EUROFORM_PANELS.map(
    (p) => `<option value="${p.key}" data-rib="${p.ribSpacing_mm}">${p.label}</option>`,
  ).join('');

  $('wallTieType').innerHTML = FORM_TIES.map(
    (t) => `<option value="${t.key}">${t.label} — 인장하중 ${t.tensileLoad_kN} kN</option>`,
  ).join('');

  $('wallWaleKey').innerHTML = WALE_SECTIONS.map((s) => `<option value="${s.key}">${s.label}</option>`).join('');

  $('wallAdditive').innerHTML = Object.entries(ADDITIVE_FACTORS)
    .map(([k, v]) => `<option value="${k}">Cc ${v.value.toFixed(1)} — ${v.label}</option>`)
    .join('');

  $('wallGrade').innerHTML = Object.entries(SURFACE_GRADES)
    .map(([k, v]) => `<option value="${k}">${v.label}</option>`)
    .join('');
}

function applyWallDefaults() {
  for (const [id, value] of Object.entries(WALL_INPUT_DEFAULTS)) {
    if ($(id)) $(id).value = String(value);
  }
  syncWallPanel(); // 리브 간격은 선택한 유로폼 규격의 기준값으로 채운다
  syncWallDerived();
}

/** 폼타이 수직간격은 띠장 수직간격에서 자동 연동 (독립 입력이 아니다) */
function syncWallDerived() {
  $('wallTieSpacingV').textContent = $('wallWaleSpacing').value || '—';
}

/** 유로폼 규격을 바꾸면 그 제품의 기준 리브 간격을 채워준다 */
function syncWallPanel() {
  const opt = $('wallPanel').selectedOptions[0];
  if (opt?.dataset.rib) $('wallRibSpacing').value = opt.dataset.rib;
}

function readWallInput() {
  const num = (id) => Number($(id).value);
  const optionalNum = (id) => {
    const raw = $(id).value.trim();
    return raw === '' ? undefined : Number(raw);
  };

  return {
    wallHeight_m: num('wallHeight'),
    wallThickness_mm: num('wallThickness'),
    wallLongSide_m: num('wallLongSide'),
    pourRate_mph: num('wallPourRate'),
    temperature_C: num('wallTemperature'),
    concreteType: $('wallConcreteType').value,
    additive: $('wallAdditive').value,
    slump_mm: num('wallSlump'),
    panelKey: $('wallPanel').value,
    panelAllowablePressure_kNm2: optionalNum('wallPanelAllowablePressure'),
    ribSpacing_mm: optionalNum('wallRibSpacing'),
    waleSpacing_mm: num('wallWaleSpacing'),
    tieSpacingH_mm: num('wallTieSpacingH'),
    waleKey: $('wallWaleKey').value,
    walePieces: num('wallWalePieces'),
    waleAllowableBending_MPa: optionalNum('wallWaleFb'),
    waleAllowableShear_MPa: optionalNum('wallWaleFs'),
    tieType: $('wallTieType').value,
    grade: $('wallGrade').value,
  };
}

function validateWall(input) {
  const errors = [];
  const req = [
    ['wallHeight_m', '벽체 높이'],
    ['pourRate_mph', '콘크리트 타설속도'],
    ['waleSpacing_mm', '띠장 수직간격'],
    ['tieSpacingH_mm', '폼타이 수평간격'],
    ['wallLongSide_m', '벽체 장변 길이'],
    ['slump_mm', '슬럼프'],
    ['walePieces', '띠장 본수'],
  ];
  for (const [key, label] of req) {
    if (!Number.isFinite(input[key]) || input[key] <= 0) errors.push(`${label}을(를) 입력하십시오.`);
  }
  if (!Number.isFinite(input.temperature_C)) errors.push('콘크리트 온도를 입력하십시오.');
  else if (input.temperature_C <= -18) errors.push('콘크리트 온도는 -18℃보다 높아야 합니다 (측압식 분모 T+18).');
  if (input.ribSpacing_mm !== undefined && !(input.ribSpacing_mm > 0)) {
    errors.push('패널 리브 간격은 0보다 커야 합니다.');
  }
  return errors;
}

// ── 이벤트 ────────────────────────────────────
fillOptions();
applyDefaults();
fillWallOptions();
applyWallDefaults();

$('bearerSpacing').addEventListener('input', syncDerived);
$('wallWaleSpacing').addEventListener('input', syncWallDerived);
$('wallPanel').addEventListener('change', syncWallPanel);

// ── 검토 대상 전환 (슬래브 / 벽체) ─────────────
function setMode(mode) {
  const isWall = mode === 'wall';
  $('slab-panel').hidden = isWall;
  $('wall-panel').hidden = !isWall;
  for (const [id, active] of [['mode-slab', !isWall], ['mode-wall', isWall]]) {
    $(id).classList.toggle('is-active', active);
    $(id).setAttribute('aria-selected', String(active));
  }
}
$('mode-slab').addEventListener('click', () => setMode('slab'));
$('mode-wall').addEventListener('click', () => setMode('wall'));

$('wall-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = readWallInput();
  const errors = validateWall(input);
  const box = $('wall-result');

  if (errors.length) {
    box.hidden = false;
    box.innerHTML = `<div class="scope-warning"><h3>입력 확인</h3>${errors
      .map((m) => `<p>${m}</p>`)
      .join('')}</div>`;
    return;
  }

  try {
    renderWallReport(box, reviewWall(input));
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (err) {
    box.hidden = false;
    box.innerHTML = `<div class="scope-warning"><h3>계산 오류</h3><p>${err.message}</p></div>`;
  }
});

$('wall-reset-btn').addEventListener('click', () => {
  applyWallDefaults();
  $('wall-result').hidden = true;
});

$('review-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = readInput();
  const errors = validate(input);
  const box = $('result');

  if (errors.length) {
    box.hidden = false;
    box.innerHTML = `<div class="scope-warning"><h3>입력 확인</h3>${errors
      .map((m) => `<p>${m}</p>`)
      .join('')}</div>`;
    return;
  }

  try {
    render(review(input));
  } catch (err) {
    box.hidden = false;
    box.innerHTML = `<div class="scope-warning"><h3>계산 오류</h3><p>${err.message}</p></div>`;
  }
});

$('reset-btn').addEventListener('click', () => {
  applyDefaults();
  $('result').hidden = true;
});

// 접힌 <details> 는 인쇄되지 않으므로 인쇄 직전에 모두 펼친다
if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('beforeprint', () => {
    document.querySelectorAll('#result details, #wall-result details').forEach((d) => {
      d.open = true;
    });
  });
}
