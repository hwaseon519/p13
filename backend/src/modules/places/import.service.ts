/**
 * 2차 R2-12 (FR-328, FR-329): 장소 일괄 등록 (CSV 한 형식).
 * 업로드 → 메모리에서 파싱·행별 검증 → place_import_job에 미리보기 저장(원본 파일은 저장하지 않음)
 * → 작성자가 확정하면 오류 없는 행만 한 트랜잭션으로 등록한다.
 */
import { parse } from 'csv-parse/sync';
import { pool, exec, one, query } from '../../db/pool.js';
import { withTransaction } from '../../db/tx.js';
import { getNumberSetting } from '../../db/settings.js';
import { ConflictError, ForbiddenError, HttpError, NotFoundError } from '../../lib/errors.js';
import { haversineKm } from '../../lib/geo.js';
import type { AuthMember } from '../../middleware/auth.js';
import { findDuplicates, normalizeName } from './duplicate.js';
import { adminPlaceSchema, placeValueFields, type AdminPlaceInput } from './place-validate.js';
import { insertPlace } from './admin-place.service.js';

/** 양식 열: [입력 키, 화면 머리글, 예시]. 머리글은 한글·영문 키 모두 받는다. */
export const IMPORT_COLUMNS: [keyof AdminPlaceInput, string, string][] = [
  ['name', '장소명', '해운대 바다전망 카페'],
  ['category', '업종코드', 'cafe'],
  ['regionCode', '지역코드', 'busan-haeundae'],
  ['address', '주소', '부산광역시 해운대구 해운대해변로 1'],
  ['lat', '위도', '35.1587'],
  ['lng', '경도', '129.1604'],
  ['avgPrice', '평균가격', '8000'],
  ['openTime', '영업시작', '10:00'],
  ['closeTime', '영업종료', '22:00'],
  ['breakStart', '브레이크시작', ''],
  ['breakEnd', '브레이크종료', ''],
  ['avgStayMinutes', '체류분', '60'],
  ['indoorOutdoor', '실내외', 'indoor'],
  ['parkingAvailable', '주차', 'N'],
  ['bookingAvailable', '예약', 'N'],
  ['phone', '전화', '051-000-0000'],
  ['description', '설명', '바다가 보이는 조용한 카페'],
  ['moodTags', '분위기태그', 'quiet,sentimental'],
  ['photoUrl', '사진URL', ''],
  ['photoSource', '사진출처', ''],
  ['photoLicense', '사진이용유형', ''],
];
const NUM = new Set(['lat', 'lng', 'avgPrice', 'avgStayMinutes']);
const BOOL = new Set(['parkingAvailable', 'bookingAvailable']);
const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export function templateCsv(): string {
  return '﻿' + [IMPORT_COLUMNS.map((c) => c[1]).join(','), IMPORT_COLUMNS.map((c) => csvCell(c[2])).join(',')].join('\r\n') + '\r\n';
}

export interface ImportRow {
  line: number;
  name: string;
  status: 'valid' | 'warning' | 'error';
  messages: string[];
  duplicateOf: number | null;
  data?: Omit<AdminPlaceInput, 'mergeInto' | 'forceSeparate'>;
}

function toBool(v: string): boolean | null | 'bad' {
  const t = v.trim().toLowerCase();
  if (!t) return null;
  if (['y', 'yes', 'true', '1', '예', '가능', 'o'].includes(t)) return true;
  if (['n', 'no', 'false', '0', '아니오', '불가', 'x'].includes(t)) return false;
  return 'bad';
}

/** 한 행을 입력 형식으로 바꾸고 항목별 오류를 모은다 */
function normalizeRow(rec: Record<string, string>): { data: any; errors: string[] } {
  const data: any = {};
  const errors: string[] = [];
  for (const [key, label] of IMPORT_COLUMNS) {
    const raw = (rec[label] ?? rec[key] ?? '').trim();
    if (!raw) continue;
    if (NUM.has(key)) {
      const n = Number(raw.replace(/,/g, ''));
      if (!Number.isFinite(n)) errors.push(`${label}: 숫자가 아닙니다`);
      else data[key] = n;
    } else if (BOOL.has(key)) {
      const b = toBool(raw);
      if (b === 'bad') errors.push(`${label}: Y 또는 N으로 입력해 주세요`);
      else data[key] = b;
    } else data[key] = raw;
  }
  const parsed = adminPlaceSchema.safeParse(data);
  if (!parsed.success) {
    const labelOf = Object.fromEntries(IMPORT_COLUMNS.map(([k, l]) => [k, l]));
    for (const i of parsed.error.issues) {
      const k = String(i.path[0] ?? '');
      const msg = i.code === 'invalid_type' && i.received === 'undefined' ? '필수 항목입니다' : i.message;
      errors.push(`${labelOf[k] ?? k}: ${msg}`);
    }
  }
  return { data: parsed.success ? parsed.data : data, errors };
}

export async function previewImport(member: AuthMember, csv: string): Promise<any> {
  const maxRows = await getNumberSetting('import.max_rows');
  const maxKm = await getNumberSetting('import.max_km');
  let records: Record<string, string>[];
  try {
    records = parse(csv.replace(/^﻿/, ''), { columns: (h: string[]) => h.map((x) => x.trim()), skip_empty_lines: true, relax_column_count: true, trim: false });
  } catch (e) {
    throw new HttpError(400, 'CSV_INVALID', `CSV를 읽지 못했어요: ${(e as Error).message.slice(0, 120)}`);
  }
  if (records.length === 0) throw new HttpError(400, 'CSV_EMPTY', '등록할 행이 없어요. 양식의 머리글 아래에 장소를 적어 주세요');
  if (records.length > maxRows) throw new HttpError(413, 'TOO_MANY_ROWS', `한 번에 ${maxRows}행까지 올릴 수 있어요 (현재 ${records.length}행). 파일을 나누어 주세요`, { maxRows });

  // 지자체담당자는 소속 기관 관할 지역만
  let govRegion: string | null = null;
  if (member.role === 'gov_admin') {
    const org = member.organizationId ? await one(pool, 'SELECT region_code FROM organization WHERE organization_id = ?', [member.organizationId]) : null;
    if (!org?.region_code) throw new ForbiddenError('소속 기관의 관할 지역이 없어 일괄 등록을 쓸 수 없습니다');
    govRegion = org.region_code;
  }
  const regions = new Map(
    (await query(pool, "SELECT region_code, center_lat, center_lng FROM region WHERE level = 'district'")).map((r) => [
      r.region_code,
      r.center_lat == null ? null : { lat: Number(r.center_lat), lng: Number(r.center_lng) },
    ]),
  );

  const rows: ImportRow[] = [];
  const seen = new Map<string, number>(); // 파일 안 중복
  for (const [i, rec] of records.entries()) {
    const line = i + 2; // 머리글이 1행
    const { data, errors } = normalizeRow(rec);
    const warnings: string[] = [];
    let duplicateOf: number | null = null;
    if (data.regionCode) {
      if (!regions.has(data.regionCode)) errors.push(`지역코드: 시·군·구 지역코드가 아닙니다 (${data.regionCode})`);
      else if (govRegion && data.regionCode !== govRegion) errors.push(`지역코드: 관할 지역(${govRegion})만 등록할 수 있습니다`);
      else {
        const center = regions.get(data.regionCode);
        if (center && Number.isFinite(data.lat) && Number.isFinite(data.lng)) {
          const km = haversineKm(center, { lat: data.lat, lng: data.lng });
          if (km > maxKm) errors.push(`위치: 지역 중심에서 ${Math.round(km)}km 떨어져 있어요 (허용 ${maxKm}km). 위도·경도 또는 지역코드를 확인해 주세요`);
        }
      }
    }
    const touched = new Set(Object.keys(data).filter((k) => data[k] != null));
    for (const [k, m] of Object.entries(placeValueFields(data, touched))) errors.push(`${IMPORT_COLUMNS.find((c) => c[0] === k)?.[1] ?? k}: ${m}`);
    if (!errors.length) {
      const dups = await findDuplicates({ regionCode: data.regionCode, name: data.name, lat: data.lat, lng: data.lng });
      if (dups.length) {
        duplicateOf = dups[0];
        warnings.push(`이미 등록된 장소(#${dups[0]})와 이름·위치가 같아요. 저장하면 별도 장소로 등록됩니다`);
      }
      const key = `${data.regionCode}|${normalizeName(data.name)}`;
      if (seen.has(key)) warnings.push(`파일의 ${seen.get(key)}행과 이름이 같아요`);
      else seen.set(key, line);
    }
    rows.push({
      line,
      name: String(data.name ?? rec['장소명'] ?? rec.name ?? '').slice(0, 100),
      status: errors.length ? 'error' : warnings.length ? 'warning' : 'valid',
      messages: [...errors, ...warnings],
      duplicateOf,
      data: errors.length ? undefined : data,
    });
  }
  const count = (s: ImportRow['status']) => rows.filter((r) => r.status === s).length;
  const r = await exec(
    pool,
    `INSERT INTO place_import_job (uploaded_by, status, total_rows, valid_rows, error_rows, warning_rows, rows_json) VALUES (?, 'previewed', ?, ?, ?, ?, ?)`,
    [member.id, rows.length, count('valid') + count('warning'), count('error'), count('warning'), JSON.stringify(rows)],
  );
  return jobView(await one(pool, 'SELECT * FROM place_import_job WHERE job_id = ?', [r.insertId]));
}

export function jobView(j: any) {
  const rows: ImportRow[] = typeof j.rows_json === 'string' ? JSON.parse(j.rows_json) : j.rows_json ?? [];
  return {
    jobId: j.job_id,
    status: j.status,
    totalRows: j.total_rows,
    validRows: j.valid_rows,
    errorRows: j.error_rows,
    warningRows: j.warning_rows,
    successRows: j.success_rows ?? null,
    failedRows: j.failed_rows ?? null,
    createdAt: j.created_at,
    committedAt: j.committed_at ?? null,
    rows: rows.map(({ data: _d, ...rest }) => rest),
  };
}

export async function commitImport(member: AuthMember, jobId: number) {
  const hours = await getNumberSetting('import.preview_hours');
  const job = await one(pool, 'SELECT * FROM place_import_job WHERE job_id = ?', [jobId]);
  if (!job) throw new NotFoundError('일괄 등록 작업을 찾을 수 없습니다');
  if (job.uploaded_by !== member.id) throw new ForbiddenError('직접 올린 작업만 확정할 수 있습니다');
  if (job.status !== 'previewed') throw new ConflictError('IMPORT_NOT_PREVIEWED', job.status === 'committed' ? '이미 저장한 작업입니다' : '미리보기가 만료됐어요. 파일을 다시 올려 주세요');
  const expired = await one(pool, 'SELECT (created_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? HOUR)) AS x FROM place_import_job WHERE job_id = ?', [hours, jobId]);
  if (Number(expired?.x)) {
    await exec(pool, "UPDATE place_import_job SET status = 'expired', rows_json = '[]' WHERE job_id = ?", [jobId]);
    throw new ConflictError('IMPORT_EXPIRED', '미리보기가 만료됐어요. 파일을 다시 올려 주세요');
  }
  const rows: ImportRow[] = JSON.parse(job.rows_json);
  const source = member.role === 'gov_admin' ? 'government' : 'admin';
  await withTransaction(async (c) => {
    const locked = await one(c, 'SELECT status FROM place_import_job WHERE job_id = ? FOR UPDATE', [jobId]);
    if (locked?.status !== 'previewed') throw new ConflictError('IMPORT_NOT_PREVIEWED', '이미 저장한 작업입니다');
    let ok = 0;
    for (const r of rows) {
      if (r.status === 'error' || !r.data) continue;
      await insertPlace(c, r.data, member.id, source, source === 'government' ? member.organizationId : null);
      ok += 1;
    }
    const failed = rows.length - ok;
    await exec(
      c,
      `UPDATE place_import_job SET status = 'committed', success_rows = ?, failed_rows = ?, committed_at = CURRENT_TIMESTAMP WHERE job_id = ?`,
      [ok, failed, jobId],
    );
  });
  return jobView(await one(pool, 'SELECT * FROM place_import_job WHERE job_id = ?', [jobId]));
}

/** 미리보기 보존 시간이 지난 작업을 만료시키고 행 내용을 비운다 (스케줄러) */
export async function expireImportJobs(): Promise<number> {
  const hours = await getNumberSetting('import.preview_hours');
  const r = await exec(
    pool,
    `UPDATE place_import_job SET status = 'expired', rows_json = '[]' WHERE status = 'previewed' AND created_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? HOUR)`,
    [hours],
  );
  return r.affectedRows ?? 0;
}
