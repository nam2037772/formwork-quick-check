/**
 * 벽체 유로폼 조립 개념도 (Native SVG) — 순수 렌더링 모듈.
 *
 * 이 파일은 **아무것도 계산하지 않는다.** (슬래브 `assembly.js` 와 같은 규약)
 * engine-wall.js 가 산출한 result(layout) 를 읽어 그림만 그린다.
 * 간격·단수·측압 어떤 값도 여기서 다시 계산하지 않는다.
 *
 * 도면 2매
 *   ① 정면도   — 유로폼 패널 · 수평 띠장 · 폼타이 배치와 두 간격 치수
 *   ② 수평 단면 — 콘크리트 벽 두께를 사이에 두고 양측 유로폼·띠장 2본·관통 폼타이
 *
 * 하중전달 순서: 콘크리트 측압 → 유로폼 패널 → 수평 띠장 → 폼타이
 */

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const isNum = (v) => Number.isFinite(v) && v > 0;
const fmt = (v) => (Number.isFinite(v) ? Math.round(v).toLocaleString('ko-KR') : '—');
const mmText = (v) => (Number.isFinite(v) ? `${fmt(v)}mm` : '—');

// 개념도가 지나치게 복잡해지지 않도록 하는 상한 (잘림이 아니라 축약)
const MAX_WALE_TIERS = 14;
const MAX_TIE_COLUMNS = 9;
const MAX_PANEL_JOINTS = 12;

// ─────────────────────────────────────────────────────────────
// 조립도 데이터 — 전부 기존 입력/결과에서 "읽기만" 한다
// ─────────────────────────────────────────────────────────────

export function buildWallAssemblyModel(result = {}) {
  const L = result?.layout ?? {};
  const m = result?.members ?? {};
  const panel = result?.panel ?? {};

  const waleSpacing_mm = isNum(L.waleSpacing_mm) ? L.waleSpacing_mm : 600;
  const wallHeight_mm = isNum(L.wallHeight_m) ? L.wallHeight_m * 1000 : 3000;

  // 띠장 단수 — 각 단의 부담높이가 띠장 수직간격이 되도록 배치한다
  const tierCount = Math.max(1, Math.min(MAX_WALE_TIERS, Math.round(wallHeight_mm / waleSpacing_mm)));

  return {
    wallHeight_mm,
    wallThickness_mm: isNum(L.wallThickness_mm) ? L.wallThickness_mm : 300,

    panelLabel: panel.label ?? '유로폼 패널',
    panelWidth_mm: isNum(L.panelWidth_mm) ? L.panelWidth_mm : 600,
    panelHeight_mm: isNum(L.panelHeight_mm) ? L.panelHeight_mm : 1200,
    ribSpacing_mm: isNum(L.ribSpacing_mm) ? L.ribSpacing_mm : null,
    faceThickness_mm: panel.faceThickness_mm ?? 12,

    waleLabel: m.wale?.spec?.label ?? '강관 Φ48.6×2.4',
    walePieces: isNum(L.walePieces) ? L.walePieces : 2,
    waleSpacing_mm,
    waleTierCount: tierCount,

    tieLabel: m.formTie?.tie?.label ?? '폼타이',
    tieSpacingH_mm: isNum(L.tieSpacingH_mm) ? L.tieSpacingH_mm : 600,
    tieSpacingV_mm: isNum(L.tieSpacingV_mm) ? L.tieSpacingV_mm : waleSpacing_mm,

    designPressure_kNm2: result?.pressure?.designPressure ?? null,
    overall: result?.overall ?? '',
  };
}

// ── SVG 조각 (슬래브 조립도와 같은 클래스·규약) ────────────────

const arrowDefs = (id) => `
  <marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7"
          orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 Z" fill="#4b5563"/></marker>`;

const concretePattern = (id) =>
  `<pattern id="${id}" width="13" height="13" patternUnits="userSpaceOnUse">` +
  `<rect width="13" height="13" fill="#e7e9ed"/>` +
  `<path d="M0 13 L13 0" stroke="#9aa3af" stroke-width="0.7" fill="none"/>` +
  `<circle cx="3.5" cy="4" r="1.1" fill="#9aa3af"/></pattern>`;

const dimH = (x1, x2, y, label, arrowId) =>
  `<line class="fq-dim" x1="${x1.toFixed(1)}" y1="${y}" x2="${x2.toFixed(1)}" y2="${y}"
        marker-start="url(#${arrowId})" marker-end="url(#${arrowId})"/>` +
  `<line class="fq-ext" x1="${x1.toFixed(1)}" y1="${y - 6}" x2="${x1.toFixed(1)}" y2="${y + 6}"/>` +
  `<line class="fq-ext" x1="${x2.toFixed(1)}" y1="${y - 6}" x2="${x2.toFixed(1)}" y2="${y + 6}"/>` +
  (label
    ? `<text class="fq-t sm" x="${((x1 + x2) / 2).toFixed(1)}" y="${y - 5}" text-anchor="middle">${esc(label)}</text>`
    : '');

const dimV = (y1, y2, x, label, arrowId) =>
  `<line class="fq-dim" x1="${x}" y1="${y1.toFixed(1)}" x2="${x}" y2="${y2.toFixed(1)}"
        marker-start="url(#${arrowId})" marker-end="url(#${arrowId})"/>` +
  (label
    ? `<text class="fq-t sm" x="${x - 4}" y="${((y1 + y2) / 2).toFixed(1)}" text-anchor="middle"
        transform="rotate(-90 ${x - 4} ${((y1 + y2) / 2).toFixed(1)})">${esc(label)}</text>`
    : '');

// ─────────────────────────────────────────────────────────────
// ① 정면도 — 유로폼 · 수평 띠장 · 폼타이 배치
// ─────────────────────────────────────────────────────────────

export function renderWallElevation(result) {
  const m = buildWallAssemblyModel(result);

  const W = 560;
  const H = 470;
  // 치수선은 전부 왼쪽에 모은다 (오른쪽은 부재명 열이므로 겹치면 안 된다)
  const X0 = 96; // 벽면 좌측
  const Y1 = 396; // 벽체 하단 (지반선)
  const availW = 258;
  const availH = 320;
  const LBX = 380; // 오른쪽 부재명 열

  // 정면도 폭은 폼타이 3경간을 보인다 (간격이 바뀌어도 도면 외곽은 유지)
  const bays = 3;
  const spanX_mm = m.tieSpacingH_mm * bays;
  const sx = availW / spanX_mm;
  const sy = availH / m.wallHeight_mm;

  const X1 = X0 + spanX_mm * sx;
  const Y0 = Y1 - m.wallHeight_mm * sy;

  const parts = [];

  // ── 콘크리트 벽 (배경 해칭) ──
  parts.push(
    `<rect data-wall="1" class="fq-ln" x="${X0}" y="${Y0.toFixed(1)}" width="${(X1 - X0).toFixed(1)}" height="${(Y1 - Y0).toFixed(1)}" fill="url(#fq-w-conc)"/>`,
  );

  // ── 유로폼 패널 세로 조인트 ──
  const jointCount = Math.min(MAX_PANEL_JOINTS, Math.floor(spanX_mm / m.panelWidth_mm));
  for (let i = 1; i <= jointCount; i += 1) {
    const x = X0 + i * m.panelWidth_mm * sx;
    if (x >= X1 - 0.5) break;
    parts.push(
      `<line data-panel-joint="1" class="fq-thin" x1="${x.toFixed(1)}" y1="${Y0.toFixed(1)}" x2="${x.toFixed(1)}" y2="${Y1.toFixed(1)}"/>`,
    );
  }
  // 패널 가로 조인트 (단 높이)
  const rowCount = Math.min(MAX_PANEL_JOINTS, Math.floor(m.wallHeight_mm / m.panelHeight_mm));
  for (let i = 1; i <= rowCount; i += 1) {
    const y = Y1 - i * m.panelHeight_mm * sy;
    if (y <= Y0 + 0.5) break;
    parts.push(
      `<line data-panel-joint="1" class="fq-thin" x1="${X0}" y1="${y.toFixed(1)}" x2="${X1.toFixed(1)}" y2="${y.toFixed(1)}"/>`,
    );
  }

  // ── 수평 띠장 (각 단은 부담높이 중앙에 놓인다) ──
  const waleY = [];
  for (let i = 1; i <= m.waleTierCount; i += 1) {
    const fromBottom_mm = m.waleSpacing_mm * (i - 0.5);
    if (fromBottom_mm > m.wallHeight_mm) break;
    const y = Y1 - fromBottom_mm * sy;
    waleY.push(y);
    parts.push(
      `<line data-wale="1" class="fq-tie" x1="${(X0 - 16).toFixed(1)}" y1="${y.toFixed(1)}" x2="${(X1 + 16).toFixed(1)}" y2="${y.toFixed(1)}"/>`,
    );
  }

  // ── 폼타이 (띠장 위치 × 폼타이 수평간격 교점) ──
  const tieX = [];
  const colCount = Math.min(MAX_TIE_COLUMNS, bays + 1);
  for (let i = 0; i < colCount; i += 1) tieX.push(X0 + i * m.tieSpacingH_mm * sx);
  for (const y of waleY) {
    for (const x of tieX) {
      parts.push(
        `<circle data-tie="1" class="fq-ln fq-w2" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="5" fill="#fff"/>` +
          `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2" fill="#1f2430"/>`,
      );
    }
  }

  // ── 지반선 ──
  parts.push(`<line class="fq-ln" x1="${X0 - 26}" y1="${Y1}" x2="${(X1 + 22).toFixed(1)}" y2="${Y1}"/>`);
  for (let x = X0 - 24; x < X1 + 22; x += 12) {
    parts.push(`<line class="fq-thin" x1="${x.toFixed(1)}" y1="${Y1}" x2="${(x - 9).toFixed(1)}" y2="${Y1 + 10}"/>`);
  }

  // ── 치수 ──
  const AR = 'fq-w-ar';
  const dims = [];
  if (tieX.length >= 2) {
    for (const x of tieX) {
      dims.push(`<line class="fq-ext" x1="${x.toFixed(1)}" y1="${Y1}" x2="${x.toFixed(1)}" y2="${Y1 + 40}"/>`);
    }
    dims.push(dimH(tieX[0], tieX[1], Y1 + 34, `폼타이 @${fmt(m.tieSpacingH_mm)}`, AR));
    for (let i = 1; i < tieX.length - 1; i += 1) {
      dims.push(dimH(tieX[i], tieX[i + 1], Y1 + 34, `@${fmt(m.tieSpacingH_mm)}`, AR));
    }
  }
  if (waleY.length >= 2) {
    dims.push(
      `<line class="fq-ext" x1="${(X0 - 16).toFixed(1)}" y1="${waleY[0].toFixed(1)}" x2="${X0 - 38}" y2="${waleY[0].toFixed(1)}"/>`,
      `<line class="fq-ext" x1="${(X0 - 16).toFixed(1)}" y1="${waleY[1].toFixed(1)}" x2="${X0 - 38}" y2="${waleY[1].toFixed(1)}"/>`,
      dimV(waleY[1], waleY[0], X0 - 34, `띠장 @${fmt(m.waleSpacing_mm)}`, AR),
    );
  }
  // 벽체 높이 — 부재명 열과 겹치지 않도록 왼쪽 끝에 둔다
  dims.push(
    `<line class="fq-ext" x1="${X0.toFixed(1)}" y1="${Y0.toFixed(1)}" x2="${X0 - 66}" y2="${Y0.toFixed(1)}"/>`,
    `<line class="fq-ext" x1="${X0.toFixed(1)}" y1="${Y1}" x2="${X0 - 66}" y2="${Y1}"/>`,
    dimV(Y0, Y1, X0 - 62, `H=${fmt(m.wallHeight_mm)}`, AR),
  );

  // ── 부재명 ──
  const labels = [
    `<text class="fq-t b" x="${LBX}" y="76">${esc(m.panelLabel)}</text>`,
    `<text class="fq-t sm" x="${LBX}" y="92">면판 합판 t=${esc(fmt(m.faceThickness_mm))}` +
      (m.ribSpacing_mm ? ` · 리브 @${esc(fmt(m.ribSpacing_mm))}` : '') +
      `</text>`,
    `<text class="fq-t b" x="${LBX}" y="126">수평 띠장</text>`,
    `<text class="fq-t sm" x="${LBX}" y="142">${esc(m.waleLabel)} ${esc(String(m.walePieces))}본 · @${esc(fmt(m.waleSpacing_mm))}</text>`,
    `<text class="fq-t b" x="${LBX}" y="176">${esc(m.tieLabel)}</text>`,
    `<text class="fq-t sm" x="${LBX}" y="192">수평 @${esc(fmt(m.tieSpacingH_mm))} × 수직 @${esc(fmt(m.tieSpacingV_mm))}</text>`,
    `<text class="fq-t b" x="${LBX}" y="226">콘크리트 벽</text>`,
    `<text class="fq-t sm" x="${LBX}" y="242">H=${esc(fmt(m.wallHeight_mm))} · t=${esc(fmt(m.wallThickness_mm))}</text>`,
    // 지시선
    `<line class="fq-ext" x1="${(X1 + 16).toFixed(1)}" y1="${(Y0 + 24).toFixed(1)}" x2="${LBX - 6}" y2="72"/>`,
    waleY.length
      ? `<line class="fq-ext" x1="${(X1 + 16).toFixed(1)}" y1="${waleY[0].toFixed(1)}" x2="${LBX - 6}" y2="122"/>`
      : '',
    waleY.length
      ? `<line class="fq-ext" x1="${tieX[tieX.length - 1].toFixed(1)}" y1="${waleY[0].toFixed(1)}" x2="${LBX - 6}" y2="172"/>`
      : '',
  ];

  const flow =
    `<text class="fq-t sm" x="24" y="22">하중전달: 콘크리트 측압 → 유로폼 패널 → 수평 띠장 → 폼타이</text>` +
    `<text class="fq-t sm" x="${W - 24}" y="${H - 10}" text-anchor="end">폼타이 ${bays}경간 범위만 표시 · 배치 개념도</text>` +
    (Number.isFinite(m.designPressure_kNm2)
      ? `<text class="fq-t sm" x="24" y="${H - 10}">설계 측압 P = ${esc(m.designPressure_kNm2.toFixed(2))} kN/m²</text>`
      : '');

  return (
    `<svg class="assembly-svg assembly-wall-elevation" viewBox="0 0 ${W} ${H}" role="img" ` +
    `aria-label="벽체 유로폼 정면도: 유로폼 패널, 수평 띠장, 폼타이 배치와 띠장 수직간격·폼타이 수평간격" ` +
    `xmlns="http://www.w3.org/2000/svg">` +
    `<defs>${arrowDefs(AR)}${concretePattern('fq-w-conc')}</defs>` +
    flow +
    parts.join('') +
    dims.join('') +
    labels.join('') +
    `</svg>`
  );
}

// ─────────────────────────────────────────────────────────────
// ② 수평 단면도 — 벽 두께 · 양측 유로폼 · 띠장 2본 · 관통 폼타이
// ─────────────────────────────────────────────────────────────

export function renderWallSection(result) {
  const m = buildWallAssemblyModel(result);

  const W = 560;
  const H = 260;
  const X0 = 62;
  const availW = 280;
  const CY = 122; // 벽체 중심선 y
  const LBX = 372;

  const bays = 2;
  const spanX_mm = m.tieSpacingH_mm * bays;
  const sx = availW / spanX_mm;
  const X1 = X0 + spanX_mm * sx;

  // 두께방향은 개념 배치(비축척) — 얇은 부재가 보이도록 한다
  const halfWall = 30;
  const panelT = 9;
  const waleR = 7;

  const parts = [];

  // ── 콘크리트 벽 (두께 t) ──
  parts.push(
    `<rect data-wall="1" class="fq-ln" x="${X0}" y="${CY - halfWall}" width="${(X1 - X0).toFixed(1)}" height="${halfWall * 2}" fill="url(#fq-ws-conc)"/>`,
  );

  // ── 양측 유로폼 패널 ──
  for (const sign of [-1, 1]) {
    const y = sign < 0 ? CY - halfWall - panelT : CY + halfWall;
    parts.push(
      `<rect data-panel="1" class="fq-ln" x="${X0}" y="${y}" width="${(X1 - X0).toFixed(1)}" height="${panelT}" fill="#e9ebef"/>`,
    );
  }

  // ── 수평 띠장 (양측, n본) — 단면이므로 원으로 보인다 ──
  const tieX = [];
  for (let i = 0; i <= bays; i += 1) tieX.push(X0 + i * m.tieSpacingH_mm * sx);

  const waleCenters = [];
  for (const sign of [-1, 1]) {
    const base = sign < 0 ? CY - halfWall - panelT - waleR - 1 : CY + halfWall + panelT + waleR + 1;
    for (let k = 0; k < m.walePieces; k += 1) {
      // n본을 폼타이 좌우로 나란히 배치한다
      const offset = (k - (m.walePieces - 1) / 2) * (waleR * 2 + 3);
      waleCenters.push({ y: base, offset, sign });
    }
  }
  for (const x of tieX) {
    for (const c of waleCenters) {
      parts.push(
        `<circle data-wale="1" class="fq-ln" cx="${(x + c.offset).toFixed(1)}" cy="${c.y}" r="${waleR}" fill="#fff"/>`,
      );
    }
  }

  // ── 폼타이 (벽체를 관통해 양측 띠장을 조인다) ──
  const tieTop = CY - halfWall - panelT - waleR * 2 - 8;
  const tieBot = CY + halfWall + panelT + waleR * 2 + 8;
  for (const x of tieX) {
    parts.push(
      `<line data-tie="1" class="fq-ln fq-w2" x1="${x.toFixed(1)}" y1="${tieTop}" x2="${x.toFixed(1)}" y2="${tieBot}"/>`,
      // 조임 철물 (양단)
      `<rect class="fq-ln" x="${(x - 6).toFixed(1)}" y="${tieTop - 5}" width="12" height="6" fill="#fff"/>`,
      `<rect class="fq-ln" x="${(x - 6).toFixed(1)}" y="${tieBot - 1}" width="12" height="6" fill="#fff"/>`,
    );
  }

  // ── 치수 ──
  const AR = 'fq-ws-ar';
  const dims = [
    dimV(CY - halfWall, CY + halfWall, X0 - 24, `t=${fmt(m.wallThickness_mm)}`, AR),
    `<line class="fq-ext" x1="${X0}" y1="${CY - halfWall}" x2="${X0 - 30}" y2="${CY - halfWall}"/>`,
    `<line class="fq-ext" x1="${X0}" y1="${CY + halfWall}" x2="${X0 - 30}" y2="${CY + halfWall}"/>`,
  ];
  if (tieX.length >= 2) {
    for (const x of tieX) {
      dims.push(`<line class="fq-ext" x1="${x.toFixed(1)}" y1="${tieBot + 6}" x2="${x.toFixed(1)}" y2="${tieBot + 44}"/>`);
    }
    dims.push(
      dimH(tieX[0], tieX[1], tieBot + 38, `폼타이 @${fmt(m.tieSpacingH_mm)}`, AR),
      dimH(tieX[1], tieX[2], tieBot + 38, `@${fmt(m.tieSpacingH_mm)}`, AR),
    );
  }

  const labels = [
    `<text class="fq-t b" x="${LBX}" y="60">콘크리트 벽 t=${esc(fmt(m.wallThickness_mm))}</text>`,
    `<text class="fq-t b" x="${LBX}" y="92">${esc(m.panelLabel)} (양측)</text>`,
    `<text class="fq-t b" x="${LBX}" y="124">수평 띠장 ${esc(m.waleLabel)}</text>`,
    `<text class="fq-t sm" x="${LBX}" y="140">${esc(String(m.walePieces))}본 · 폼타이 좌우로 나란히</text>`,
    `<text class="fq-t b" x="${LBX}" y="172">${esc(m.tieLabel)}</text>`,
    `<text class="fq-t sm" x="${LBX}" y="188">벽체 관통 · 수평 @${esc(fmt(m.tieSpacingH_mm))}</text>`,
    `<line class="fq-ext" x1="${X1.toFixed(1)}" y1="${CY}" x2="${LBX - 6}" y2="56"/>`,
    `<line class="fq-ext" x1="${X1.toFixed(1)}" y1="${CY + halfWall + panelT / 2}" x2="${LBX - 6}" y2="88"/>`,
    `<line class="fq-ext" x1="${(tieX[tieX.length - 1] + 12).toFixed(1)}" y1="${CY + halfWall + panelT + waleR}" x2="${LBX - 6}" y2="120"/>`,
    `<line class="fq-ext" x1="${tieX[tieX.length - 1].toFixed(1)}" y1="${tieBot}" x2="${LBX - 6}" y2="168"/>`,
  ];

  const note = `<text class="fq-t sm" x="24" y="22">수평 단면 — 벽체를 위에서 자른 면 (두께방향 비축척)</text>`;

  return (
    `<svg class="assembly-svg assembly-wall-section" viewBox="0 0 ${W} ${H}" role="img" ` +
    `aria-label="벽체 유로폼 수평 단면도: 콘크리트 벽 두께를 사이에 두고 양측 유로폼 패널, 수평 띠장 2본, 관통 폼타이" ` +
    `xmlns="http://www.w3.org/2000/svg">` +
    `<defs>${arrowDefs(AR)}${concretePattern('fq-ws-conc')}</defs>` +
    note +
    parts.join('') +
    dims.join('') +
    labels.join('') +
    `</svg>`
  );
}

// ─────────────────────────────────────────────────────────────
// 설명표 · 안내문
// ─────────────────────────────────────────────────────────────

export const WALL_ASSEMBLY_DISCLAIMER =
  '본 조립도는 입력된 배치와 구조검토 결과를 시각화한 현장용 개념도이며, ' +
  '설계도서·시공상세도 또는 전문 구조도면을 대체하지 않습니다. 실제 시공 시 구조검토 결과 및 현장조건을 확인하십시오.';

export function renderWallAssemblyTable(result) {
  const m = buildWallAssemblyModel(result);
  const rows = [
    ['콘크리트 벽', `H=${mmText(m.wallHeight_mm)} · t=${mmText(m.wallThickness_mm)}`],
    ['유로폼 패널', `${m.panelLabel} · 면판 합판 ${mmText(m.faceThickness_mm)}`],
    ['패널 리브 간격', mmText(m.ribSpacing_mm)],
    ['수평 띠장', `${m.waleLabel} ${m.walePieces}본 @${fmt(m.waleSpacing_mm)}`],
    ['폼타이', `${m.tieLabel} · 수평 @${fmt(m.tieSpacingH_mm)} × 수직 @${fmt(m.tieSpacingV_mm)}`],
  ];
  return (
    `<div class="table-wrap"><table class="assembly-table"><tbody>` +
    rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('') +
    `</tbody></table></div>`
  );
}

/** 조립도 전체 블록 (정면도 + 수평 단면 + 설명표 + 면책) */
export function renderWallAssembly(result) {
  return (
    `<div class="assembly-lead">` +
    `<p class="assembly-head"><strong>벽체 유로폼 조립도</strong>` +
    `<span class="assembly-scale">현재 검토 입력조건에 따른 현장 조립 개념도 · 비축척</span></p>` +
    `<figure class="assembly-fig">` +
    `<figcaption>정면도 <small>유로폼 패널 · 수평 띠장 · 폼타이 배치</small></figcaption>` +
    renderWallElevation(result) +
    `</figure>` +
    `</div>` +
    `<figure class="assembly-fig">` +
    `<figcaption>수평 단면도 <small>콘크리트 벽 · 양측 유로폼 · 띠장 · 관통 폼타이</small></figcaption>` +
    renderWallSection(result) +
    `</figure>` +
    renderWallAssemblyTable(result) +
    `<p class="assembly-disclaimer">${esc(WALL_ASSEMBLY_DISCLAIMER)}</p>`
  );
}
