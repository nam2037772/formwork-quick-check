/**
 * 조립 개념도 (Native SVG) — 순수 렌더링 모듈.
 *
 * 이 파일은 **아무것도 계산하지 않는다.**
 * engine.js 가 산출한 결과(result)와 사용자가 입력한 값(input)을 그대로 읽어 그림만 그린다.
 * 하중·간격·수평연결재 단수 등 어떤 값도 여기서 다시 계산하지 말 것.
 *
 * 도면의 부재관계는 절차서의 하중전달 순서를 따른다.
 *   거푸집 널(합판) → 장선 → 멍에 → 동바리 → 바닥
 *
 * 방향 규약 (engine.js 의 검토모델과 동일):
 *   · 멍에는 동바리 사이(supportSpacing_mm)를 지지한다  → 멍에는 동바리간격 X 방향으로 길다
 *   · 장선은 멍에 사이(bearerSpacing_mm)를 지지한다      → 장선은 멍에와 직교한다
 *   · 장선간격(joistSpacing_mm)은 멍에 길이방향으로 잰다
 * 따라서 단면도는 "멍에 길이방향 절단면"이며, 이 면에서 장선은 잘린 단면(@장선간격),
 * 동바리는 @동바리간격 X 로 보인다.
 */

// ── 문자열 유틸 ────────────────────────────────
const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const isNum = (v) => Number.isFinite(v) && v > 0;
/** 1234 → "1,234" (값이 없으면 "—", undefined/null 을 화면에 내보내지 않는다) */
const fmt = (v) => (Number.isFinite(v) ? Math.round(v).toLocaleString('ko-KR') : '—');
const mmText = (v) => (Number.isFinite(v) ? `${fmt(v)}mm` : '—');

const pick = (...vals) => vals.find((v) => Number.isFinite(v));
const text = (...vals) => vals.find((v) => typeof v === 'string' && v.length > 0);

// 도면이 지나치게 복잡해지지 않도록 하는 상한 (개념도이므로 잘림이 아니라 축약)
const MAX_JOIST_LINES = 40;

// ─────────────────────────────────────────────────────────────
// 조립도 데이터 — 전부 기존 입력/결과에서 "읽기만" 한다
// ─────────────────────────────────────────────────────────────

/**
 * @param {Object} input  사용자 입력 (review() 에 넘긴 그 객체)
 * @param {Object} result review() 의 반환값
 */
export function buildAssemblyModel(input = {}, result = {}) {
  const src = { ...(result?.input ?? {}), ...(input ?? {}) };
  const members = result?.members ?? {};
  const layout = result?.layout ?? {};
  const tie = result?.lateralTie ?? {};

  const joistSection = members.joist?.section ?? {};
  const bearerSection = members.bearer?.section ?? {};

  const joistSpacing_mm = pick(src.joistSpacing_mm, members.plywood?.actualSpacing_mm);
  const bearerSpacing_mm = pick(src.bearerSpacing_mm, layout.supportSpacingY_mm, members.joist?.actualSpacing_mm);
  const supportSpacingX_mm = pick(layout.supportSpacingX_mm, src.supportSpacing_mm, members.bearer?.actualSpacing_mm);

  // 조정이 필요한 부재의 "이미 계산된" 권장간격만 옮겨 적는다 (재계산 없음)
  const adjustments = Object.values(members)
    .filter((m) => m && m.status && m.status !== 'PASS')
    .map((m) => ({
      label: m.label,
      spacingLabel: m.spacingLabel,
      current_mm: m.actualSpacing_mm,
      recommended_mm: m.recommendedSpacing_mm,
      solvable: Number.isFinite(m.allowableSpacing_mm) && m.allowableSpacing_mm > 0,
    }));

  return {
    slabThickness_mm: pick(src.slabThickness_mm),
    plywoodThickness_mm: pick(src.plywoodThickness_mm, 12),

    joistName: text(joistSection.label, src.joistSection, '장선재'),
    joistWidth_mm: pick(joistSection.b, 84),
    joistSpacing_mm,

    bearerName: text(bearerSection.label, src.bearerSection, '멍에재'),
    bearerDepth_mm: pick(bearerSection.h, 84),
    bearerSpacing_mm,

    supportName: '파이프서포트',
    supportFullName: text(members.pipeSupport?.label, '파이프서포트'),
    supportSpacingX_mm,
    supportSpacingY_mm: pick(layout.supportSpacingY_mm, bearerSpacing_mm),
    supportHeight_mm: pick(src.supportHeight_mm, tie.supportHeight_mm),

    tie: {
      required: tie.required === true,
      tierCount: Number.isFinite(tie.tierCount) ? tie.tierCount : 0,
      directions: Number.isFinite(tie.directions) ? tie.directions : 2,
      maxTierSpacing_mm: pick(tie.maxTierSpacing_mm),
      actualTierSpacing_mm: pick(tie.actualTierSpacing_mm),
    },

    // 판정은 그대로 받아 표시만 한다
    overall: text(result?.overall, ''),
    strengthStatus: text(result?.strength?.status, ''),
    needsAdjustment: result?.strength?.status === 'FAIL' || result?.strength?.status === 'WARN',
    adjustments,
  };
}

// ── SVG 조각 ───────────────────────────────────

// 선/글자 스타일은 styles.css 의 `.assembly-svg .fq-*` 규칙에 있다.
// (SVG 안에 <style> 를 두면 innerHTML 파싱 단계에서 통째로 잘려나가는 파서가 있다)
// fill 과 일부 stroke-width 는 요소의 속성으로 지정한다 — CSS 로 선언하면
// 패턴 채우기(fill="url(#...)")를 덮어써 버리기 때문이다.

const arrowDefs = (id) => `
  <marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7"
          orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 Z" fill="#4b5563"/></marker>`;

/** 수평 치수선 (양끝 화살표 + 가운데 글자) */
const dimH = (x1, x2, y, label, arrowId) =>
  `<line class="fq-dim" x1="${x1}" y1="${y}" x2="${x2}" y2="${y}"
        marker-start="url(#${arrowId})" marker-end="url(#${arrowId})"/>` +
  `<line class="fq-ext" x1="${x1}" y1="${y - 6}" x2="${x1}" y2="${y + 6}"/>` +
  `<line class="fq-ext" x1="${x2}" y1="${y - 6}" x2="${x2}" y2="${y + 6}"/>` +
  `<text class="fq-t sm" x="${(x1 + x2) / 2}" y="${y - 5}" text-anchor="middle">${esc(label)}</text>`;

/** 수직 치수선 */
const dimV = (y1, y2, x, label, arrowId) =>
  `<line class="fq-dim" x1="${x}" y1="${y1}" x2="${x}" y2="${y2}"
        marker-start="url(#${arrowId})" marker-end="url(#${arrowId})"/>` +
  `<text class="fq-t sm" x="${x - 4}" y="${(y1 + y2) / 2}" text-anchor="middle"
        transform="rotate(-90 ${x - 4} ${(y1 + y2) / 2})">${esc(label)}</text>`;

// ─────────────────────────────────────────────────────────────
// 3D 조립도 — 아이소메트릭 개념도
//
// WebGL·Three.js·회전·줌·드래그·조명 없음. SVG 다각형만으로 그린다.
// 투영식 (등각):  px = (x − y)·cos30 ,  py = (x + y)·sin30 − z
//   · x = 멍에 길이방향(= 동바리 간격 X 방향)
//   · y = 장선 길이방향(= 멍에 간격 방향)
//   · z = 높이. **z 만 비축척(화면 px)** 이며 단면 조립도와 같은 규약이다.
// 눈에 보이는 면은 윗면(+z) · 오른쪽면(+x) · 왼쪽면(+y) 세 개뿐이므로
// 부재는 "뒤 → 앞" 순서로만 그리면 가림 관계가 저절로 맞는다.
// ─────────────────────────────────────────────────────────────

const ISO_KX = 0.866; // cos 30°
const ISO_KY = 0.5; // sin 30°

/** 부재 식별 — 흑백 인쇄에서도 구분되도록 단면도와 같은 해칭 규약을 쓴다 */
const ISO_FILL = {
  slab: { top: 'url(#fq-3d-conc)', right: 'url(#fq-3d-conc)', left: 'url(#fq-3d-conc)' },
  plywood: { top: '#f0f2f5', right: '#dde1e6', left: '#e8ebef' },
  joist: { top: '#ffffff', right: 'url(#fq-3d-joist)', left: 'url(#fq-3d-joist)' },
  bearer: { top: '#ffffff', right: 'url(#fq-3d-bearer)', left: 'url(#fq-3d-bearer)' },
  post: { top: '#ffffff', right: '#eceff2', left: '#f7f8fa' },
  plate: { top: '#ffffff', right: '#e4e7eb', left: '#f2f4f6' },
};

const pts = (list) => list.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(' ');

/**
 * 직육면체 하나 — 보이는 3면만 그린다.
 * @param {(x:number,y:number,z:number)=>number[]} P 투영함수
 * @param {Object} box {x,y,dx,dy}[mm] {z,dz}[px]
 * @param {Object} fill {top,right,left}
 * @param {string} attr 첫 면에 붙일 추가 속성 (식별용 data-*)
 */
function isoBox(P, { x, y, dx, dy, z, dz }, fill, attr = '') {
  const top = [P(x, y, z + dz), P(x + dx, y, z + dz), P(x + dx, y + dy, z + dz), P(x, y + dy, z + dz)];
  const right = [P(x + dx, y, z + dz), P(x + dx, y + dy, z + dz), P(x + dx, y + dy, z), P(x + dx, y, z)];
  const left = [P(x, y + dy, z + dz), P(x + dx, y + dy, z + dz), P(x + dx, y + dy, z), P(x, y + dy, z)];
  return (
    `<polygon ${attr} class="fq-thin" points="${pts(left)}" fill="${fill.left}"/>` +
    `<polygon class="fq-thin" points="${pts(right)}" fill="${fill.right}"/>` +
    `<polygon class="fq-thin" points="${pts(top)}" fill="${fill.top}"/>`
  );
}

/**
 * 3D 조립도. 단면 조립도·평면 배치도와 **같은 모델(buildAssemblyModel)** 을 읽으므로
 * 입력이 바뀌면 세 도면이 함께 갱신된다. 이 함수도 아무것도 계산하지 않는다.
 */
export function renderAssembly3D(input, result) {
  const m = buildAssemblyModel(input, result);

  const W = 560;
  const H = 462;
  const BOX_X = 44; // 도면영역 좌측 (= 왼쪽 모서리 x)
  const BOX_W = 276; // 투영 후 가로폭
  const LBX = 382; // 오른쪽 부재명 열

  const sup = isNum(m.supportSpacingX_mm) ? m.supportSpacingX_mm : 900;
  const bear = isNum(m.bearerSpacing_mm) ? m.bearerSpacing_mm : 600;
  const joistSpacing = isNum(m.joistSpacing_mm) ? m.joistSpacing_mm : 300;

  const LX = sup * 2; // 동바리 2경간
  const LY = bear * 2; // 멍에 2경간
  // 투영 후 마름모의 가로:세로 비는 항상 cos30:sin30 이므로 가로폭만 맞추면
  // 간격 입력이 어떻게 바뀌어도 도면 외곽 크기가 변하지 않는다 (레이아웃 안정)
  const s = BOX_W / ((LX + LY) * ISO_KX);

  // 높이방향은 개념 배치(비축척) — 단면 조립도와 같은 규약
  const zPostTop = 150;
  const hBearer = 17;
  const hJoist = 17;
  const hPly = 8;
  const hSlab = 27;
  const zBearer = zPostTop;
  const zJoist = zBearer + hBearer;
  const zPly = zJoist + hJoist;
  const zSlab = zPly + hPly;
  const zTop = zSlab + hSlab;

  const OX = BOX_X + LY * ISO_KX * s;
  const OY = 40 + zTop;
  const P = (x, y, z) => [OX + (x - y) * ISO_KX * s, OY + (x + y) * ISO_KY * s - z];

  /** 화면 q px 에 해당하는 실치수 (치수선 인출용) */
  const off = (q) => q / s;

  const parts = [];

  // ── 바닥 ──
  const gpad = off(12);
  parts.push(
    `<polygon class="fq-thin" data-iso="ground" points="${pts([
      P(-gpad, -gpad, 0),
      P(LX + gpad, -gpad, 0),
      P(LX + gpad, LY + gpad, 0),
      P(-gpad, LY + gpad, 0),
    ])}" fill="#f1f2f4"/>`,
  );

  // ── 파이프서포트 : 뒤(x+y 작은 쪽) → 앞 순서로 ──
  const postGrid = [];
  for (let i = 0; i < 3; i += 1) {
    for (let j = 0; j < 3; j += 1) postGrid.push([i * sup, j * bear]);
  }
  postGrid.sort((a, b) => a[0] + a[1] - (b[0] + b[1]));
  const pw = Math.max(60, off(9)); // 강관 굵기 (화면에서 9px 이상 보이게)
  const plate = pw * 1.9;
  for (const [px, py] of postGrid) {
    const cx = Math.min(LX - pw / 2, Math.max(pw / 2, px));
    const cy = Math.min(LY - pw / 2, Math.max(pw / 2, py));
    parts.push(
      isoBox(P, { x: cx - plate / 2, y: cy - plate / 2, dx: plate, dy: plate, z: 0, dz: 4 }, ISO_FILL.plate),
      isoBox(P, { x: cx - pw / 2, y: cy - pw / 2, dx: pw, dy: pw, z: 4, dz: zPostTop - 8 }, ISO_FILL.post, 'data-iso="post"'),
      isoBox(P, { x: cx - plate / 2, y: cy - plate / 2, dx: plate, dy: plate, z: zPostTop - 4, dz: 4 }, ISO_FILL.plate),
    );
  }

  // ── 멍에 : x 방향으로 길다. 뒤(y 작은 쪽) → 앞 ──
  const bd = Math.max(isNum(m.bearerDepth_mm) ? m.bearerDepth_mm : 84, off(7));
  for (let j = 0; j < 3; j += 1) {
    const cy = Math.min(LY - bd / 2, Math.max(bd / 2, j * bear));
    parts.push(
      isoBox(P, { x: 0, y: cy - bd / 2, dx: LX, dy: bd, z: zBearer, dz: hBearer }, ISO_FILL.bearer, 'data-iso="bearer"'),
    );
  }

  // ── 장선 : y 방향으로 길다. 뒤(x 작은 쪽) → 앞 ──
  const jw = Math.max(isNum(m.joistWidth_mm) ? m.joistWidth_mm : 84, off(6));
  const joistCount = Math.min(MAX_JOIST_LINES, Math.floor(LX / joistSpacing) + 1);
  for (let i = 0; i < joistCount; i += 1) {
    const cx = Math.min(LX - jw / 2, Math.max(jw / 2, i * joistSpacing));
    parts.push(
      isoBox(P, { x: cx - jw / 2, y: 0, dx: jw, dy: LY, z: zJoist, dz: hJoist }, ISO_FILL.joist, 'data-iso="joist"'),
    );
  }

  // ── 합판 → 콘크리트 슬래브 (맨 위이자 가장 앞) ──
  parts.push(
    isoBox(P, { x: 0, y: 0, dx: LX, dy: LY, z: zPly, dz: hPly }, ISO_FILL.plywood, 'data-iso="plywood"'),
    isoBox(P, { x: 0, y: 0, dx: LX, dy: LY, z: zSlab, dz: hSlab }, ISO_FILL.slab, 'data-iso="slab"'),
  );

  // ── 치수 ──
  const dims = [];
  const AR = 'fq-3d-ar';
  // 치수문자는 치수선 위에 겹치지 않도록 도면 바깥쪽으로 한 번 더 밀어 놓는다
  const dimLine = (p1, p2, label, tx = 0, ty = 0) =>
    `<line class="fq-dim" x1="${p1[0].toFixed(1)}" y1="${p1[1].toFixed(1)}" x2="${p2[0].toFixed(1)}" y2="${p2[1].toFixed(1)}"` +
    ` marker-start="url(#${AR})" marker-end="url(#${AR})"/>` +
    (label
      ? `<text class="fq-t sm" x="${((p1[0] + p2[0]) / 2 + tx).toFixed(1)}" y="${((p1[1] + p2[1]) / 2 + ty).toFixed(1)}" text-anchor="middle">${esc(label)}</text>`
      : '');
  const ext = (p1, p2) =>
    `<line class="fq-ext" x1="${p1[0].toFixed(1)}" y1="${p1[1].toFixed(1)}" x2="${p2[0].toFixed(1)}" y2="${p2[1].toFixed(1)}"/>`;

  // 동바리 간격 X — 앞쪽(y = LY) 모서리 바깥
  const qx = off(26);
  for (let i = 0; i < 3; i += 1) dims.push(ext(P(i * sup, LY, 0), P(i * sup, LY + qx, 0)));
  const xMid = P(sup, LY + qx, 0);
  dims.push(
    dimLine(P(0, LY + qx, 0), P(sup, LY + qx, 0), ''),
    dimLine(P(sup, LY + qx, 0), P(2 * sup, LY + qx, 0), ''),
    `<text class="fq-t sm" x="${Math.max(64, xMid[0]).toFixed(1)}" y="${(xMid[1] + 26).toFixed(1)}" text-anchor="middle">동바리 @${esc(fmt(m.supportSpacingX_mm))} (X)</text>`,
  );

  // 동바리 간격 Y (= 멍에 간격) — 오른쪽(x = LX) 모서리 바깥
  for (let j = 0; j < 3; j += 1) dims.push(ext(P(LX, j * bear, 0), P(LX + qx, j * bear, 0)));
  dims.push(
    dimLine(P(LX + qx, 0, 0), P(LX + qx, bear, 0), ''),
    dimLine(P(LX + qx, bear, 0), P(LX + qx, 2 * bear, 0), ''),
  );
  const yMid = P(LX + qx, bear, 0);
  dims.push(
    `<text class="fq-t sm" x="${(yMid[0] + 14).toFixed(1)}" y="${(yMid[1] + 22).toFixed(1)}">동바리 @${esc(fmt(m.supportSpacingY_mm))} (Y)</text>`,
  );

  // 설치높이 H — 왼쪽 끝 (수직 치수선)
  const leftCorner = P(0, LY, 0);
  const xH = Math.max(14, OX - LY * ISO_KX * s - 18);
  dims.push(
    ext(leftCorner, [xH - 4, leftCorner[1]]),
    ext(P(0, LY, zPostTop), [xH - 4, leftCorner[1] - zPostTop]),
    dimV(leftCorner[1] - zPostTop, leftCorner[1], xH, `H=${fmt(m.supportHeight_mm)}`, AR),
  );

  // ── 부재명 (오른쪽) — 지시선은 오른쪽 실루엣 모서리(x = LX, y = 0)에서 뽑는다 ──
  const anchorX = OX + LX * ISO_KX * s;
  const anchorY = (z) => OY + LX * ISO_KY * s - z;
  const rows = [
    [zSlab + hSlab / 2, `콘크리트 슬래브 t=${fmt(m.slabThickness_mm)}`, null],
    [zPly + hPly / 2, `합판 (거푸집 널) t=${fmt(m.plywoodThickness_mm)}`, null],
    [zJoist + hJoist / 2, `장선 ${m.joistName} @${fmt(m.joistSpacing_mm)}`, null],
    [zBearer + hBearer / 2, `멍에 ${m.bearerName} @${fmt(m.bearerSpacing_mm)}`, null],
    [zPostTop / 2, m.supportName, `@${fmt(m.supportSpacingX_mm)} × ${fmt(m.supportSpacingY_mm)} · H=${fmt(m.supportHeight_mm)}`],
  ];
  const labels = [];
  let prevY = 60;
  for (const [z, main, sub] of rows) {
    const ty = Math.max(prevY, anchorY(z));
    prevY = ty + (sub ? 32 : 26);
    labels.push(
      `<line class="fq-ext" x1="${anchorX.toFixed(1)}" y1="${anchorY(z).toFixed(1)}" x2="${LBX - 6}" y2="${(ty - 4).toFixed(1)}"/>`,
      `<text class="fq-t" x="${LBX}" y="${ty.toFixed(1)}">${esc(main)}</text>`,
    );
    if (sub) labels.push(`<text class="fq-t sm" x="${LBX}" y="${(ty + 15).toFixed(1)}">${esc(sub)}</text>`);
  }

  // ── 하중전달 순서 ──
  const flow =
    `<text class="fq-t sm" x="24" y="22">하중전달: 콘크리트 → 합판 → 장선 → 멍에 → 파이프서포트 → 바닥</text>` +
    `<text class="fq-t sm" x="${W - 24}" y="${H - 10}" text-anchor="end">동바리 2경간 × 멍에 2경간 범위만 표시 · 높이방향 비축척</text>`;

  return (
    `<svg class="assembly-svg assembly-3d" viewBox="0 0 ${W} ${H}" role="img" ` +
    `aria-label="3D 조립도: 콘크리트 슬래브·합판·장선·멍에·파이프서포트가 위에서 아래로 쌓인 아이소메트릭 개념도" ` +
    `xmlns="http://www.w3.org/2000/svg">` +
    `<defs>${arrowDefs(AR)}` +
    `<pattern id="fq-3d-conc" width="13" height="13" patternUnits="userSpaceOnUse">` +
    `<rect width="13" height="13" fill="#e7e9ed"/>` +
    `<path d="M0 13 L13 0" stroke="#9aa3af" stroke-width="0.7" fill="none"/>` +
    `<circle cx="3.5" cy="4" r="1.1" fill="#9aa3af"/></pattern>` +
    `<pattern id="fq-3d-joist" width="7" height="7" patternUnits="userSpaceOnUse">` +
    `<rect width="7" height="7" fill="#fff"/>` +
    `<path d="M0 7 L7 0" stroke="#6b7280" stroke-width="0.9" fill="none"/></pattern>` +
    `<pattern id="fq-3d-bearer" width="7" height="7" patternUnits="userSpaceOnUse">` +
    `<rect width="7" height="7" fill="#fff"/>` +
    `<path d="M0 0 L7 7" stroke="#6b7280" stroke-width="0.9" fill="none"/></pattern>` +
    `</defs>` +
    flow +
    parts.join('') +
    dims.join('') +
    labels.join('') +
    `</svg>`
  );
}

// ─────────────────────────────────────────────────────────────
// 단면 조립도 — 멍에 길이방향 절단면
// ─────────────────────────────────────────────────────────────

/**
 * @param {Object} input
 * @param {Object} result
 * @returns {string} SVG 마크업
 */
export function renderAssemblySection(input, result) {
  const m = buildAssemblyModel(input, result);

  const W = 560;
  const H = 566;
  const X0 = 48;
  const X1 = 300;
  const LX = 312; // 오른쪽 부재명 열 (한 줄 = 한 부재)

  // 수평만 실제 비율 반영 (동바리 2경간). 높이방향은 개념 배치 = 비축척.
  const sup = isNum(m.supportSpacingX_mm) ? m.supportSpacingX_mm : 900;
  const bays = 2;
  const spanX = sup * bays;
  const sx = (X1 - X0) / spanX;

  const ySlab = 52;
  const hSlab = 46;
  const yPly = ySlab + hSlab; // 98
  const hPly = 13;
  const yJoist = yPly + hPly; // 111
  const hJoist = 28;
  const yBearer = yJoist + hJoist; // 139
  const hBearer = 28;
  const yBearerBot = yBearer + hBearer; // 167 — 동바리 머리 = 멍에 밑면
  const yGround = 470;
  const supH = yGround - yBearerBot;
  const yDim = 508;

  const parts = [];

  // ── 콘크리트 슬래브 ──
  parts.push(
    `<rect x="${X0}" y="${ySlab}" width="${X1 - X0}" height="${hSlab}" fill="url(#fq-s-conc)" class="fq-ln"/>`,
  );

  // ── 합판 (거푸집 널) ──
  parts.push(
    `<rect x="${X0}" y="${yPly}" width="${X1 - X0}" height="${hPly}" fill="#e9ebef" class="fq-ln"/>`,
  );

  // ── 장선 : 절단면이므로 각재 단면이 @장선간격 으로 늘어선다 ──
  const joistSpacing = isNum(m.joistSpacing_mm) ? m.joistSpacing_mm : 300;
  const joistW = Math.max(5, (isNum(m.joistWidth_mm) ? m.joistWidth_mm : 84) * sx);
  const joistCount = Math.min(MAX_JOIST_LINES, Math.floor(spanX / joistSpacing) + 1);
  const joistX = [];
  for (let i = 0; i < joistCount; i += 1) {
    const cx = X0 + i * joistSpacing * sx;
    if (cx > X1 + 0.5) break;
    joistX.push(cx);
    // 절단면 창(X0~X1)을 벗어나는 부분은 잘라 그린다
    const a = Math.max(X0, cx - joistW / 2);
    const b = Math.min(X1, cx + joistW / 2);
    parts.push(
      `<rect data-joist-sec="1" x="${a.toFixed(1)}" y="${yJoist + 2}" width="${(b - a).toFixed(1)}" height="${hJoist - 4}" fill="url(#fq-s-joist)" class="fq-ln"/>`,
    );
  }

  // ── 멍에 : 절단면과 나란하므로 길이방향(옆모습)으로 보인다 ──
  parts.push(
    `<rect x="${X0}" y="${yBearer + 2}" width="${X1 - X0}" height="${hBearer - 4}" fill="url(#fq-s-bearer)" class="fq-ln"/>`,
  );

  // ── 파이프서포트 ──
  const postX = [X0, X0 + sup * sx, X0 + spanX * sx];
  const postW = Math.max(9, 60 * sx);
  for (const x of postX) {
    const cx = Math.min(X1 - postW / 2, Math.max(X0 + postW / 2, x));
    parts.push(
      // 머리판
      `<rect data-post="head" x="${(cx - postW * 0.9).toFixed(1)}" y="${yBearerBot}" width="${(postW * 1.8).toFixed(1)}" height="5" fill="#fff" class="fq-ln"/>`,
      // 강관 본체
      `<rect data-post="body" x="${(cx - postW / 2).toFixed(1)}" y="${yBearerBot + 5}" width="${postW.toFixed(1)}" height="${supH - 10}" fill="#fff" class="fq-ln"/>`,
      // 받침판
      `<rect data-post="base" x="${(cx - postW * 0.9).toFixed(1)}" y="${yGround - 5}" width="${(postW * 1.8).toFixed(1)}" height="5" fill="#fff" class="fq-ln"/>`,
    );
  }

  // ── 수평연결재 : 설치 대상으로 "판정된 경우에만" 그린다 ──
  const tieYs = [];
  if (m.tie.required && m.tie.tierCount > 0 && isNum(m.tie.actualTierSpacing_mm) && isNum(m.supportHeight_mm)) {
    for (let i = 1; i <= m.tie.tierCount; i += 1) {
      const fromFloor = (i * m.tie.actualTierSpacing_mm) / m.supportHeight_mm; // 0~1
      const y = yGround - Math.min(0.97, Math.max(0.03, fromFloor)) * supH;
      tieYs.push(y);
      parts.push(
        `<line class="fq-tie" data-tie="${i}" x1="${(postX[0] - 14).toFixed(1)}" y1="${y.toFixed(1)}" x2="${(postX[2] + 14).toFixed(1)}" y2="${y.toFixed(1)}"/>`,
      );
      // 전용철물(클램프) 결속점
      for (const x of postX) {
        parts.push(
          `<rect x="${(x - 4).toFixed(1)}" y="${(y - 4).toFixed(1)}" width="8" height="8" fill="#fff" class="fq-thin"/>`,
        );
      }
    }
  }

  // ── 바닥 ──
  parts.push(
    `<line class="fq-ln" x1="${X0 - 22}" y1="${yGround}" x2="${X1 + 14}" y2="${yGround}"/>`,
  );
  for (let x = X0 - 20; x < X1 + 14; x += 12) {
    parts.push(`<line class="fq-thin" x1="${x}" y1="${yGround}" x2="${x - 9}" y2="${yGround + 10}"/>`);
  }

  // ── 치수 ──
  const dims = [];
  // 장선 간격 — 장선에서 슬래브 위로 뽑아 올린 치수선
  if (joistX.length >= 2) {
    dims.push(
      `<line class="fq-ext" x1="${joistX[0].toFixed(1)}" y1="${yJoist}" x2="${joistX[0].toFixed(1)}" y2="30"/>`,
      `<line class="fq-ext" x1="${joistX[1].toFixed(1)}" y1="${yJoist}" x2="${joistX[1].toFixed(1)}" y2="30"/>`,
      dimH(joistX[0], joistX[1], 32, `장선 @${fmt(m.joistSpacing_mm)}`, 'fq-s-ar'),
    );
  }
  // 동바리 간격 (바닥 아래)
  for (const x of postX) {
    dims.push(`<line class="fq-ext" x1="${x.toFixed(1)}" y1="${yGround}" x2="${x.toFixed(1)}" y2="${yDim + 6}"/>`);
  }
  dims.push(
    dimH(postX[0], postX[1], yDim, `@${fmt(m.supportSpacingX_mm)}`, 'fq-s-ar'),
    dimH(postX[1], postX[2], yDim, `@${fmt(m.supportSpacingX_mm)}`, 'fq-s-ar'),
    `<text class="fq-t sm" x="${(X0 + X1) / 2}" y="${yDim + 24}" text-anchor="middle">동바리 간격 X (멍에 방향)</text>`,
  );
  // 설치높이 (왼쪽)
  dims.push(dimV(yBearerBot, yGround, 26, `H=${fmt(m.supportHeight_mm)}`, 'fq-s-ar'));

  // ── 부재명 (오른쪽) — 한 부재당 한 줄 + 지시선 ──
  const label = (bandY, bandH, textY, str) =>
    `<line class="fq-ext" x1="${X1}" y1="${bandY + bandH / 2}" x2="${LX - 5}" y2="${textY - 4}"/>` +
    `<text class="fq-t" x="${LX}" y="${textY}">${esc(str)}</text>`;

  const labels = [
    label(ySlab, hSlab, ySlab + 24, `콘크리트 슬래브 t=${fmt(m.slabThickness_mm)}`),
    label(yPly, hPly, yPly + 9, `합판 (거푸집 널) t=${fmt(m.plywoodThickness_mm)}`),
    label(yJoist, hJoist, yJoist + 16, `장선 ${m.joistName} @${fmt(m.joistSpacing_mm)}`),
    label(yBearer, hBearer, yBearer + 18, `멍에 ${m.bearerName} @${fmt(m.bearerSpacing_mm)} (직각방향)`),
    `<line class="fq-ext" x1="${postX[2].toFixed(1)}" y1="${yBearerBot + 62}" x2="${LX - 5}" y2="${yBearerBot + 62}"/>` +
      `<text class="fq-t" x="${LX}" y="${yBearerBot + 58}">${esc(m.supportName)}</text>` +
      `<text class="fq-t sm" x="${LX}" y="${yBearerBot + 73}">@${esc(fmt(m.supportSpacingX_mm))} × ${esc(fmt(m.supportSpacingY_mm))}</text>`,
  ];
  if (tieYs.length) {
    const ty = Math.min(...tieYs);
    labels.push(
      `<line class="fq-ext" x1="${(postX[2] + 14).toFixed(1)}" y1="${ty.toFixed(1)}" x2="${LX - 5}" y2="${(ty - 12).toFixed(1)}"/>`,
      `<text class="fq-t b" x="${LX}" y="${(ty - 8).toFixed(1)}">수평연결재 X·Y ${esc(String(m.tie.directions))}방향</text>`,
      `<text class="fq-t sm" x="${LX}" y="${(ty + 7).toFixed(1)}">높이방향 ≤ ${esc(mmText(m.tie.maxTierSpacing_mm))}</text>`,
      `<text class="fq-t sm" x="${LX}" y="${(ty + 21).toFixed(1)}">${esc(String(m.tie.tierCount))}단 (약 ${esc(mmText(m.tie.actualTierSpacing_mm))} 간격)</text>`,
    );
  }

  // ── 하중전달 순서 (부재 순서를 오해하지 않도록 §17) ──
  const flow =
    `<text class="fq-t sm" x="${X0 - 26}" y="${yDim + 46}">하중전달: 거푸집 널 → 장선 → 멍에 → 동바리</text>`;

  return (
    `<svg class="assembly-svg assembly-section" viewBox="0 0 ${W} ${H}" role="img" ` +
    `aria-label="단면 조립도: 콘크리트 슬래브, 합판, 장선, 멍에, 파이프서포트 순서의 단면 개념도" ` +
    `xmlns="http://www.w3.org/2000/svg">` +
    `<defs>${arrowDefs('fq-s-ar')}` +
    `<pattern id="fq-s-conc" width="13" height="13" patternUnits="userSpaceOnUse">` +
    `<path d="M0 13 L13 0" stroke="#9aa3af" stroke-width="0.7" fill="none"/>` +
    `<circle cx="3.5" cy="4" r="1.1" fill="#9aa3af"/></pattern>` +
    `<pattern id="fq-s-joist" width="7" height="7" patternUnits="userSpaceOnUse">` +
    `<rect width="7" height="7" fill="#fff"/>` +
    `<path d="M0 7 L7 0" stroke="#6b7280" stroke-width="0.9" fill="none"/></pattern>` +
    `<pattern id="fq-s-bearer" width="7" height="7" patternUnits="userSpaceOnUse">` +
    `<rect width="7" height="7" fill="#fff"/>` +
    `<path d="M0 0 L7 7" stroke="#6b7280" stroke-width="0.9" fill="none"/></pattern>` +
    `</defs>` +
    flow +
    parts.join('') +
    dims.join('') +
    labels.join('') +
    `</svg>`
  );
}

// ─────────────────────────────────────────────────────────────
// 평면 배치도 — 위에서 본 장선·멍에·동바리
// ─────────────────────────────────────────────────────────────

export function renderAssemblyPlan(input, result) {
  const m = buildAssemblyModel(input, result);

  const W = 560;
  const H = 452;
  const PX0 = 62;
  const PY0 = 62;
  const availW = 320;
  const availH = 250;

  const sup = isNum(m.supportSpacingX_mm) ? m.supportSpacingX_mm : 900;
  const bear = isNum(m.bearerSpacing_mm) ? m.bearerSpacing_mm : 600;
  const joistSpacing = isNum(m.joistSpacing_mm) ? m.joistSpacing_mm : 300;

  const spanX = sup * 2; // 동바리 2경간 (가로 = 멍에 길이방향)
  const spanY = bear * 2; // 멍에 2경간 (세로 = 장선 길이방향)
  const s = Math.min(availW / spanX, availH / spanY); // X·Y 동일 축척 → 간격 대소가 눈에 보인다

  const PX1 = PX0 + spanX * s;
  const PY1 = PY0 + spanY * s;

  const parts = [];

  // ── 멍에 : 가로방향 띠 (동바리 사이를 지지) ──
  const bearerT = Math.max(6, (isNum(m.bearerDepth_mm) ? m.bearerDepth_mm : 84) * s);
  const bearerY = [PY0, PY0 + bear * s, PY1];
  for (const y of bearerY) {
    parts.push(
      `<rect class="fq-ln" data-bearer="1" x="${PX0.toFixed(1)}" y="${(y - bearerT / 2).toFixed(1)}" ` +
        `width="${(PX1 - PX0).toFixed(1)}" height="${bearerT.toFixed(1)}" fill="#c9d0d9"/>`,
    );
  }

  // ── 장선 : 세로방향 가는 선 (멍에 위에 얹힘) ──
  const joistCount = Math.min(MAX_JOIST_LINES, Math.floor(spanX / joistSpacing) + 1);
  const joistX = [];
  for (let i = 0; i < joistCount; i += 1) {
    const x = PX0 + i * joistSpacing * s;
    if (x > PX1 + 0.5) break;
    joistX.push(x);
    parts.push(
      `<line class="fq-ln fq-w2" data-joist="1" x1="${x.toFixed(1)}" y1="${(PY0 - 10).toFixed(1)}" ` +
        `x2="${x.toFixed(1)}" y2="${(PY1 + 10).toFixed(1)}"/>`,
    );
  }

  // ── 파이프서포트 : 멍에 아래 교점 ──
  const postX = [PX0, PX0 + sup * s, PX1];
  for (const x of postX) {
    for (const y of bearerY) {
      parts.push(
        `<circle class="fq-ln fq-w2" data-support="1" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="6.5" fill="#fff"/>` +
          `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.6" fill="#1f2430"/>`,
      );
    }
  }

  // ── 치수 ──
  const dims = [];
  if (joistX.length >= 2) {
    dims.push(dimH(joistX[0], joistX[1], PY0 - 22, `장선 @${fmt(m.joistSpacing_mm)}`, 'fq-p-ar'));
  }
  dims.push(
    dimH(postX[0], postX[1], PY1 + 34, `@${fmt(m.supportSpacingX_mm)}`, 'fq-p-ar'),
    dimH(postX[1], postX[2], PY1 + 34, `@${fmt(m.supportSpacingX_mm)}`, 'fq-p-ar'),
    `<text class="fq-t sm" x="${((PX0 + PX1) / 2).toFixed(1)}" y="${(PY1 + 54).toFixed(1)}" text-anchor="middle">동바리 간격 X</text>`,
    dimV(bearerY[0], bearerY[1], PX1 + 30, `멍에 @${fmt(m.bearerSpacing_mm)}`, 'fq-p-ar'),
    dimV(bearerY[1], bearerY[2], PX1 + 30, `@${fmt(m.supportSpacingY_mm)}`, 'fq-p-ar'),
  );

  // ── 방향 표시 (색이 아니라 화살표 + 선종류로 구분) ──
  const ax = 486;
  const ay = 96;
  const axis =
    `<line class="fq-dim" x1="${ax - 26}" y1="${ay}" x2="${ax + 8}" y2="${ay}" marker-end="url(#fq-p-ar)"/>` +
    `<text class="fq-t sm" x="${ax - 26}" y="${ay + 15}">멍에 방향</text>` +
    `<line class="fq-dim" x1="${ax - 26}" y1="${ay}" x2="${ax - 26}" y2="${ay - 34}" marker-end="url(#fq-p-ar)"/>` +
    `<text class="fq-t sm" x="${ax - 30}" y="${ay - 40}">장선 방향</text>`;

  // ── 범례 (흑백 인쇄에서도 구분되도록 선 모양으로 구분) ──
  const LY = PY1 + 74;
  const legend =
    `<rect class="fq-thin" x="24" y="${LY}" width="${W - 48}" height="76" fill="#fff" rx="6"/>` +
    `<line class="fq-ln fq-w2" x1="${PX0 - 4}" y1="${LY + 22}" x2="${PX0 + 32}" y2="${LY + 22}"/>` +
    `<text class="fq-t" x="${PX0 + 42}" y="${LY + 26}">장선 ${esc(m.joistName)} — 세로방향 ↕, 간격 @${esc(fmt(m.joistSpacing_mm))}</text>` +
    `<rect class="fq-ln" x="${PX0 - 4}" y="${LY + 40}" width="36" height="9" fill="#c9d0d9"/>` +
    `<text class="fq-t" x="${PX0 + 42}" y="${LY + 49}">멍에 ${esc(m.bearerName)} — 가로방향 ↔, 간격 @${esc(fmt(m.bearerSpacing_mm))}</text>` +
    `<circle class="fq-ln fq-w2" cx="${PX0 + 14}" cy="${LY + 64}" r="6.5" fill="#fff"/>` +
    `<circle cx="${PX0 + 14}" cy="${LY + 64}" r="2.6" fill="#1f2430"/>` +
    `<text class="fq-t" x="${PX0 + 42}" y="${LY + 68}">${esc(m.supportName)} — @${esc(fmt(m.supportSpacingX_mm))} × ${esc(fmt(m.supportSpacingY_mm))}</text>`;

  return (
    `<svg class="assembly-svg assembly-plan" viewBox="0 0 ${W} ${H}" role="img" ` +
    `aria-label="평면 배치도: 장선은 세로방향, 멍에는 가로방향, 교점에 파이프서포트가 놓인 배치 개념도" ` +
    `xmlns="http://www.w3.org/2000/svg">` +
    `<defs>${arrowDefs('fq-p-ar')}</defs>` +
    parts.join('') +
    dims.join('') +
    axis +
    legend +
    `</svg>`
  );
}

// ─────────────────────────────────────────────────────────────
// 조립도 설명표 · 안내문
// ─────────────────────────────────────────────────────────────

export const ASSEMBLY_DISCLAIMER =
  '본 조립도는 입력된 배치와 구조검토 결과를 시각화한 현장용 개념도이며, ' +
  '설계도서·시공상세도 또는 전문 구조도면을 대체하지 않습니다. 실제 시공 시 구조검토 결과 및 현장조건을 확인하십시오.';

/** §12 조립도 설명표 — 복잡한 계산값은 넣지 않는다 */
export function renderAssemblyTable(input, result) {
  const m = buildAssemblyModel(input, result);
  const tie = m.tie.required
    ? `설치 대상 (직교 ${m.tie.directions}방향, 높이 ${mmText(m.tie.maxTierSpacing_mm)} 이내 ${m.tie.tierCount}단)`
    : '설치 대상 아님';

  const rows = [
    ['슬래브', mmText(m.slabThickness_mm)],
    ['합판', mmText(m.plywoodThickness_mm)],
    ['장선', `${m.joistName} @${fmt(m.joistSpacing_mm)}`],
    ['멍에', `${m.bearerName} @${fmt(m.bearerSpacing_mm)}`],
    ['동바리', `${m.supportName} @${fmt(m.supportSpacingX_mm)} × ${fmt(m.supportSpacingY_mm)}`],
    ['설치높이', mmText(m.supportHeight_mm)],
    ['수평연결재', tie],
  ];

  return (
    `<div class="table-wrap"><table class="assembly-table"><tbody>` +
    rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('') +
    `</tbody></table></div>`
  );
}

/** §11 부적정 조건 안내 — 배치를 임의로 수정하지 않고 현재 입력 그대로 그린다 */
export function renderAssemblyNotice(input, result) {
  const m = buildAssemblyModel(input, result);
  if (!m.needsAdjustment) return '';

  const items = m.adjustments
    .map((a) =>
      a.solvable && Number.isFinite(a.recommended_mm)
        ? `<li>권장: ${esc(a.spacingLabel ?? '간격')} ${esc(fmt(a.recommended_mm))}mm 이하 <small>(현재 ${esc(mmText(a.current_mm))}, ${esc(a.label)})</small></li>`
        : `<li>${esc(a.label)} — 간격 조정만으로 해결되지 않습니다. 부재 규격 상향 또는 전문 구조검토가 필요합니다.</li>`,
    )
    .join('');

  return (
    `<div class="assembly-notice">` +
    `<p><strong>⚠ 부적정 입력조건의 배치 개념도</strong> — 현재 배치는 구조검토 결과 부적정하므로 조정이 필요합니다.</p>` +
    (items ? `<ul>${items}</ul>` : '') +
    `<p class="src">아래 조립도는 <strong>현재 입력한 배치</strong>를 그대로 그린 것입니다. (자동 수정하지 않음)</p>` +
    `</div>`
  );
}

/**
 * 조립도 전체 블록 (3D + 단면 + 평면 + 설명표 + 면책)
 *
 * 도면 순서는 "전체 → 부분": 3D 조립도로 부재 관계를 먼저 보이고,
 * 단면 조립도·평면 배치도에서 치수를 확인하게 한다.
 *
 * 인쇄 레이아웃: 제목(assembly-head) + 설명 + 첫 도면(3D 조립도)을
 * `.assembly-lead` 한 덩어리로 묶는다. 제목만 페이지 하단에 홀로 남고
 * 도면이 다음 장으로 넘어가는 것을 막기 위한 것이다 (styles.css @media print).
 * 부적정 안내(assembly-notice)는 길이가 가변적이므로 덩어리 밖에 둔다.
 */
export function renderAssembly(input, result) {
  return (
    renderAssemblyNotice(input, result) +
    `<div class="assembly-lead">` +
    `<p class="assembly-head"><strong>거푸집·동바리 조립도</strong>` +
    `<span class="assembly-scale">현재 검토 입력조건에 따른 현장 조립 개념도 · 비축척</span></p>` +
    `<figure class="assembly-fig">` +
    `<figcaption>3D 조립도 <small>아이소메트릭 — 부재 적층순서와 하중전달 경로</small></figcaption>` +
    renderAssembly3D(input, result) +
    `</figure>` +
    `</div>` +
    `<figure class="assembly-fig">` +
    `<figcaption>단면 조립도 <small>멍에 길이방향 절단 (장선을 가로질러 자른 면)</small></figcaption>` +
    renderAssemblySection(input, result) +
    `</figure>` +
    `<figure class="assembly-fig">` +
    `<figcaption>평면 배치도 <small>위에서 본 장선·멍에·동바리 배치</small></figcaption>` +
    renderAssemblyPlan(input, result) +
    `</figure>` +
    renderAssemblyTable(input, result) +
    `<p class="assembly-disclaimer">${esc(ASSEMBLY_DISCLAIMER)}</p>`
  );
}
