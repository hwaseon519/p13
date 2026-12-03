// contracts/openapi.yaml 에서 수작업으로 옮긴 타입. 서버와 어긋나면 이 파일만 고친다.
export type Role = 'user' | 'store_admin' | 'gov_admin' | 'admin';
export type ConsentType = 'location' | 'preference' | 'companion' | 'push';
export type GateCode = 'G0' | 'G1' | 'G2' | 'G3' | 'G4';
export type ReleaseActor = 'user' | 'store_admin' | 'admin';

export interface GateInfo {
  gate: GateCode;
  reason: string;
  releaseActor: ReleaseActor;
  nextActions: string[];
  contactPhone?: string | null;
}

export interface Me {
  id: number;
  email: string;
  nickname: string;
  role: Role;
  organizationId: number | null;
  permissions: string[];
  consents: ConsentType[];
  hasHistory?: boolean;
  organizationName?: string | null;
  managedPlaceIds?: number[];
}

export interface SignupRequest {
  email: string;
  password: string;
  nickname: string;
  consents: { type: ConsentType; agreed: boolean }[];
}

export interface Region {
  regionCode: string;
  name: string;
  parentCode?: string | null;
  /** 2차 R2-2 (FR-222) */
  activePlaceCount?: number;
  parentName?: string | null;
  shortName?: string;
  level?: 'province' | 'district';
}
export type RegionV2 = Region;
/** 2차 R2-2: 시·도와 공개된 시·군·구 수 */
export interface Province {
  regionCode: string;
  name: string;
  shortName: string;
  openDistrictCount: number;
}
export interface RegionAvailability {
  regionCode: string;
  activePlaceCount: number;
  passed: boolean;
  block?: GateInfo | null;
}

export type CompanionType = 'alone' | 'couple' | 'friends' | 'family' | 'kids';
export type Transport = 'walk' | 'car' | 'public_transit';
export interface Preference {
  category: 'food' | 'activity';
  code: string;
}
export interface CourseRequest {
  regionCode: string;
  includeNearby?: boolean;
  visitDate: string;
  timeFrom: string;
  timeTo: string;
  budgetType: 'total' | 'per_person';
  budgetAmount: number;
  companionType?: CompanionType;
  partySize: number;
  preferences?: Preference[];
  mood?: string;
  indoorOutdoorPref?: 'any' | 'indoor' | 'outdoor';
  transport: Transport;
  consented: boolean;
}

export type CourseStatus = 'generating' | 'active' | 'in_use' | 'completed' | 'archived' | 'failed' | 'proposed';
export interface CourseSummary {
  courseCode: string;
  versionNo: number;
  status: CourseStatus;
  visitDate?: string;
  regionName?: string;
  totalCost?: number;
  changeReason?: string | null;
  createdAt?: string;
  /** 2차 R2-7 (FR-273) 목록 항목 */
  saved?: boolean;
  savedAt?: string | null;
  placeCount?: number;
}
export interface PlaceSummary {
  placeId: number;
  name: string;
  category: string;
  indoorOutdoor: 'indoor' | 'outdoor' | 'both';
  address?: string;
  avgPrice?: number | null;
  avgRating?: number | null;
  reviewSummary?: string | null;
  parkingAvailable?: boolean | null;
  bookingAvailable?: boolean | null;
  distanceKm?: number | null;
  staleWarning?: boolean;
  categoryLabel?: string;
  reviewCount?: number;
  description?: string | null;
  phone?: string | null;
  openTime?: string | null;
  closeTime?: string | null;
  lat?: number;
  lng?: number;
  /** 2차 R2-6 (FR-261~263) */
  photo?: PlacePhotoInfo | null;
  breakStart?: string | null;
  breakEnd?: string | null;
  weeklyClosedDays?: number[];
  closedOnVisitDate?: boolean;
  active?: boolean;
}
export interface PlacePhotoInfo {
  url: string;
  source: string;
  license: string;
}
export interface CourseSpot {
  spotId: number;
  spotType: 'place' | 'free_time';
  visitOrder: number;
  stayMinutes: number;
  estimatedCost: number;
  reservationStatus: 'none' | 'reserved' | 'waiting';
  place?: PlaceSummary | null;
  weatherWarning?: boolean;
  closed?: boolean;
  /** 2차 R2-3·R2-5 (FR-231, FR-251): 방문 시각과 누적 비용 */
  arriveTime?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  waitMinutes?: number;
  cumulativeCost?: number;
  remainingBudget?: number;
  /** 2차 R2-4 (FR-244) */
  changeable?: boolean;
  changeBlockedReason?: string | null;
}
export interface CourseLeg {
  fromSpotId: number;
  toSpotId: number;
  transport: Transport;
  travelMinutes: number;
  distanceKm: number;
  isEstimated?: boolean;
}
export interface CourseBudget {
  total: number;
  spent: number;
  remaining: number;
  exceeded: boolean;
}
export interface CourseRequestView {
  regionCode: string;
  visitDate: string;
  timeFrom: string;
  timeTo: string;
  budgetType: 'total' | 'per_person';
  budgetAmount: number;
  partySize: number;
  companionType?: CompanionType | null;
  mood?: string | null;
  indoorOutdoorPref?: 'any' | 'indoor' | 'outdoor' | null;
  transport: Transport;
  includeNearby?: boolean;
}
export interface Course extends CourseSummary {
  request?: CourseRequestView;
  rationale?: string[];
  rainExpected?: boolean;
  engine?: 'rule' | 'claude';
  weatherApplied?: boolean;
  currentStep?: number;
  budget: CourseBudget;
  spots: CourseSpot[];
  legs: CourseLeg[];
  block?: GateInfo | null;
  pendingDisruptionCount?: number;
  /** 2차 R2-5 (FR-251, FR-253) */
  timesEstimated?: boolean;
  mapPoints?: MapPoint[];
  missingMapPoints?: number;
  /** 2차 R2-3 (FR-233) */
  perPersonCost?: number | null;
  perPersonRemaining?: number | null;
  /** 2차 R2-8 (FR-284) */
  weather?: WeatherSummaryInfo;
  /** 2차 R2-7 (FR-271~275) */
  saved?: boolean;
  savedAt?: string | null;
  deletable?: boolean;
  deleteBlockedReason?: string | null;
  deleteHowTo?: string | null;
}
export interface MapPoint {
  spotId: number;
  order: number;
  name: string;
  lat: number;
  lng: number;
}
export interface WeatherSummaryInfo {
  applied: boolean;
  precipType: 'none' | 'rain' | 'snow' | 'mixed' | null;
  precipFrom: string | null;
  precipPart: 'am' | 'pm' | 'allday' | null;
  message: string;
}

export interface AppNotification {
  notificationId: number;
  type: string;
  title: string;
  body?: string;
  courseCode?: string | null;
  disruptionId?: number | null;
  readAt?: string | null;
  createdAt: string;
}

// 아래 대시보드·관리자 응답은 openapi에 없다. 요청서의 설명을 가정으로 옮겼고 필드는 모두 선택으로 둔다.
export interface DashboardOverview {
  regionCount?: number;
  placeCount?: number;
  courseCount?: number;
  avgRating?: number | null;
  reviewCount?: number;
  regions?: { regionCode: string; name: string; activePlaceCount: number; passed: boolean }[];
}
export interface DashboardMe {
  role?: Role;
  [key: string]: unknown;
}

export interface AccountRow {
  memberId: number;
  email: string;
  nickname: string;
  role: Role;
  status: 'active' | 'disabled';
  organizationId?: number | null;
  organizationName?: string | null;
  placeIds?: number[];
  places?: { placeId: number; name: string }[];
  createdAt?: string;
}
export interface AccountCreate {
  email: string;
  nickname: string;
  role: 'store_admin' | 'gov_admin';
  password: string;
  placeIds?: number[];
  organizationId?: number;
}
export interface AccountPatch {
  role?: 'user' | 'store_admin' | 'gov_admin';
  status?: 'active' | 'disabled';
  placeIds?: number[];
  organizationId?: number | null;
}
export interface RbacRole {
  role: Role;
  label: string;
  description: string;
  permissions: { key: string; label: string }[];
}
export interface PlaceOption {
  placeId: number;
  name: string;
  regionName: string;
}
export interface OrganizationOption {
  organizationId: number;
  name: string;
  type: string;
}

// ---- S3 코스 수정 ----
export interface Alternative extends PlaceSummary {
  estimatedCost: number;
  costDiff: number;
  overBudget: boolean;
  /** 2차 R2-4 (FR-242) 앞뒤 이동시간 증감(분) */
  travelDiffMinutes?: number;
}
export interface AlternativesResult {
  items: Alternative[];
  suggestions: ('expand_region' | 'change_category')[];
}
/** 비교 후보의 구간. 새로 들어오는 구간은 spotId가 null이다. */
export type CompareSpot = Omit<CourseSpot, 'spotId'> & { spotId: number | null };
export interface CompareCourse extends Omit<Course, 'spots'> {
  spots: CompareSpot[];
}
export interface Comparison {
  before: Course;
  after: CompareCourse;
  costDiff: number;
  travelDiff: number;
  stayDiff: number;
  overBudgetBy: number;
  reservationConflict: boolean;
  reservationWarnings: string[];
  schedule: { before: { spotId: number; start: string; end: string }[]; after: { spotId: number | null; start: string; end: string }[] };
  feasible?: boolean;
  issues?: string[];
}
export interface ChangeBody {
  placeId: number;
  acceptOverBudget?: boolean;
  cancelReservation?: boolean;
  reason?: string;
}
export interface AffectedReservation {
  reservationId: number;
  placeId?: number;
  placeName: string;
  status: string;
  reservedTime?: string;
}

// ---- S4 예약 ----
export interface BookingSlot {
  time: string;
  available: boolean;
}
export interface BookingOptions {
  date: string;
  suggestedTime: string;
  available: boolean;
  slots: BookingSlot[];
  waitingTeams: number | null;
  estimatedWaitMinutes: number | null;
  isSimulated: boolean;
}
export interface Reservation {
  reservationId: number;
  status: 'pending' | 'waiting' | 'confirmed' | 'cancelled' | 'completed';
  reservedTime: string;
  partySize: number;
  externalBookingId: string | null;
  isSimulated: boolean;
}

// ---- S5 이용 중 ----
export type DisruptionType = 'weather' | 'closure' | 'traffic' | 'booking' | 'store_change' | 'user_report';
export type DisruptionDecision = 'pending' | 'approved' | 'rejected' | 'skipped' | 'freetime' | 'expired';
export interface Disruption {
  disruptionId: number;
  type: DisruptionType;
  reason: string;
  decision: DisruptionDecision;
  affectedSpotId: number | null;
  affectedPlaceName: string | null;
  comparison: Comparison | null;
  noAlternative: boolean;
  options: Exclude<DisruptionDecision, 'pending' | 'expired'>[];
  expiresAt?: string | null;
  detectedAt?: string | null;
  notifiedAt?: string | null;
  createdAt?: string;
}
export type ProblemType = 'closed' | 'unavailable' | 'other';

// ---- S6 평가 ----
export interface ReviewForm {
  spots: CourseSpot[];
  deadline: string;
  result: ReviewResult | null;
}
export interface ReviewResult {
  status: 'normal' | 'held' | 'rejected';
  block: GateInfo | null;
  /** 2차 R2-9 (FR-291, FR-292) */
  tasteChanges?: TasteChange[];
  learningConsent?: boolean;
}
export interface TasteChange {
  prefCategory: string;
  prefCode: string;
  label: string;
  direction: 'up' | 'down';
  message: string;
}
export interface ReviewSubmission {
  spotReviews: { placeId: number; rating: number; comment?: string }[];
  satisfaction: number;
  routeSatisfaction: number;
  budgetFit: number;
  revisitIntent: boolean;
}

// ---- S7 제휴 매장 / S8 지자체 ----
export interface PlaceView extends PlaceSummary {
  breakStart: string | null;
  breakEnd: string | null;
  weeklyClosures: number[];
  tempClosures: string[];
  pendingPrice: number | null;
  eventStart: string | null;
  eventEnd: string | null;
  isActive: boolean;
}
export interface PlaceUpdate {
  changeReason: string;
  openTime?: string;
  closeTime?: string;
  breakStart?: string | null;
  breakEnd?: string | null;
  weeklyClosures?: number[];
  tempClosures?: string[];
  avgPrice?: number;
}
export type PlaceUpdateResult = PlaceView & { review?: { pending: { fieldName: string; newValue: string | null; reviewStatus: string }[] } };
export type ChangeReviewStatus = 'applied' | 'pending' | 'approved' | 'rejected';
export interface ChangeLog {
  logId: number;
  placeName: string;
  fieldName: string;
  oldValue: string | null;
  newValue: string | null;
  changeReason: string;
  changedAt: string;
  reviewStatus: ChangeReviewStatus;
  reviewNote: string | null;
  /** 2차 R2-12 (FR-326) 운영자가 고친 항목 표시 */
  changedByRole?: string | null;
}
export interface GovPlaceInput {
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  category: string;
  indoorOutdoor: 'indoor' | 'outdoor' | 'both';
  description?: string;
  openTime?: string;
  closeTime?: string;
  eventStart?: string;
  eventEnd?: string;
  avgPrice?: number;
  phone?: string;
  regionCode?: string;
  duplicateResolution?: 'merge' | 'separate';
  mergeTargetPlaceId?: number;
}

// ---- 운영 검수 ----
export interface HeldReview {
  gateEventId: number;
  reason: string;
  reasons: string[];
  memberMasked: string;
  courseCode: string;
  ratings: { placeId: number; placeName: string; rating: number; comment: string | null }[];
  createdAt: string | null;
}
export interface PriceChange {
  logId: number;
  placeId: number;
  placeName: string;
  fieldName: string;
  oldValue: string | null;
  newValue: string | null;
  changeReason: string;
  changedAt: string | null;
  reviewStatus: string;
  reviewNote: string | null;
}
export type ModerationDecision = 'approve' | 'reject';

// ---- 내 계정 ----
export interface TasteAnswer {
  category: 'food' | 'activity';
  code: string;
}

// ---------- 2차 관리자 (R2-11~13) ----------
export interface AdminPlaceInput {
  name: string;
  category: string;
  regionCode: string;
  address: string;
  lat: number;
  lng: number;
  avgPrice?: number | null;
  openTime?: string | null;
  closeTime?: string | null;
  breakStart?: string | null;
  breakEnd?: string | null;
  avgStayMinutes?: number | null;
  indoorOutdoor: 'indoor' | 'outdoor' | 'both';
  parkingAvailable?: boolean | null;
  bookingAvailable?: boolean | null;
  phone?: string | null;
  description?: string | null;
  moodTags?: string | null;
  photoUrl?: string | null;
  photoSource?: string | null;
  photoLicense?: string | null;
  mergeInto?: number | null;
  forceSeparate?: boolean;
}
export interface AdminPlace extends PlaceView {
  regionCode: string;
  regionName: string;
  sourceType: string;
  organizationName: string | null;
  avgStayMinutes: number | null;
  moodTags: string | null;
  photoUrl: string | null;
  photoSource: string | null;
  photoLicense: string | null;
  updatedAt: string | null;
  active: boolean;
  notifiedCourses?: number;
  changedFields?: string[];
}
export interface AdminPlacePage {
  items: AdminPlace[];
  total: number;
  page: number;
  pageSize: number;
}
export interface ImportRow {
  line: number;
  name: string;
  status: 'valid' | 'warning' | 'error';
  messages: string[];
  duplicateOf: number | null;
}
export interface ImportJob {
  jobId: number;
  status: 'previewed' | 'committed' | 'expired';
  totalRows: number;
  validRows: number;
  errorRows: number;
  warningRows: number;
  successRows: number | null;
  failedRows: number | null;
  rows: ImportRow[];
}
export interface AdminRegion {
  regionCode: string;
  name: string;
  shortName: string;
  level: 'province' | 'district';
  parentCode: string | null;
  isOpen: boolean;
  centerLat: number | null;
  centerLng: number | null;
  activePlaceCount: number;
  categoryCounts: Record<string, number>;
  threshold: number;
  meetsThreshold: boolean | null;
  adjacentCodes: string[];
}
export interface AdminDashboard {
  period: { from: string; to: string };
  empty: boolean;
  cards: {
    totalMembers: number;
    membersByRole: Record<string, number>;
    newMembers: number;
    courseCount: number;
    avgSatisfaction: number | null;
    avgRouteSatisfaction: number | null;
  };
  dailyCourses: { date: string; count: number }[];
  regionCourses: { regionCode: string; name: string; count: number }[];
  topPlaces: { placeId: number; name: string; regionName: string; category: string; includedCount: number; avgRating: number | null }[];
}
