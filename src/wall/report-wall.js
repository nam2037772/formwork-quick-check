/**
 * 벽체 유로폼 검토 결과 화면·보고서 렌더링.
 *
 * **계산식을 포함하지 않는다.** engine-wall.js 결과와 calc-steps-wall.js 표시데이터를
 * 배치만 한다. 클래스명은 슬래브 보고서와 공유하여 기존 Print CSS 를 그대로 재사용한다.
 *
 * 보고서 구성 (A4 출력 기준)
 *   제목 → 종합판정 → 1.검토 개요 → 2.입력조건 → 3.설계 측압 → 4.유로폼 검토
 *        → 5.띠장 검토 → 6.폼타이 검토 → 7.종합판정·개선안 → 8.조립도
 *        → 9.상세 계산과정 → 10.적용기준 및 주의사항
 */

import { buildWallRecommendations, WALL_STATUS_LABELS, WALL_GOVERNING_LABELS } from './engine-wall.js';
import { renderWallAssembly } from './assembly-wall.js';
import {
  buildPressureSteps,
  buildPanelFaceSteps,
  buildPanelFrameSteps,
  buildWaleSteps,
  buildFormTieSteps,
} from './calc-steps-wall.js';
import { CONCRETE_TYPES } from '../standards.js';
import { ADDITIVE_FACTORS, PRESSURE_RULES, WALE_BUNDLE_RULE } from './standards-wall.js';

const el = (tag, cls, html) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html != null) n.innerHTML = html;
  return n;
};

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const mm = (v) => (Number.isFinite(v) ? `${Math.round(v).toLocaleString('ko-KR')}mm` : '—');
const n1 = (v) => (Number.isFinite(v) ? v.toFixed(1) : '—');
const n2 = (v) => (Number.isFinite(v) ? v.toFixed(2) : '—');
const n3 = (v) => (Number.isFinite(v) ? v.toFixed(3) : '—');
const n4 = (v) => (Number.isFinite(v) ? v.toFixed(4) : '—');
const pct = (v) => (Number.isFinite(v) ? `${Math.round(v * 100)}%` : '—');

const VERDICT = {
  PASS: { icon: '🟢', text: WALL_STATUS_LABELS.PASS },
  WARN: { icon: '🟡', text: WALL_STATUS_LABELS.WARN },
  FAIL: { icon: '🔴', text: WALL_STATUS_LABELS.FAIL },
  EXCEEDS: { icon: '🟠', text: WALL_STATUS_LABELS.EXCEEDS },
  PENDING: { icon: '⚪', text: WALL_STATUS_LABELS.PENDING },
  NOT_APPLICABLE: { icon: '⛔', text: WALL_STATUS_LABELS.NOT_APPLICABLE },
};
const verdictOf = (status) => VERDICT[status] ?? { icon: '·', text: status ?? '—' };

const row = (label, value, unit = '') =>
  `<tr><th>${label}</th><td class="num">${value}${unit ? ` ${unit}` : ''}</td></tr>`;
const table = (rows) => `<div class="table-wrap"><table><tbody>${rows.join('')}</tbody></table></div>`;
const sourceList = (...list) => [...new Set(list.filter(Boolean))].join(' · ');

/** 계산과정 보기 — 슬래브 보고서와 동일한 마크업 (Print CSS 공유) */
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
        const v = verdictOf(s.status);
        rows.push([
          '판정',
          `${esc(s.comparison)}${s.ratio ? ` · ${esc(s.ratio)}` : ''}` +
            (s.status ? ` → <b>${v.icon} ${v.text}</b>` : ''),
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
  return (
    `<details class="calc-steps"><summary>계산과정<span class="calc-open-hint"> 보기</span></summary>` +
    `<ol class="calc-list">${items}</ol></details>`
  );
}

// ─────────────────────────────────────────────────────────────
// 상단 — 제목 · 출력 버튼 · 종합판정
// ─────────────────────────────────────────────────────────────

function renderVerdict(result) {
  const v = verdictOf(result.overall);
  const n = el('div', `verdict ${result.overall}`);
  n.append(el('p', null, '종합 판정'), el('h2', null, `${v.icon} ${v.text}`), el('p', null, result.overallReason));

  if (result.overall === 'NOT_APPLICABLE') return n;

  // ── 확정된 기준초과 / 자료 미확인을 **절대 한 칸에 섞지 않는다** ──────
  // "제품자료 확인 필요" 를 "문제 없음" 으로 오독하지 않게 하는 것이 이 블록의 목적이다.
  const split = el('div', 'verdict-split');
  const s = result.strength;
  const exceed = result.confirmedExceedances ?? [];
  const allPending = [...s.pendingMembers, ...(result.referenceList?.filter((m) => m.status === 'PENDING') || [])];

  split.append(
    el(
      'div',
      null,
      `<strong>판정 가능한 부재</strong><span>${s.maxUtilization === null ? '—' : `최대 응력비 ${pct(s.maxUtilization)}`}</span>` +
        `<small>${s.governingLabel ? `지배부재 ${esc(s.governingLabel)}` : '판정 가능한 부재 없음'}</small>`,
    ),
    el(
      'div',
      exceed.length ? 'verdict-exceed' : null,
      `<strong>이미 확인된 기준 초과</strong>` +
        (exceed.length
          ? `<ul class="src-list" style="margin:4px 0 0; padding-left:16px;">${exceed
              .map(
                (m) =>
                  `<li>${esc(m.label)} — ${esc(WALL_GOVERNING_LABELS[m.governingCheck] ?? '')} ${pct(m.utilization)}</li>`,
              )
              .join('')}</ul><small>참고검토 결과이며 전제값 확인이 필요합니다</small>`
          : `<span>없음</span><small>기준을 초과한 항목이 없습니다</small>`),
    ),
    el(
      'div',
      null,
      `<strong>제품자료 확인 필요</strong>` +
        (allPending.length
          ? `<ul class="src-list" style="margin:4px 0 0; padding-left:16px;">${allPending.map((m) => `<li>${esc(m.label)}</li>`).join('')}</ul>`
          : `<span>없음</span><small>모든 부재의 근거값이 확정되었습니다</small>`),
    ),
  );
  n.append(split);
  return n;
}

// ─────────────────────────────────────────────────────────────
// 1. 검토 개요 · 2. 입력조건
// ─────────────────────────────────────────────────────────────

function renderOverview(result) {
  const i = result.input;
  const scope = result.scope;
  const n = el('div', 'overview');
  n.innerHTML =
    `<h3>1. 검토 개요</h3>` +
    table([
      row('검토 대상', scope.supportedSystems.join(', ')),
      row('하중전달 경로', scope.loadPath),
      row('적용 모델', scope.loadPathModel),
      row('하중조합', `CASE 1 (${result.combination.label}), 허용응력 증가계수 ${n2(result.combination.factor)}`),
      row('벽체 규모', `높이 ${n2(i.wallHeight_m)} m · 두께 ${mm(i.wallThickness_mm)} · 장변 ${n2(i.wallLongSide_m)} m`),
    ]);
  return n;
}

function renderInputs(result) {
  const i = result.input;
  const panel = result.panel;
  const wale = result.members?.wale;
  const tie = result.members?.formTie;
  const concrete = CONCRETE_TYPES[i.concreteType] ?? CONCRETE_TYPES.normal;
  const additive = ADDITIVE_FACTORS[i.additive] ?? ADDITIVE_FACTORS.none;

  const rows = [
    row('벽체 높이 H <small>(1회 타설높이)</small>', n2(i.wallHeight_m), 'm'),
    row('벽체 두께 t', mm(i.wallThickness_mm)),
    row('벽체 장변 길이', n2(i.wallLongSide_m), 'm'),
    row('콘크리트 타설속도 R', n2(i.pourRate_mph), 'm/hr'),
    row('콘크리트 온도 T', n1(i.temperature_C), '℃'),
    row('콘크리트 종류', `${concrete.label} (${concrete.unitWeight} kN/m³)`),
    row('시멘트·첨가물', `${additive.label} (Cc = ${n2(additive.value)})`),
    row('슬럼프', mm(i.slump_mm)),
    row('유로폼 규격', `${panel.label} <small>(면판 합판 ${mm(panel.faceThickness_mm)})</small>`),
    row(
      '패널 리브 간격',
      `${mm(result.layout?.ribSpacing_mm ?? panel.ribSpacing_mm)} <span class="badge need-product">제품자료 확인 필요</span>`,
    ),
    row('띠장 수직간격', mm(i.waleSpacing_mm)),
    row('폼타이 수평간격', mm(i.tieSpacingH_mm)),
    row('폼타이 수직간격 <small>(자동 = 띠장 수직간격)</small>', mm(i.waleSpacing_mm)),
    row('띠장 규격', wale ? `${wale.spec.label} ${wale.pieces}본` : '—'),
    row('폼타이 종류', tie ? tie.tie.label : '—'),
    row('표면 등급', i.grade === 'A' ? 'A급' : i.grade === 'C' ? 'C급' : 'B급'),
  ];

  const n = el('div', 'overview');
  n.innerHTML = `<h3>2. 입력조건</h3>` + table(rows);
  return n;
}

// ─────────────────────────────────────────────────────────────
// 3. 설계 측압
// ─────────────────────────────────────────────────────────────

function renderPressure(result) {
  const P = result.pressure;
  const i = P.inputs;
  const n = el('div', 'overview');

  if (!P.applicable) {
    n.innerHTML =
      `<h3>3. 설계 측압</h3>` +
      `<p class="src-line">벽체 상세식 적용범위를 벗어나 측압을 산정하지 않았습니다.</p>` +
      P.blockingReasons.map((r) => `<p class="src-line">· ${esc(r.text)}</p>`).join('') +
      `<p class="src-line">근거: ${esc(PRESSURE_RULES.source)}</p>`;
    return n;
  }

  n.innerHTML =
    `<h3>3. 설계 측압</h3>` +
    table([
      row('단위중량 계수 Cw', `${n2(i.Cw)} <small>(${esc(i.Cw_rule)})</small>`),
      row('첨가물 계수 Cc', n2(i.Cc)),
      row(`적용 공식 <small>식(${P.formula.key})</small>`, `<code>${esc(P.formula.text)}</code>`),
      row('공식값 P<sub>f</sub>', n3(P.formulaPressure), 'kN/m²'),
      row('하한 30·Cw <small>(최솟값)</small>', n3(P.minimumPressure), 'kN/m²'),
      row('상한 W·H <small>(정수압)</small>', n3(P.hydrostaticPressure), 'kN/m²'),
      row('<b>설계 측압 P</b>', `<b>${n3(P.designPressure)}</b>`, 'kN/m²'),
      row('<b>지배 조건</b>', `<b>${esc(P.governingLabel)}</b>`),
      row('콘크리트 헤드 H₁ <small>(참고값)</small>', n3(P.concreteHead_m), 'm'),
      row('측압 분포', P.distribution.model),
    ]) +
    calcSteps(buildPressureSteps(result)) +
    P.warnings.map((w) => `<p class="src-line caution">⚠ ${esc(w.text)}</p>`).join('') +
    `<p class="src-line">근거: ${esc(sourceList(P.sources.formula, P.sources.Cw, P.sources.Cc))}</p>` +
    `<p class="src-line">· 상·하한은 <b>P = min( max(P_f, 30·Cw), W·H )</b> 순서로 적용합니다. ` +
    `측압은 정수압을 넘을 수 없으므로 상한을 최종 적용합니다.</p>` +
    `<p class="src-line">· 최소 수평하중 ${n1(P.horizontalLoadNote.value)} kN/m² 는 ${esc(P.horizontalLoadNote.purpose)}이므로 측압에 가산하지 않았습니다 (${esc(P.horizontalLoadNote.source)}).</p>`;
  return n;
}

// ─────────────────────────────────────────────────────────────
// 4~6. 부재 검토 (유로폼 · 띠장 · 폼타이)
// ─────────────────────────────────────────────────────────────

/** PENDING 부재 안내 — 억지로 판정하지 않고 무엇이 없는지 밝힌다 */
function pendingBlock(pending) {
  if (!pending) return '';
  return (
    `<div class="pending-note">` +
    `<p><strong>⚪ ${esc(pending.title)}</strong></p>` +
    `<p>${esc(pending.reason)}</p>` +
    `<ul>${pending.required.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` +
    `<p class="src">${esc(pending.action)}</p>` +
    (pending.note ? `<p class="src">${esc(pending.note)}</p>` : '') +
    `</div>`
  );
}

const checkRow = (label, check, fmtA = n3, fmtB = n2, unit = 'MPa', isReference = false) => {
  if (!check) return '';
  let v = verdictOf(check.status);
  // 참고검토(전제값이 가정인 검토)의 초과는 '부적정'이 아니라 '기준초과'로 표기한다
  if (isReference && check.status === 'FAIL') v = { icon: '🟠', text: '기준초과' };
  const allow = check.allowable === null ? '<b>미확정</b>' : `${fmtB(check.allowable)} ${unit}`;
  return row(
    label,
    `${fmtA(check.actual)} ${unit} / ${allow} <small>(${check.status === 'PENDING' ? '최종판정 보류' : `응력비 ${pct(check.utilization)}`})</small> ${v.icon}`,
  );
};

function renderPanelSection(result) {
  const euroform = result.members.euroform;
  const face = result.members.panelFace;
  const frame = result.members.panelFrame;
  const isRef = face.isReferenceCheck === true;
  const n = el('div', 'overview');

  n.innerHTML =
    `<h3>4. 유로폼 검토</h3>` +
    `<h4>4-1. 패널 허용하중 — 종합판정 대상</h4>` +
    table([
      row('<b>판정</b>', `<b>${verdictOf(euroform.status).icon} ${verdictOf(euroform.status).text}</b>`),
      row('설계측압 P', n3(euroform.actual), 'kN/m²'),
      row('패널 허용하중', `${n2(euroform.allowable)} kN/m² <small>(${esc(euroform.allowableSource)})</small>`),
      row('사용률', `<b>${pct(euroform.utilization)}</b>`),
    ]) +
    (euroform.precondition ? `<p class="src-line">· ${esc(euroform.precondition)}</p>` : '') +
    (euroform.nonStandardNote ? `<p class="src-line caution">⚠ ${esc(euroform.nonStandardNote)}</p>` : '') +
    `<h4>4-2. 면판 (합판) — 참고검토</h4>` +
    table([
      row('부담폭', mm(face.tributaryWidth_mm)),
      row('선하중 w = P × 부담폭', n3(face.lineLoad_Nmm), 'N/mm'),
      row('지간 L <small>(리브 간격)</small>', mm(face.span_mm)),
      row('해석 모델', face.model),
      checkRow('휨 fb (발생/허용)', face.bending, n3, n2, 'MPa', isRef),
      checkRow('전단 fs (발생/허용)', face.shear, n3, n2, 'MPa', isRef),
      checkRow('처짐 δ (발생/허용)', face.deflection, n3, n3, 'mm', isRef),
      row('<b>참고 판정</b>', `<b>${(isRef && face.status === 'FAIL') ? '🟠 참고검토 기준초과' : `${verdictOf(face.status).icon} ${verdictOf(face.status).text}`}</b> <small>(${WALL_GOVERNING_LABELS[face.governingCheck] ?? '—'} 지배, 응력비 ${pct(face.utilization)})</small>`),
      row('<b>허용 최대 리브 간격</b>', `<b>${mm(face.allowableSpacing_mm)}</b>`),
    ]) +
    calcSteps(buildPanelFaceSteps(result)) +
    `<p class="src-line">${esc(face.note)}</p>` +
    (face.assumedSpanNote ? `<p class="src-line caution">⚠ ${esc(face.assumedSpanNote)}</p>` : '') +
    `<p class="src-line">· 이 검토는 <b>입력한 리브 간격에서의 면판 부재 검토</b>이며, 4-1 의 패널 허용하중(제품 전체 성능)과는 층위가 다릅니다. ` +
    `여기서의 기준 초과는 제조사 인증 패널 자체가 불합격이라는 뜻이 아니라, 가정한 리브 간격·표면등급 조건에서 면판 기준을 넘는다는 뜻입니다.</p>` +
    `<p class="src-line">근거: ${esc(sourceList(face.bending.source, face.shear.source, face.deflection.source))}</p>` +
    `<h4>4-3. 세로프레임 (측면보강재) — 지간 = 띠장 수직간격</h4>` +
    table([
      row('규격 / 강종', `${esc(frame.spec.dimension)} · ${esc(frame.spec.steelGrade)}`),
      row('단면성능', `Z = ${Math.round(frame.section.Z).toLocaleString('ko-KR')} mm³ · I = ${Math.round(frame.section.I).toLocaleString('ko-KR')} mm⁴`),
      row('부담폭 <small>(패널 폭)</small>', mm(frame.tributaryWidth_mm)),
      row('선하중 w = P × 패널 폭', n3(frame.lineLoad_Nmm), 'N/mm'),
      row('지간 L <small>(띠장 수직간격)</small>', mm(frame.span_mm)),
      row('최대 휨모멘트 M = wL²/8', Math.round(frame.M).toLocaleString('ko-KR'), 'N·mm'),
      checkRow('휨 fb (발생/허용)', frame.bending),
      checkRow('처짐 δ (발생/허용)', frame.deflection, n3, n3, 'mm'),
      row('전단', '<small>미검토 — 아래 비고 참조</small>'),
      row('<b>판정</b>', `<b>${verdictOf(frame.status).icon} ${verdictOf(frame.status).text}</b> <small>(${WALL_GOVERNING_LABELS[frame.governingCheck] ?? '—'} 지배, 응력비 ${pct(frame.utilization)})</small>`),
      row('<b>허용 최대 띠장 수직간격</b>', `<b>${mm(frame.allowableSpacing_mm)}</b>`),
    ]) +
    calcSteps(buildPanelFrameSteps(result)) +
    `<p class="src-line">· ${esc(frame.tributaryNote)}</p>` +
    `<p class="src-line caution">⚠ ${esc(frame.shearNote)}</p>` +
    `<p class="src-line">근거: ${esc(sourceList(frame.sources.section, frame.sources.E, frame.sources.deflection))}</p>`;
  return n;
}

function renderWaleSection(result) {
  const m = result.members.wale;
  const n = el('div', 'overview');

  n.innerHTML =
    `<h3>5. 띠장 검토</h3>` +
    table([
      row('띠장 규격 / 본수', `${m.spec.label} × ${m.pieces}본`),
      row('단면성능 (1본)', `A = ${n1(m.section.A)} mm² · Z = ${n1(m.section.Z)} mm³ · I = ${Math.round(m.section.I).toLocaleString('ko-KR')} mm⁴ <small>(공칭치수에서 기하식으로 산출)</small>`),
      row('부담폭 <small>(띠장 수직간격 = 띠장이 부담하는 벽면 높이)</small>', mm(m.tributaryWidth_mm)),
      row('총 선하중 w = P × 부담폭', n3(m.totalLineLoad_Nmm), 'N/mm'),
      row(`1본 분담 선하중 <small>(w ÷ ${m.pieces})</small>`, n3(m.lineLoad_Nmm), 'N/mm'),
      row('지간 L <small>(폼타이 수평간격 — 폼타이가 띠장의 지점)</small>', mm(m.span_mm)),
      row('해석 모델', m.model),
      row('최대 휨모멘트 M = wL²/8 <small>(1본)</small>', Math.round(m.M).toLocaleString('ko-KR'), 'N·mm'),
      row('최대 전단력 V = wL/2 <small>(1본)</small>', Math.round(m.V).toLocaleString('ko-KR'), 'N'),
      checkRow('휨 fb (발생/허용)', m.bending),
      checkRow('전단 fs (발생/허용)', m.shear),
      checkRow('처짐 δ (발생/허용)', m.deflection, n3, n3, 'mm'),
      row('<b>판정</b>', `<b>${(!m.stressUserSupplied && m.status === 'PASS') ? '🟡 적정 (강종확인 요망)' : `${verdictOf(m.status).icon} ${verdictOf(m.status).text}`}</b>` + (m.pending ? '' : ` <small>(${WALL_GOVERNING_LABELS[m.governingCheck] ?? '—'} 지배, 응력비 ${pct(m.utilization)})</small>`)),
      ...(m.pending ? [] : [row('<b>허용 최대 폼타이 수평간격</b>', `<b>${mm(m.allowableSpacing_mm)}</b>`)]),
    ]) +
    pendingBlock(m.pending) +
    calcSteps(buildWaleSteps(result)) +
    (!m.stressUserSupplied
      ? `<p class="src-line caution">⚠ 띠장 허용응력은 강종 ${esc(m.presetSteelGrade ?? 'SGT275')} 를 가정해 산정한 값입니다 ` +
        `(fb = 0.66Fy = ${n2(m.allowableBending_MPa)} MPa, fs = 0.40Fy = ${n2(m.allowableShear_MPa)} MPa). ` +
        `실제 현장 강관의 강종을 확인하고, 다르면 고급 설정에 허용응력을 직접 입력하십시오.</p>`
      : '') +
    `<p class="src-line">· 해석가정: 2본 띠장이 동일 지점에서 충분히 결속되어 하중을 균등 분담하는 것으로 가정합니다.</p>` +
    `<p class="src-line">· 다발 처리: ${esc(WALE_BUNDLE_RULE.model)}. ${esc(WALE_BUNDLE_RULE.equivalence)} <span class="badge assumption">해석 가정</span></p>` +
    `<p class="src-line">· 단면성능은 공칭치수에서 기하식으로 산출합니다 — ${esc(m.spec.sectionFormula.A)}, ${esc(m.spec.sectionFormula.I)}, ${esc(m.spec.sectionFormula.Z)}</p>` +
    `<p class="src-line">근거: ${esc(sourceList(m.sources.section, m.sources.shapeFactor, m.sources.deflection))}</p>`;
  return n;
}

function renderFormTieSection(result) {
  const m = result.members.formTie;
  const n = el('div', 'overview');

  n.innerHTML =
    `<h3>6. 폼타이 검토</h3>` +
    table([
      row('폼타이 종류', m.tie.label + (m.tie.boltDiameter_mm ? ` <small>(볼트지름 ${n1(m.tie.boltDiameter_mm)}mm)</small>` : '')),
      row('부담면적', `${esc(m.tributaryNote)} = ${n4(m.tributaryArea_m2)}`, 'm²'),
      row('<b>작용 인장력 Ft = P × 부담면적</b>', `<b>${n3(m.tension_kN)}</b> kN <small>(= ${Math.round(m.tension_N).toLocaleString('ko-KR')} N)</small>`),
      row('기준 인장하중 <small>(KDS 표 2.4-1)</small>', n1(m.tensileLoad_kN), 'kN'),
      row('안전율 <small>(거푸집 긴결재)</small>', n1(m.safetyFactor)),
      row('<b>허용인장하중</b>', `<b>${esc(m.allowableFormula)}</b> <small>(상수가 아니라 매 계산 시 산출)</small>`),
      row('<b>사용률</b>', `<b>${pct(m.utilization)}</b>`),
      row('<b>판정</b>', `<b>${verdictOf(m.status).icon} ${verdictOf(m.status).text}</b>`),
      row('<b>허용 최대 폼타이 수평간격</b>', `<b>${mm(m.allowableSpacing_mm)}</b> <small>(폼타이 단독 인장한계)</small>`),
      row('<b>전체 시스템 지배 허용간격</b>', `<b>${mm(result.members.wale.allowableSpacing_mm)}</b> <small>(지배부재: 수평 띠장)</small>`),
    ]) +
    calcSteps(buildFormTieSteps(result)) +
    `<p class="src-line">허용인장하중은 고정 상수가 아니라 인장하중 ÷ 안전율로 매번 산출합니다.</p>` +
    `<p class="src-line">근거: ${esc(sourceList(m.sources.tensileLoad, m.sources.safetyFactor, m.sources.allowable))}</p>`;
  return n;
}

// ─────────────────────────────────────────────────────────────
// 7. 종합판정 · 개선안
// ─────────────────────────────────────────────────────────────

function renderSummary(result) {
  const ul = el('ul', 'summary');
  for (const m of result.memberList) {
    const v = verdictOf(m.status);
    const li = el('li', m.status);
    let nums = '';
    if (m.member === 'formTie') {
      nums = `작용 인장력 <b>${n3(m.tension_kN)} kN</b> / 허용 <b>${n2(m.allowable_kN)} kN</b>`;
    } else if (m.member === 'euroform') {
      nums = `설계측압 <b>${n3(m.actual)} kN/m²</b> / 허용 <b>${n2(m.allowable)} kN/m²</b>`;
    } else if (m.status === 'PENDING') {
      nums = `근거 성능값 미확보 — <b>${esc(m.pending?.required?.join(', ') ?? '성능값 확인 필요')}</b>`;
    } else {
      nums = `현재 ${m.spacingLabel} <b>${mm(m.actualSpacing_mm)}</b> <small>(${WALL_GOVERNING_LABELS[m.governingCheck] ?? '—'} 지배)</small> / 허용 최대 <b>${mm(m.allowableSpacing_mm)}</b>`;
    }
    li.append(
      el('span', 'name', m.label),
      el('span', 'nums', nums),
      el('span', 'tag', `${v.icon} ${v.text}`),
    );
    ul.append(li);
  }

  // 참고검토 항목도 같은 표에 싣되 '참고' 임을 분명히 한다 (숨기면 오독을 부른다)
  for (const m of result.referenceList ?? []) {
    const isRef = m.isReferenceCheck === true;
    const v = isRef && m.status === 'FAIL' ? { icon: '🟠', text: '기준초과' } : verdictOf(m.status);
    const li = el('li', m.status);
    li.append(
      el('span', 'name', `${m.label} <small>(참고검토)</small>`),
      el(
        'span',
        'nums',
        `현재 ${m.spacingLabel} <b>${mm(m.actualSpacing_mm)}</b> <small>(${WALL_GOVERNING_LABELS[m.governingCheck] ?? '—'} 지배, 응력비 ${pct(m.utilization)})</small> / 허용 최대 <b>${mm(m.allowableSpacing_mm)}</b>`,
      ),
      el('span', 'tag', `${v.icon} ${v.text}`),
    );
    ul.append(li);
  }
  return ul;
}

function renderVerdictSection(result) {
  const n = el('div', 'overview');
  n.innerHTML = `<h3>7. 종합판정</h3>`;
  n.append(renderSummary(result));

  const v = verdictOf(result.overall);
  n.insertAdjacentHTML(
    'beforeend',
    table([
      row('<b>종합판정</b>', `<b>${v.icon} ${v.text}</b>`),
      row('사유', result.overallReason),
      row('판정 가능한 부재의 최대 응력비', result.strength.maxUtilization === null ? '—' : pct(result.strength.maxUtilization)),
      row('지배부재', result.strength.governingLabel ?? '—'),
    ]) +
      `<p class="src-line">· 한 부재라도 부적정이면 종합판정은 <b>부적정</b>입니다.</p>` +
      `<p class="src-line">· 판정 가능한 부재가 모두 만족하더라도 <b>참고검토에서 기준을 초과한 항목이 있으면</b> ` +
      `종합판정을 <b>적정</b>으로 표시하지 않고 <b>기준 초과 항목 있음</b>으로 표시합니다.</p>` +
      `<p class="src-line">· 근거 성능값이 확정되지 않아 판정할 수 없는 부재가 있으면 <b>최종판정 보류</b>로 표시하며, ` +
      `임의의 성능값을 가정해 적정으로 처리하지 않습니다.</p>`,
  );
  return n;
}

function renderFixes(result) {
  const rec = buildWallRecommendations(result);
  const n = el('div', 'fixes');
  n.append(el('h3', null, '개선안'));

  if (!rec.applicable) {
    for (const it of rec.items) {
      const d = el('div', 'fix');
      d.append(el('h4', null, it.title), el('p', null, it.body));
      if (it.action) d.append(el('p', null, `<strong>${esc(it.action)}</strong>`));
      n.append(d);
    }
    return n;
  }

  const safeItems = rec.items.filter((i) => !i.needsReduction && i.solvable);
  const reduceItems = rec.items.filter((i) => i.needsReduction && i.solvable);
  const infoItems = rec.items.filter((i) => !i.solvable);

  const renderFixItem = (it) => {
    let s = `<div class="fix${it.needsReduction ? '' : ' fix-info'}">`;
    s += `<h4>${it.label}${it.needsReduction ? ' — 조정 필요' : ''}</h4>`;
    s += `<p>현재 <span class="big">${esc(String(it.current))}${esc(it.unit)}</span>`;
    if (it.solvable) {
      s += ` → ${it.needsReduction ? '허용 최대' : '계산상 허용한계'} <span class="big">${esc(Number(it.allowable).toFixed(it.unit === 'mm' ? 0 : 2))}${esc(it.unit)}</span>`;
      if (it.recommended !== null) s += ` <small>(실무 배치 제안 ${esc(String(it.recommended))}${esc(it.unit)} 이하)</small>`;
    } else {
      s += ` → <span class="big">조정만으로 해결 불가</span>`;
    }
    s += `</p>`;
    if (it.govNote) s += `<p class="src-line"><strong>${esc(it.govNote)}</strong></p>`;
    s += `<p class="src-line">${esc(it.note)}</p></div>`;
    return s;
  };

  if (safeItems.length > 0) {
    n.insertAdjacentHTML('beforeend', '<p><strong>[현재 배치 안전여유]</strong></p>');
    for (const it of safeItems) n.insertAdjacentHTML('beforeend', renderFixItem(it));
  }
  if (reduceItems.length > 0) {
    n.insertAdjacentHTML('beforeend', '<p><strong>[조정 필요]</strong></p>');
    for (const it of reduceItems) n.insertAdjacentHTML('beforeend', renderFixItem(it));
  }
  if (infoItems.length > 0) {
    for (const it of infoItems) n.insertAdjacentHTML('beforeend', renderFixItem(it));
  }

  n.insertAdjacentHTML('beforeend', `<p class="src-line">${esc(rec.note)}</p>`);

  if (rec.pendingMembers.length) {
    const d = el('div', 'fix fix-info');
    d.append(el('h4', null, '검토보류 부재 — 필요한 자료'));
    for (const p of rec.pendingMembers) {
      d.insertAdjacentHTML(
        'beforeend',
        `<p><strong>${esc(p.label)}</strong> — ${esc(p.pending?.action ?? '근거 성능값을 확보하십시오.')}</p>` +
          `<ul class="src-list">${(p.pending?.required ?? []).map((r) => `<li>${esc(r)}</li>`).join('')}</ul>`,
      );
    }
    n.append(d);
  }
  return n;
}

// ─────────────────────────────────────────────────────────────
// 8. 조립도 · 9. 상세 계산과정 · 10. 적용기준
// ─────────────────────────────────────────────────────────────

function renderAssemblyBlock(result) {
  const d = el('details', 'assembly');
  d.append(el('summary', null, '8. 벽체 유로폼 조립도'));
  const body = el('div', 'assembly-body');
  body.innerHTML = renderWallAssembly(result);
  d.append(body);
  return d;
}

function renderDetails(result) {
  const d = el('details', 'details');
  d.append(el('summary', null, '9. 상세 계산과정'));
  const body = el('div');
  const blocks = [
    ['STEP 1. 콘크리트 측압', buildPressureSteps(result)],
    ['STEP 2. 유로폼 검토 — 면판 (합판)', buildPanelFaceSteps(result)],
    ['STEP 2. 유로폼 검토 — 세로프레임', buildPanelFrameSteps(result)],
    ['STEP 3. 띠장 검토', buildWaleSteps(result)],
    ['STEP 4. 폼타이 검토', buildFormTieSteps(result)],
  ];
  for (const [title, steps] of blocks) {
    body.insertAdjacentHTML('beforeend', `<h3>${esc(title)}</h3>` + calcSteps(steps));
  }
  body.insertAdjacentHTML(
    'beforeend',
    `<p class="src-line">표시값은 계산엔진 결과를 그대로 옮겨 적은 것이며, 표시용 재계산을 하지 않습니다.</p>`,
  );
  d.append(body);
  return d;
}

function renderScopeNotes(result) {
  const n = el('div', 'overview');
  n.innerHTML =
    `<h3>10. 적용기준 및 주의사항</h3>` +
    `<h4>적용기준</h4>` +
    `<ul class="src-list">` +
    `<li>콘크리트 측압 — KDS 21 50 00 1.6.3 식(1.6-1)·(1.6-3)·(1.6-4), 표 1.6-1, 표 1.6-2 ` +
    `<small>(최솟값 30·Cw, 최댓값 W·H)</small></li>` +
    `<li>유로폼(강제 틀 합판 거푸집) 패널 허용하중 40.0 kN/m² — KDS 21 50 00 2.2.4(3), KS F 8006</li>` +
    `<li>유로폼 호칭·치수 — KDS 21 50 00 표 2.2-3</li>` +
    `<li>세로프레임(측면보강재) SS410 63.5×4 F Profile, Z=3,630 mm³ / I=118,500 mm⁴ / fb=271 MPa — KDS 21 50 00 표 2.2-4</li>` +
    `<li>합판 E=11,000 / fb=16.8 / fs=0.63 MPa — KDS 21 50 00 표 2.2-2 (KS F 3110)</li>` +
    `<li>허용처짐 min(상대변형 ln/n, 절대변형) — KDS 21 50 00 표 1.9-1</li>` +
    `<li>전단 형상계수 k — 사각형 1.5 / 원형 강관 2.0 — KCS 14 20 12 1.6.3(10)</li>` +
    `<li>폼타이 인장하중 — KDS 21 50 00 표 2.4-1 <small>(평 타이 29.4 / Φ13 36.0 / Φ16 72.0 kN)</small>, 안전율 2.0 — 표 1.8-3</li>` +
    `<li>강관 띠장 허용응력 fb=0.66Fy · fs=0.40Fy — KDS 14 30 10 식(4.5-14)·(4.5-18), 강종 SGT275 (KS D 3566)</li>` +
    `<li>강재 탄성계수 210,000 MPa — KDS 14 30 05 표 3.3-6</li>` +
    `<li>하중조합 CASE 1 (D+Lc+M), 허용응력 증가계수 1.00 — KDS 21 10 00 3.3.1 표 3.3-1</li>` +
    `<li>거푸집 널·수직부재·수평부재는 등분포하중 단순보로 검토 — KDS 21 50 00 3.1.3(3)</li>` +
    `<li>벽 거푸집 설계하중은 측압만 고려 — KDS 21 50 00 3.1.3(1)</li>` +
    `</ul>` +
    `<h4>설치조건 — 구조강도 검토와 별개 항목</h4>` +
    `<ul class="src-list">` +
    result.installationNotes.map((x) => `<li>${esc(x.text)} <small>(${esc(x.source)})</small></li>`).join('') +
    `</ul>` +
    `<h4>본 검토에 포함되지 않은 항목</h4>` +
    `<ul class="src-list">` +
    result.scope.excluded.map((x) => `<li>${esc(x)}</li>`).join('') +
    `</ul>` +
    `<h4>현장에서 반드시 확인할 값</h4>` +
    `<ul class="src-list">` +
    `<li><b>패널 리브 간격</b> — 기준에 규정이 없는 제품값입니다. 실제 사용 제품의 리브 간격을 실측해 입력하십시오.</li>` +
    `<li><b>패널의 KS F 8006 적합 여부</b> — 한국산업표준 외 제품은 공인시험기관에서 확인된 허용하중을 입력하십시오 (KDS 21 50 00 2.2.4(4)).</li>` +
    `<li><b>강관 띠장의 실제 강종</b> — 본 검토는 SGT275 를 가정했습니다. 다르면 허용응력을 직접 입력하십시오.</li>` +
    `<li><b>세로프레임 전단</b> — KDS 표 2.2-4 에 단면적·허용전단응력이 없어 검토하지 않았습니다.</li>` +
    `</ul>` +
    `<p class="src-line">· 적용범위 조건: 벽체 장변 ${n1(PRESSURE_RULES.minWallLongSide_m)}m 이상 · ` +
    `슬럼프 ${PRESSURE_RULES.maxSlump_mm}mm 이하 · 다짐깊이 ${n1(PRESSURE_RULES.maxCompactionDepth_m)}m 이하 · ` +
    `타설속도 ${n1(PRESSURE_RULES.maxPourRate_mph)} m/hr 이하 (${esc(PRESSURE_RULES.source)})</p>`;
  return n;
}

// ─────────────────────────────────────────────────────────────
// 전체 보고서
// ─────────────────────────────────────────────────────────────

export function renderWallReport(box, result) {
  box.innerHTML = '';
  box.hidden = false;

  box.append(el('h1', 'report-title', '벽체 유로폼 구조 안전성 간편 검토서'));

  const btnWrap = el('div', 'print-actions');
  const printBtn = el('button', 'print-btn', '🖨️ 보고서 출력');
  printBtn.type = 'button';
  printBtn.onclick = () => {
    box.querySelectorAll('details').forEach((d) => {
      d.open = true;
    });
    setTimeout(() => window.print(), 50);
  };
  btnWrap.append(printBtn);
  box.append(btnWrap);

  // 적용범위 게이트 불통과 — 부재검토 결과 자체가 없다
  if (result.overall === 'NOT_APPLICABLE') {
    for (const r of result.pressure.blockingReasons) {
      const w = el('div', 'scope-warning');
      w.append(
        el('h3', null, '⛔ 벽체 상세식 적용 대상이 아닙니다'),
        el('p', null, r.text),
        el('p', null, `<strong>필요 조치 — ${esc(r.action ?? '')}</strong>`),
        el('p', 'src', `근거: ${esc(PRESSURE_RULES.source)}`),
      );
      box.append(w);
    }
    box.append(renderVerdict(result));
    box.append(renderOverview(result));
    box.append(renderInputs(result));
    box.append(renderPressure(result));
    box.append(
      el(
        'p',
        'summary-scope',
        '측압을 산정할 수 없으므로 유로폼·띠장·폼타이 검토와 조립도를 생성하지 않았습니다.',
      ),
    );
    box.append(renderScopeNotes(result));
    return;
  }

  box.append(renderVerdict(result));
  box.append(renderOverview(result));
  box.append(renderInputs(result));
  box.append(renderPressure(result));
  box.append(renderPanelSection(result));
  box.append(renderWaleSection(result));
  box.append(renderFormTieSection(result));
  box.append(renderVerdictSection(result));
  box.append(renderFixes(result));
  box.append(renderAssemblyBlock(result));
  box.append(renderDetails(result));
  box.append(renderScopeNotes(result));
}
