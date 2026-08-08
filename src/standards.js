/**
 * 거푸집·동바리 간편 구조검토 — 기준 데이터베이스
 *
 * 출처 우선순위
 *   1) 거푸집동바리_구조계산_절차서.md (계산방법 사양)
 *   2) 거푸집동바리_기준DB.txt / 기준DB2.md (기준 수치)
 *
 * 모든 수치는 여기서만 정의한다. 계산엔진·UI는 이 파일의 값을 참조만 하며
 * 파생값(예: 허용압축력)을 상수로 하드코딩하지 않는다.
 *
 * verification 태그
 *   verified  : KDS/KCS/법령 원문에서 직접 확인된 값
 *   derived   : 원문 값으로부터 계산되는 파생값 (계산식을 함께 보존)
 *   candidate : 실무 관행이며 기준 원문에 명문 규정이 없는 값
 */

/** @typedef {'verified'|'derived'|'candidate'} Verification */

// ─────────────────────────────────────────────────────────────
// 1. 연직하중  [KDS 21 50 00 1.6.2]
// ─────────────────────────────────────────────────────────────

/** 콘크리트 단위중량 (철근 포함, kN/m³) */
export const CONCRETE_TYPES = {
  normal: { label: '보통콘크리트', unitWeight: 24, source: 'KDS 21 50 00 1.6.2', verification: 'verified' },
  light1: { label: '제1종 경량콘크리트', unitWeight: 20, source: 'KDS 21 50 00 1.6.2', verification: 'verified' },
  light2: { label: '제2종 경량콘크리트', unitWeight: 17, source: 'KDS 21 50 00 1.6.2', verification: 'verified' },
};

/** 거푸집 자중 최소값 (kN/m²) */
export const FORMWORK_SELF_WEIGHT_MIN = {
  value: 0.4,
  source: 'KDS 21 50 00 1.6.2',
  verification: 'verified',
  note: '특수 거푸집은 실제 중량 적용',
};

/**
 * 작업하중 Lc (kN/m²) — 콘크리트 타설높이 H 기준 구간
 * 주의: 펌프카/충격 구분이 아니라 "타설높이" 구분이다 (기준DB2 §2)
 */
export const WORK_LOAD_STEPS = [
  { maxPourHeight_m: 0.5, value: 2.5, label: '타설높이 0.5m 미만' },
  { maxPourHeight_m: 1.0, value: 3.5, label: '타설높이 0.5m 이상 1.0m 미만' },
  { maxPourHeight_m: Infinity, value: 5.0, label: '타설높이 1.0m 이상' },
];
export const WORK_LOAD_SOURCE = { source: 'KDS 21 50 00 1.6.2', verification: 'verified' };

/** 연직하중(D+Lc) 최소값 (kN/m²) — 타설높이와 무관 */
export const VERTICAL_LOAD_MIN = {
  value: 5.0,
  source: 'KDS 21 50 00 1.6.2',
  verification: 'verified',
};

// ─────────────────────────────────────────────────────────────
// 2. 하중조합 / 허용응력 증가계수  [KDS 21 10 00 3.3.1]
// ─────────────────────────────────────────────────────────────

export const LOAD_COMBINATIONS = {
  case1: { label: 'D + Lc + M', factor: 1.0, source: 'KDS 21 10 00 3.3.1', verification: 'verified' },
  case2: { label: 'D + W', factor: 1.25, source: 'KDS 21 10 00 3.3.1', verification: 'verified' },
  case3: { label: 'D + Lc + M + S', factor: 1.5, source: 'KDS 21 10 00 3.3.1', verification: 'verified' },
};

/**
 * 본 MVP는 CASE 1(증가계수 1.00)만 적용한다.
 * CASE 2·3(풍하중·적설하중)은 현장 간편검토 범위를 벗어나므로 미구현이며,
 * 해당 조건이 예상되면 전문 구조검토가 필요하다.
 */
export const MVP_LOAD_COMBINATION = 'case1';

// ─────────────────────────────────────────────────────────────
// 3. 재료 — 합판  [KDS 21 50 00 표 2.2-1, 표 2.2-2]
// ─────────────────────────────────────────────────────────────

export const PLYWOOD = {
  thicknesses_mm: [12, 15, 18],
  E: 11000, // MPa
  fb: 16.8, // MPa 허용휨응력
  fs: 0.63, // MPa 허용전단응력
  shapeFactor_k: 1.5, // 사각형 단면
  source: 'KDS 21 50 00 표 2.2-2',
  verification: 'verified',
};

// ─────────────────────────────────────────────────────────────
// 4. 재료 — 미송 각재 (장선·멍에)  [KDS 21 50 00 표 2.3-1]
// ─────────────────────────────────────────────────────────────

/**
 * Z(=S): 단면계수 mm³, I: 단면2차모멘트 mm⁴
 * 소단면군(60×105 이하)은 fb=13 / fc0=14.3, 대단면군(45×90 이상)은 fb=10.6 / fc0=13.6
 */
const T = (b, h, Z, I, fb, fc0) => ({
  key: `${b}x${h}`,
  label: `미송 ${b}×${h}`,
  b, h,
  A: b * h,
  Z, I,
  E: 11000,
  fb,
  fs: 0.78,
  fc0,
  fc90: 4.0,
  shapeFactor_k: 1.5,
  source: 'KDS 21 50 00 표 2.3-1',
  verification: 'verified',
});

export const TIMBER_SECTIONS = [
  T(30, 50, 12.5e3, 31.25e4, 13, 14.3),
  T(40, 50, 16.7e3, 41.7e4, 13, 14.3),
  T(45, 45, 15.19e3, 34.17e4, 13, 14.3),
  T(45, 60, 27e3, 81e4, 13, 14.3),
  T(60, 105, 110.25e3, 578.81e4, 13, 14.3),
  T(45, 90, 60.75e3, 273.38e4, 10.6, 13.6),
  T(60, 90, 81e3, 364.5e4, 10.6, 13.6),
  T(84, 84, 98.8e3, 414.9e4, 10.6, 13.6),
  T(90, 90, 121.5e3, 546.75e4, 10.6, 13.6),
  T(105, 105, 192.94e3, 1012.92e4, 10.6, 13.6),
  T(75, 180, 405e3, 3645e4, 10.6, 13.6),
  T(90, 170, 433.5e3, 3684.8e4, 10.6, 13.6),
];

export const getTimberSection = (key) => TIMBER_SECTIONS.find((s) => s.key === key);

/**
 * 미송 84×84는 KS F 3020(침엽수 구조용재)에 수종·치수가 등재되어 있지 않으나
 * 실무 관행상 KDS 21 50 00 표 2.3-1의 물성을 차용하고 있음.
 * 실제 현장 자재가 이 성능을 만족하는지 검증이 필요하므로 candidate로 처리함.
 */
export const TIMBER_NOTE =
  'KDS 21 50 00 표 2.3-1 기준 설계값을 적용하였습니다. 단, 실제 사용 자재의 규격 및 품질은 현장에서 직접 확인하십시오.';

// ─────────────────────────────────────────────────────────────
// 5. 동바리  [KDS 21 50 00 표 2.6-1, 표 1.8-1]
// ─────────────────────────────────────────────────────────────

export const PIPE_SUPPORT = {
  label: '파이프서포트 (강관 단품동바리)',
  /** 압축성능(극한, 파괴하중). 허용압축력이 아님 */
  compressionCapacity_kN: 40,
  compressionCapacity_source: 'KDS 21 50 00 표 2.6-1 / 방호장치 안전인증 고시 별표16',
  compressionCapacity_verification: 'candidate',

  /** 단품 동바리 안전율 */
  safetyFactor: 3.0,
  safetyFactor_source: 'KDS 21 50 00 표 1.8-1 (단품 동바리)',
  safetyFactor_verification: 'verified',

  /** 최대사용길이 */
  maxUsableLength_mm: 6000,
  maxUsableLength_source: '방호장치 안전인증 고시 별표16 / KDS 21 50 00 표 2.6-1',
  maxUsableLength_verification: 'verified',

  outerDiameter_mm: 48.3,
};

/**
 * 허용압축력 = 압축성능 ÷ 안전율  (derived)
 * "13.33kN"을 상수로 두지 않고 매 계산 시 산출한다 (절차서 §5.3).
 */
export function allowableCompression_kN(
  capacity_kN = PIPE_SUPPORT.compressionCapacity_kN,
  safetyFactor = PIPE_SUPPORT.safetyFactor,
) {
  return capacity_kN / safetyFactor;
}
export const ALLOWABLE_COMPRESSION_META = {
  formula: '허용압축력 = 압축성능 ÷ 안전율',
  source: 'KDS 21 50 00 3.2.1(3), 표 1.8-1',
  verification: 'derived',
};

// ─────────────────────────────────────────────────────────────
// 6. 변형(처짐) 기준  [KDS 21 50 00 표 1.9-1]
// ─────────────────────────────────────────────────────────────

export const SURFACE_GRADES = {
  A: { label: 'A급 — 미관상 중요한 노출면', relative: 360, absolute_mm: 3 },
  B: { label: 'B급 — 마감이 있는 면', relative: 270, absolute_mm: 6 },
  C: { label: 'C급 — 미관상 중요하지 않은 면', relative: 180, absolute_mm: 13 },
};
export const DEFLECTION_SOURCE = { source: 'KDS 21 50 00 표 1.9-1', verification: 'verified' };

// ─────────────────────────────────────────────────────────────
// 7. 전단 형상계수 k  [KCS 14 20 12 1.6.3(10)]
// ─────────────────────────────────────────────────────────────

export const SHAPE_FACTORS = {
  rectangular: 1.5,
  circular: 4 / 3,
  squareTube: 1.0,
  circularTube: 2.0,
};
export const SHAPE_FACTOR_SOURCE = { source: 'KCS 14 20 12 1.6.3(10)', verification: 'verified' };

// ─────────────────────────────────────────────────────────────
// 7-2. 멍에 하중모델 — 장선 집중하중의 등분포 환산 한계
// ─────────────────────────────────────────────────────────────

/**
 * 절차서 §3.3은 "등간격 집중하중 3개 이상"일 때만 등분포 환산을 허용한다(candidate).
 * 현재 엔진은 전 구간에 등분포 모델을 적용하고 있으므로, 그 근사가 실제
 * 집중하중 계산보다 안전측인 구간을 명시해 둔다.
 *
 * 장선 반력 P = w × 장선간격 s (w = p × 멍에간격) 이므로
 * 지간 중앙에 장선 1개가 놓이는 최악 배치의 휨모멘트는 P·L/4 = w·s·L/4 이고,
 * 등분포 환산값 w·L²/8 과 비교하면
 *
 *     P·L/4 ≤ w·L²/8   ⟺   s ≤ L/2
 *
 * 즉 **장선간격이 멍에 지간의 1/2 이하일 때만** 등분포 환산이 안전측이다.
 * (장선격자가 동바리와 정렬된 배치 기준. 위상이 어긋나면 s ≤ L/2 에서도
 *  최대 약 12% 과소평가될 수 있다 — tests/bearer-load-model.test.js 참조)
 */
export const UDL_CONVERSION_RULE = {
  /** 등분포 환산이 집중하중 계산보다 안전측이 되는 장선간격/멍에지간 상한비 */
  maxSpacingToSpanRatio: 0.5,
  minPointLoadsForConversion: 3, // 절차서 §3.3 의 명문 조건
  source: '절차서 §3.3 (KDS/KCS 원문에 명문 규정 없음)',
  verification: 'candidate',
};

// ─────────────────────────────────────────────────────────────
// 8. 파이프서포트 설치기준 (구조강도와 별개의 검토항목)
// ─────────────────────────────────────────────────────────────

/**
 * 수평연결재 설치기준.
 *
 * 두 근거의 문언이 미세하게 다르다:
 *   · 산업안전보건기준에 관한 규칙 제332조의2 1호 다목 : "높이가 3.5미터를 **초과**하는 경우"
 *   · KCS 14 20 12 3.2.1(6)                          : "높이가 3.5 m **이상**인 경우"
 * 본 서비스는 현장 안전을 최우선으로 하여 안전측 기준인 KCS(이상, >=)를 프로그램 판정 정책으로 채택한다(thresholdComparison: 'gte').
 * 따라서 정확히 3,500mm 부터 수평연결재 설치 대상으로 판정한다.
 *
 * ⚠ 법령 원문 문언("초과")과 프로그램 판정정책("3,500mm 이상")은 서로 다른 층위이므로
 *    보고서에서 절대 섞어 쓰지 않는다. `policy`(판정기준)와 `sources`(근거 원문)를 분리해 표기한다.
 */
export const LATERAL_TIE_RULE = {
  thresholdHeight_mm: 3500,
  thresholdComparison: 'gte', // 3,500mm 이상 시 설치 대상 (안전측 기준인 KCS 적용)
  maxTierSpacing_mm: 2000, // 높이 2m 이내마다
  directions: 2, // 서로 직교하는 2개 방향
  sources: [
    '산업안전보건기준에 관한 규칙 제332조의2 제1호 다목 (3.5m 초과)',
    'KCS 14 20 12 3.2.1(6) (3.5m 이상)',
  ],
  /** 보고서 표기용 — 판정기준(프로그램 정책)과 근거 원문을 분리한다 */
  policy: {
    criterion: '설치높이 3,500mm 이상 → 수평연결재 설치 대상',
    note: '본 프로그램은 두 근거 중 안전측인 KCS 기준(3.5m 이상)을 판정정책으로 적용합니다.',
  },
  verification: 'verified',
  requirements: [
    '서로 직교하는 2개 방향으로 수평연결재를 설치할 것',
    '높이 2m 이내마다 설치할 것',
    '수평연결재의 변위가 일어나지 않도록 이음부를 견고하게 연결할 것',
    '접합부는 철선 임시고정이 아니라 전용 클램프 등 전용철물로 결속할 것',
  ],
  clampNote: {
    text: '강재와 강재의 접속부 및 교차부는 볼트, 클램프 등의 철물로 정확하게 연결한다.',
    source: 'KCS 14 20 12 3.2.1(5)',
    verification: 'verified',
  },
  /**
   * KDS 21 50 00 3.2.2(2)에는 "허용압축내력 산정 시 수평연결재로 좌굴길이를
   * 조정하지 않고 전체 동바리 길이를 좌굴길이로 산정한 경우 수평연결재를
   * 생략할 수 있다"는 조항이 있으나, 산업안전보건기준에 관한 규칙은 법령으로서
   * 강행규정이므로 본 서비스는 생략 가능 안내를 하지 않는다.
   */
  exemptionNote: {
    text: 'KDS 21 50 00 3.2.2(2)에 생략 가능 조항이 있으나, 산업안전보건기준에 관한 규칙(법령)상 설치 의무가 별도로 적용된다.',
    source: 'KDS 21 50 00 3.2.2(2)',
    verification: 'verified',
  },
};

/** 파이프서포트 이음 사용 제한 */
export const PIPE_SUPPORT_SPLICE_RULE = {
  maxPieces_LAW: 3, // 법령: 3개 이상 이어서 사용하지 않을 것
  boltCount: 4, // 이어서 사용 시 4개 이상의 볼트 또는 전용철물
  sources: ['산업안전보건기준에 관한 규칙 제332조의2 제1호 가목·나목'],
  verification: 'verified',
};

// ─────────────────────────────────────────────────────────────
// 9. 본 간편검토(MVP)의 적용범위 한계
// ─────────────────────────────────────────────────────────────

export const SCOPE_LIMITS = {
  /**
   * 강관동바리(파이프서포트) 적용한계. 둘 중 하나라도 초과하면 파이프서포트를
   * 사용할 수 없으므로, **계산엔진 단계에서 파이프서포트 검토 자체를 수행하지 않는다.**
   * (화면에서 숨기는 것이 아니라 결과를 만들지 않는다 — engine.js checkPipeSupportApplicability)
   *
   * KCS 14 20 12 3.2.1(8) 원문:
   *   "강관 동바리 설치높이가 4.0 m를 초과하거나 슬래브 두께가 1 m를 초과하는 경우에는
   *    하중을 안전하게 지지할 수 있는 구조의 시스템 동바리로 사용한다."
   *   → 비교연산자는 원문 그대로 "초과"(gt). 4,000mm·1,000mm 정확히 같은 값은 적용 가능.
   */
  /** 슬래브 두께 1m 초과 시 시스템동바리 의무 */
  systemSupportSlabThickness_mm: 1000,
  /** 강관동바리(파이프서포트) 설치높이 4.0m 초과 시 시스템동바리 의무 */
  systemSupportHeight_mm: 4000,
  systemSupport_source: 'KCS 14 20 12 3.2.1(8) (강관동바리 4.0m 초과 또는 슬래브 1m 초과 시 시스템동바리 사용)',
  systemSupport_verification: 'verified',
  /** 적용불가 시 제시할 유일한 조치 */
  systemSupportAction: '시스템동바리로 변경한 후 별도의 구조검토를 받으십시오.',

  /** 높이 5m 이상 동바리는 3차원 해석 필수 */
  threeDimensionalAnalysisHeight_mm: 5000,
  threeDimensionalAnalysis_source: 'KDS 21 50 00 1.10(1) / KCS 14 20 12 1.6.3(7)',
  threeDimensionalAnalysis_verification: 'verified',

  /** 파이프서포트 최대사용길이 초과 */
  maxSupportHeight_mm: PIPE_SUPPORT.maxUsableLength_mm,

  /** 슬래브 + 파이프서포트 동바리 외의 형식은 미지원 */
  supportedSystems: ['슬래브 거푸집 + 파이프서포트 동바리'],

  /**
   * 참고: 조립강주 동바리는 높이 4m 초과 시 4m 이내마다 수평연결재 2개 방향
   * (산업안전보건기준에 관한 규칙 제332조의2 제3호). 본 MVP 대상이 아니다.
   */
  steelColumnShoringNote:
    '조립강주 동바리(높이 4m 초과 시 4m 이내마다 수평연결재)는 본 간편검토 대상이 아닙니다.',
};
