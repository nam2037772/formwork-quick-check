/**
 * 벽체 유로폼 거푸집 — 기준 데이터베이스
 *
 * 출처 우선순위
 *   1) 기술자료집/거푸집동바리_기준DB/거푸집동바리_구조계산_절차서.md (계산방법 사양)
 *   2) docs/wall-euroform-domain-analysis.md · docs/wall-euroform-workflow.md (본 모듈 설계)
 *
 * 슬래브용 `src/standards.js` 와 **물리적으로 분리**한다 (분석문서 §14.2).
 *   · 측압은 연직하중과 하중 개념·단위·분포가 다르다
 *   · 폼타이는 인장 + 안전율 2.0, 파이프서포트는 압축 + 안전율 3.0 — 혼용 불가
 *   · 제품 귀속값을 KDS 근거값과 같은 객체에 두면 검증태그 체계가 무너진다
 *
 * verification 태그 — **내부 출처관리 전용. 화면·보고서에 절대 노출하지 않는다.**
 * (사용자에게는 '기준 확인 필요' / '제품자료 확인 필요' 같은 평이한 한국어로 표시한다)
 *   verified  : KDS/KCS/법령 원문에서 직접 확인된 값
 *   derived   : 원문값·기하식에서 계산되는 파생값 (계산식을 함께 보존)
 *   candidate : 실무 관행이며 기준 원문에 명문 규정이 없는 값
 *   product   : 특정 제조사 제품 실측·시험값 (일반기준으로 승격 금지)
 *   pending   : 근거자료 미확보 — **값을 지어내지 않고 검토보류로 처리**
 *
 * ⚠ 샘플 계산서에서 확인된 다음 값들은 **의도적으로 채택하지 않았다** (분석문서 §9).
 *   · 합판 fb 240·260 kgf/cm², E 70,000·55,000 kgf/cm²  → 40~52% 위험측
 *   · 허용처짐 0.3cm 절대값 단독                        → 상대변형 무시, 위험측
 *   · 설계측압 = MAX(공식값, 정수압)                     → 현행 기준과 방향 반대
 *   · 폼타이 허용인장력 4,000 kg                         → 근거 없음
 */

import { circularTubeSection, CIRCULAR_TUBE_FORMULA } from './units.js';

/** @typedef {'verified'|'derived'|'candidate'|'product'|'pending'} WallVerification */

// ─────────────────────────────────────────────────────────────
// 1. 콘크리트 측압 — 계수와 공식  [KDS 21 50 00 1.6.3]
// ─────────────────────────────────────────────────────────────

/**
 * 표 1.6-1 단위중량 계수 Cw. 상수표가 아니라 **분기식**이므로 함수로 보존한다.
 * @param {number} unitWeight_kNm3 굳지 않은 콘크리트 단위중량 W
 */
export function unitWeightFactor(unitWeight_kNm3) {
  const W = unitWeight_kNm3;
  if (W <= 22.5) {
    return {
      value: Math.max(0.5 * (1 + W / 23), 0.8),
      rule: 'W ≤ 22.5 : Cw = 0.5 × [1 + (W/23)] , 단 0.8 이상',
      branch: 'light',
    };
  }
  if (W <= 24) {
    return { value: 1.0, rule: '22.5 < W ≤ 24 : Cw = 1.0', branch: 'normal' };
  }
  return { value: W / 23, rule: 'W > 24 : Cw = W / 23', branch: 'heavy' };
}

export const UNIT_WEIGHT_FACTOR_META = {
  source: 'KDS 21 50 00 표 1.6-1',
  verification: 'verified',
};

/** 표 1.6-2 첨가물 계수 Cc */
export const ADDITIVE_FACTORS = {
  none: { value: 1.0, label: '지연제 미사용 · KS L 5201 1·2·3종 시멘트' },
  retarder: { value: 1.2, label: '지연제 사용 · KS L 5201 1·2·3종 시멘트' },
  blended: { value: 1.2, label: '기타 시멘트 또는 플라이애시 40% 이하 / 슬래그 70% 이하 혼합 (지연제 미사용)' },
  retarderBlended: { value: 1.4, label: '위 혼합 + 지연제 사용' },
  highReplacement: { value: 1.4, label: '플라이애시 40% 초과 또는 슬래그 70% 초과 혼합' },
};
export const ADDITIVE_FACTOR_META = {
  source: 'KDS 21 50 00 표 1.6-2',
  verification: 'verified',
};

/**
 * 측압 산정 규칙.
 *
 * ⚠ 상·하한의 방향을 절대 뒤집지 않는다 (분석문서 §9-③).
 *   하한: P ≥ 30·Cw   (최솟값)
 *   상한: P ≤ W·H     (정수압 — 물리적으로 넘을 수 없음)
 *   → P = min( max(P_f, 30·Cw), W·H )
 * 샘플 B 의 `MAX(공식값, 정수압)` 은 방향이 반대이므로 채택하지 않는다.
 */
export const PRESSURE_RULES = {
  /** 벽체, R ≤ 2.1 m/h 이고 H < 4.2 m */
  formula163: {
    key: '1.6-3',
    text: 'P = Cw · Cc · [ 7.2 + 790·R / (T + 18) ]',
    base: 7.2,
    numerator: (R) => 790 * R,
    condition: '벽체 · R ≤ 2.1 m/h · H < 4.2 m',
  },
  /** 벽체, (R ≤ 2.1 이고 H ≥ 4.2) 또는 (2.1 < R ≤ 4.5) */
  formula164: {
    key: '1.6-4',
    text: 'P = Cw · Cc · [ 7.2 + (1160 + 240·R) / (T + 18) ]',
    base: 7.2,
    numerator: (R) => 1160 + 240 * R,
    condition: '벽체 · (R ≤ 2.1 m/h 이고 H ≥ 4.2 m) 또는 2.1 < R ≤ 4.5 m/h',
  },
  /** 상세식 적용조건을 벗어난 경우의 일반식 */
  formula161: {
    key: '1.6-1',
    text: 'P = W · H (정수압)',
    condition: '상세식 적용조건 밖 — 일반식',
  },

  /** 하한 계수 — P ≥ minimumFactor × Cw */
  minimumFactor: 30, // kN/m²

  /** 공식 분기·적용범위 경계 */
  rateBranch_mph: 2.1,
  heightBranch_m: 4.2,
  maxPourRate_mph: 4.5,
  maxSlump_mm: 175,
  maxCompactionDepth_m: 1.2,
  /** 벽체는 장변 2m 이상인 부재에만 상세식 적용 (2m 미만은 기둥) */
  minWallLongSide_m: 2.0,

  source: 'KDS 21 50 00 1.6.3, 식(1.6-1)·(1.6-3)·(1.6-4), 표 1.6-1, 표 1.6-2',
  verification: 'verified',
};

/**
 * 콘크리트 헤드 H₁ = P / W.
 * 부재검토에는 사용하지 않는 **참고값**이며 KDS 명문 규정이 없다 (샘플 A/A′ 유래).
 */
export const CONCRETE_HEAD_META = {
  formula: 'H₁ = P / W',
  purpose: '측압 분포 이해를 돕는 참고값 — 부재검토에는 사용하지 않는다',
  source: '샘플 계산서 A/A′ 유래 (KDS 명문 규정 없음)',
  verification: 'derived',
};

/**
 * 측압 분포 모델. 전 높이 단일 등분포(안전측)로 둔다.
 * 0 ~ H₁ 구간을 삼각형으로 감액하지 않는다.
 */
export const PRESSURE_DISTRIBUTION = {
  model: '전 높이 단일 등분포',
  note: '0 ~ 콘크리트 헤드 구간을 삼각형으로 감액하지 않는다 (안전측 단순화).',
  verification: 'candidate',
};

/**
 * 최소 수평하중 0.5 kN/m² 는 **전도 안정성 검토용**이며 측압에 가산하지 않는다.
 * 샘플 A/A′ 는 `P + 0.5` 로 측압에 직접 더했으나 KDS 1.6.5 의 취지와 다르다 (분석문서 §9-⑥).
 */
export const HORIZONTAL_LOAD_NOTE = {
  value: 0.5,
  unit: 'kN/m²',
  purpose: '벽체·기둥 거푸집의 전도 안정성 검토용 최소 수평하중',
  applied: false,
  reason: '측압 가산 규정이 아니므로 본 검토에서는 측압에 더하지 않는다. 전도 안정성은 본 MVP 범위 밖이다.',
  source: 'KDS 21 50 00 1.6.5',
  verification: 'verified',
};

// ─────────────────────────────────────────────────────────────
// 2. 거푸집 긴결재(폼타이)  [KDS 21 50 00 표 2.4-1, 표 1.8-3]
// ─────────────────────────────────────────────────────────────

/**
 * 표 2.4-1 인장하중. **허용인장하중은 상수로 두지 않는다** —
 * 인장하중과 안전율을 각각 보관하고 매 계산 시 나눈다
 * (슬래브 모듈 `allowableCompression_kN()` 과 동일 규약).
 */
export const FORM_TIES = [
  // ⚠ 2026-08 감사: 30.0 으로 두고 있었으나 표 2.4-1 원문은 29.4 kN (허용 14.7 kN)
  { key: 'flat', label: '평 타이', boltDiameter_mm: null, tensileLoad_kN: 29.4 },
  { key: 'embedded13', label: '매립형 타이 Φ13', boltDiameter_mm: 13.0, tensileLoad_kN: 36.0 },
  { key: 'separable16', label: '분리형 타이 Φ16', boltDiameter_mm: 16.0, tensileLoad_kN: 72.0 },
  { key: 'through13', label: '관통형 타이 Φ13', boltDiameter_mm: 13.0, tensileLoad_kN: 36.0 },
  { key: 'through16', label: '관통형 타이 Φ16', boltDiameter_mm: 16.0, tensileLoad_kN: 72.0 },
];

export const FORM_TIE_SOURCE = {
  source: 'KDS 21 50 00 표 2.4-1',
  verification: 'verified',
};

export const getFormTie = (key) => FORM_TIES.find((t) => t.key === key);

/** 거푸집 긴결재 안전율 */
export const FORM_TIE_SAFETY_FACTOR = {
  value: 2.0,
  source: 'KDS 21 50 00 표 1.8-3 (거푸집 긴결재)',
  verification: 'verified',
};

/** 허용인장하중 = 인장하중 ÷ 안전율 (derived — 매 계산 시 산출) */
export function allowableTieTension_kN(tensileLoad_kN, safetyFactor = FORM_TIE_SAFETY_FACTOR.value) {
  return tensileLoad_kN / safetyFactor;
}
export const ALLOWABLE_TIE_TENSION_META = {
  formula: '허용인장하중 = 인장하중 ÷ 안전율',
  source: 'KDS 21 50 00 표 2.4-1 + 표 1.8-3',
  verification: 'derived',
};

// ─────────────────────────────────────────────────────────────
// 3. 유로폼 패널  [KDS 21 50 00 2.2.4 강제 틀 합판 거푸집]
// ─────────────────────────────────────────────────────────────

/**
 * ⚠ 2026-08 감사로 이전 전제를 폐기했다.
 *
 * 종전 주석은 "유로폼은 KDS/KCS 에 제품 규정이 없다"고 적고 세로프레임과
 * 허용측압을 pending 으로 두었으나, **원문 대조 결과 사실이 아니다.**
 *
 *   KDS 21 50 00 **2.2.4 강제 틀 합판 거푸집** — 유로폼의 기준상 명칭
 *     (1) 면판 + 측면보강재 + 면판보강재의 강제 틀로 구성, **KS F 8006** 적합
 *     (2) 호칭·치수는 **표 2.2-3** (600×1,200 = 호칭 6,012 등재)
 *     (3) **최대 허용하중 40.0 kN/m²**, 면판 성능은 **표 2.2-2**,
 *         측면·면판보강재 단면성능은 **표 2.2-4**
 *     (4) 한국산업표준 외 제품은 공인시험기관 확인값 적용
 *
 * 따라서 세로프레임 성능과 허용측압은 기준값을 기본값으로 쓰고,
 * 기준에 **없는** 값(리브 간격)만 사용자 입력으로 남긴다.
 */
export const EUROFORM_PANELS = [
  { key: 'generic-600x1200', label: '유로폼 600×1200', width_mm: 600, height_mm: 1200, designation: '6,012' },
  { key: 'generic-450x1200', label: '유로폼 450×1200', width_mm: 450, height_mm: 1200, designation: '4,512' },
  { key: 'generic-300x1200', label: '유로폼 300×1200', width_mm: 300, height_mm: 1200, designation: '3,012' },
  { key: 'generic-600x1500', label: '유로폼 600×1500', width_mm: 600, height_mm: 1500, designation: '6,015' },
].map((p) => ({
  ...p,
  size_source: 'KDS 21 50 00 표 2.2-3 (강제 틀 합판 거푸집의 호칭 및 치수)',
  size_verification: 'verified',
  faceMaterial: '거푸집용 합판',
  faceThickness_mm: 12,
  faceThickness_source: 'KDS 21 50 00 표 2.2-1 등재 두께 (KS F 3110)',
  faceThickness_verification: 'verified',
  /**
   * 리브(면판보강재) 간격 — **기준에 규정이 없다.**
   * 표 2.2-3 은 호칭·치수만 정하고 리브 배치를 정하지 않으며, KS F 8006 원문은
   * 유료 규격이라 공개 대조가 불가능하다. 290mm 는 샘플 계산서의 제품값이므로
   * **가정값**으로 표시하고 화면에서 사용자가 직접 고치게 둔다.
   */
  ribSpacing_mm: 290,
  ribSpacing_source: '기준에 규정 없음 — 샘플 계산서 제품값(가정). 실제 제품 실측값으로 교체 필요',
  ribSpacing_verification: 'candidate',
}));

export const getEuroformPanel = (key) => EUROFORM_PANELS.find((p) => p.key === key);

/**
 * 강제 틀 합판 거푸집 최대 허용하중 [KDS 21 50 00 2.2.4(3)]
 * "적합한 거푸집 긴결재 및 지지대에 결합 또는 지지될 경우 40.0 kN/m²"
 */
export const PANEL_ALLOWABLE_PRESSURE = {
  value: 40.0,
  unit: 'kN/m²',
  source: 'KDS 21 50 00 2.2.4(3)',
  verification: 'verified',
  precondition:
    'KS F 8006 에 적합한 강제 틀 합판 거푸집이 적합한 긴결재·지지대에 결합 또는 지지된 경우의 값입니다.',
  nonStandardNote:
    '한국산업표준 외 제품을 사용하는 경우에는 공인시험기관 성능시험으로 확인된 허용하중을 고급 설정에 입력하십시오 (KDS 21 50 00 2.2.4(4)).',
};

/**
 * 측면보강재(세로프레임) 성능 [KDS 21 50 00 표 2.2-4]
 *
 * 표 2.2-4 는 S(=Z) · I · fb 만 제공한다.
 *   → 단면적 A 와 허용전단응력 fs 가 **없으므로 전단은 검토하지 않는다.**
 *   → 값을 지어내지 않고 "미검토 항목"으로 보고서에 명시한다.
 */
export const PANEL_FRAME = {
  label: '측면보강재 (세로프레임)',
  steelGrade: 'SS410',
  dimension: '63.5×4 (F Profile)',
  Z: 3630, // mm³ (표에는 S 로 표기)
  I: 118500, // mm⁴
  fb: 271, // MPa
  A: null, // 표 2.2-4 미제공
  fs: null, // 표 2.2-4 미제공
  source: 'KDS 21 50 00 표 2.2-4 (강제 틀 합판 거푸집의 성능)',
  verification: 'verified',
  shearNote:
    '표 2.2-4 는 단면계수 S · 단면2차모멘트 I · 허용휨응력 fb 만 규정하고 단면적 A 와 허용전단응력을 규정하지 않으므로, 세로프레임 전단검토는 수행하지 않았습니다.',
  tributaryNote:
    '패널 폭 전체를 세로프레임 1본이 부담하는 것으로 보수적으로 가정했습니다 (인접 패널과의 분담을 고려하지 않음).',
};

/** 면판보강재(리브) 성능 [KDS 21 50 00 표 2.2-4] — 참고 표시용 */
export const PANEL_RIB = {
  label: '면판보강재 (리브)',
  steelGrade: 'SS315',
  dimension: 'L-50×30×3.2',
  Z: 3800,
  I: 63980,
  fb: 208,
  source: 'KDS 21 50 00 표 2.2-4',
  verification: 'verified',
};

/** 합판 면판 판정 근거는 슬래브 모듈의 `PLYWOOD`(KDS 21 50 00 표 2.2-2)를 그대로 재사용한다 */
export const PANEL_FACE_NOTE =
  '유로폼 면판(합판)은 KDS 21 50 00 2.2.4(3)에 따라 표 2.2-2 의 설계값(E=11,000 / fb=16.8 / fs=0.63 MPa)으로 검토합니다. ' +
  '샘플 계산서의 fb 240~260 kgf/cm², E 55,000~70,000 kgf/cm² 는 기준값보다 위험측이므로 채택하지 않았습니다.';

// ─────────────────────────────────────────────────────────────
// 4. 수평 띠장 — 강관 단관  [단면성능 derived / 허용응력 pending]
// ─────────────────────────────────────────────────────────────

/**
 * 현장 표준 조합인 강관 Φ48.6×2.4 2본을 기본 띠장으로 둔다.
 *
 * · 단면성능 A·Z·I : 공칭치수에서 **기하식으로 산출**한다 (상수 하드코딩 없음)
 * · 공칭치수       : KS D 3566 통용 규격
 * · 탄성계수 E     : **210,000 MPa** — KDS 14 30 05 표 3.3-6 "강과 주강의 탄성계수"
 *     ⚠ 2026-08 감사: 종전 205,000 MPa 는 같은 표의 **PS강선·PS강봉** 값으로,
 *       강재 값이 아니었다. 원문값으로 정정했다.
 * · 허용휨·전단응력: SGT275 기준 프리셋. 임의값이 아니라 기준식에서 나온다.
 *       fb = 0.66·Fy = 0.66×275 = 181.5 MPa  (KDS 14 30 10 식 4.5-14, 조밀 원형강관)
 *       fs = 0.40·Fy = 0.40×275 = 110.0 MPa  (KDS 14 30 10 식 4.5-18)
 *       Fy = 275 MPa (KS D 3566 SGT275 — 구 STK400, 기호가 항복강도 기준으로 개정)
 *     다만 **현장 강관의 실제 강종은 기준이 아니라 현장 사실**이므로,
 *     고급설정에서 사용자가 입력하면 그 값이 우선한다.
 */
const PIPE_48_6 = circularTubeSection(48.6, 2.4);

export const WALE_SECTIONS = [
  {
    key: 'pipe-48.6x2.4',
    label: '강관 Φ48.6×2.4',
    shape: 'circularTube',
    outerDiameter_mm: 48.6,
    thickness_mm: 2.4,
    A: PIPE_48_6.A,
    Z: PIPE_48_6.Z,
    I: PIPE_48_6.I,
    sectionFormula: CIRCULAR_TUBE_FORMULA,
    section_verification: 'derived',
    dimension_source: 'KS D 3566 공칭치수',
    dimension_verification: 'candidate',
    E: 210000,
    E_source: 'KDS 14 30 05 표 3.3-6 (강과 주강의 탄성계수)',
    E_verification: 'verified',
    /** 강종 프리셋 — SGT275 (Fy = 275 MPa) */
    steelGrade: 'SGT275',
    yieldStrength_MPa: 275,
    fb: 181.5, // 0.66 Fy
    fs: 110, // 0.40 Fy
    fb_source: 'KDS 14 30 10 식(4.5-14) fb = 0.66Fy · KS D 3566 SGT275 (Fy = 275 MPa)',
    fs_source: 'KDS 14 30 10 식(4.5-18) fs = 0.40Fy · KS D 3566 SGT275 (Fy = 275 MPa)',
    allowable_verification: 'preset',
    allowable_note:
      '허용응력은 SGT275(Fy = 275 MPa)를 가정하여 KDS 14 30 10 의 fb = 0.66Fy, fs = 0.40Fy 로 산정했습니다. ' +
      '현장 강관의 실제 강종이 다르면 고급설정에서 허용응력을 직접 입력하십시오.',
  },
];

export const getWaleSection = (key) => WALE_SECTIONS.find((s) => s.key === key);

/**
 * 다발(n본) 처리 규약.
 *
 * 샘플 B 는 `Z·I 를 n배` 로 처리했다. 본 모듈은 같은 결과를 주면서
 * **하중분담을 눈에 보이게** 하기 위해 "선하중을 n본이 균등 분담하고
 * 각 1본을 단독 단면으로 검토" 하는 형태로 구현한다.
 *   w_1본 = w_전체 / n  →  fb = (w/n)L²/8 / Z   (= M_전체 / (Z×n) 과 동일)
 * 두 표현은 수학적으로 같으나, 후자는 "2본이니 2배 강하다"로 뭉뚱그려 읽히기 쉽다.
 */
export const WALE_BUNDLE_RULE = {
  model: '선하중을 n본이 균등 분담 → 1본을 단독 단면으로 검토',
  equivalence: 'fb = (w/n)·L²/8 / Z = (w·L²/8) / (Z×n)  — 샘플 B 의 Z·I n배 처리와 동일 결과',
  assumption: '2본이 밀착 결속되어 하중을 균등 분담하며, 합성단면(Z·I 증대)으로는 보지 않는다.',
  source: '샘플 B 방식 (KDS 명문 규정 없음)',
  verification: 'candidate',
};

// ─────────────────────────────────────────────────────────────
// 5. 현장 기본값 (프리셋)
// ─────────────────────────────────────────────────────────────

export const WALL_DEFAULTS = {
  wallHeight_m: 3.0,
  wallThickness_mm: 300,
  wallLongSide_m: 5.0,
  pourRate_mph: 1.0,
  temperature_C: 20,
  concreteType: 'normal',
  additive: 'none',
  slump_mm: 150,
  panelKey: 'generic-600x1200',
  plywoodThickness_mm: 12,
  waleSpacing_mm: 600,
  tieSpacingH_mm: 600,
  waleKey: 'pipe-48.6x2.4',
  walePieces: 2,
  tieType: 'through16',
  grade: 'B',
};

/** 계절 프리셋 — 온도 입력을 돕는 보조값 */
export const TEMPERATURE_PRESETS = [
  { key: 'winter', label: '동절기', value: 15 },
  { key: 'mid', label: '춘추절기', value: 20 },
  { key: 'summer', label: '하절기', value: 25 },
];

// ─────────────────────────────────────────────────────────────
// 6. 설치조건 · 적용범위
// ─────────────────────────────────────────────────────────────

/** 구조강도 검토와 별개의 설치조건 (슬래브 모듈의 수평연결재 항목에 대응) */
export const WALL_INSTALLATION_NOTES = [
  {
    text: '본 검토는 일반적인 현장 자재 제원을 적용한 간편 구조체크입니다. 실제 제품 제원 및 현장조건에 따라 결과가 달라질 수 있습니다.',
    source: 'MVP 간편체크 프리셋 안내',
    verification: 'preset',
  },
  {
    text: '계산 전제인 타설속도 R 과 1회 타설높이 H 를 현장에서 반드시 준수하십시오. 초과 시 측압이 증가합니다.',
    source: 'KDS 21 50 00 1.6.3',
    verification: 'verified',
  },
  {
    text: '재진동, 거푸집 진동기 사용, 묽은 반죽, 응결지연 콘크리트를 사용하는 경우 측압이 증가하므로 별도 검토가 필요합니다.',
    source: 'KDS 21 50 00 1.6.3',
    verification: 'verified',
  },
  {
    text: '역타설(하향 타설)의 경우 식(1.6-1) 측압의 최소 25% 를 추가로 고려해야 합니다.',
    source: 'KDS 21 50 00 1.6.3',
    verification: 'verified',
  },
  {
    text: '벽체 거푸집의 전도 안정성(최소 수평하중 0.5 kN/m²)은 본 간편검토 범위 밖이며 별도 검토가 필요합니다.',
    source: 'KDS 21 50 00 1.6.5',
    verification: 'verified',
  },
  {
    text: '강재와 강재의 접속부 및 교차부는 볼트, 클램프 등의 전용철물로 정확하게 연결하십시오.',
    source: 'KCS 14 20 12 3.2.1(5)',
    verification: 'verified',
  },
];

/** 본 MVP 의 적용범위 한계 */
export const WALL_SCOPE_LIMITS = {
  supportedSystems: ['벽체 유로폼 거푸집 (합판 면판 + 수평 띠장 + 폼타이)'],
  loadPath: '콘크리트 측압 → 유로폼 패널 → 수평 띠장 → 폼타이',
  loadPathModel: '모델 β (현장 실태 — 수평 단관 띠장을 대고 폼타이로 조이는 구성)',
  loadPathSource: '분석문서 §10.4 / 절차서 §4.2 (널판 → 수직 띠장 → 수평 띠장 → 긴결재)',
  /** 검토하지 않는 항목 — 화면·보고서에 그대로 밝힌다 */
  excluded: [
    '벽체 전체 전도 안정성 (KDS 21 50 00 1.6.5)',
    '푸시풀 서포트 · 버팀대 검토',
    '시스템 폼 · 갱폼 · 알폼 등 특수 거푸집',
    '풍하중에 의한 전체 안정성 (하중조합 CASE 2·3)',
  ],
  combinationNote: '하중조합 CASE 1 (D + Lc + M), 허용응력 증가계수 1.00 만 적용합니다.',
};
