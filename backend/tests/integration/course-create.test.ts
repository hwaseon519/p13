import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { app, loginAs, guestAgent, makeRegion, makeRichRegion, makePlace, waitCourse, validCourseBody, futureDate } from '../helpers.js';
import { weatherSimulator, setAdapter, getAdapter } from '../../src/adapters/index.js';
import { pool, exec, one } from '../../src/db/pool.js';
import { toMin } from '../../src/lib/time.js';

describe('US1 코스 생성 (시나리오 1~3)', () => {
  beforeAll(async () => {
    await makeRichRegion('T01', 36);
    await makeRegion('T02', '부족구'); // 장소 10곳 → G0
    for (let i = 0; i < 10; i++) await makePlace({ regionCode: 'T02' });
  });

  it('시나리오 1: 비회원 생성 → 202 generating → active, 예산·시간대·영업시간 준수', async () => {
    const g = guestAgent();
    const r = await g.post('/api/v1/courses').send(validCourseBody('T01'));
    expect(r.status).toBe(202);
    expect(r.body.status).toBe('generating');
    const c = await waitCourse(g, r.body.courseCode);
    expect(c.status).toBe('active');
    expect(c.spots.length).toBeGreaterThanOrEqual(3);
    expect(c.budget.spent).toBeLessThanOrEqual(c.budget.total);
    expect(c.legs.length).toBe(c.spots.length - 1);
    for (const s of c.spots) expect(s.place.openTime && toMin(s.place.openTime)! <= toMin('20:00')!).toBe(true);
    // 소유자가 아니면 404
    expect((await guestAgent().get(`/api/v1/courses/${r.body.courseCode}`)).status).toBe(404);
  });

  it('1인당 예산은 인원을 곱한 총예산으로 판단한다', async () => {
    const g = guestAgent();
    const r = await g.post('/api/v1/courses').send(validCourseBody('T01', { budgetType: 'per_person', budgetAmount: 50000, partySize: 2 }));
    const c = await waitCourse(g, r.body.courseCode);
    expect(c.budget.total).toBe(100000);
    expect(c.budget.spent).toBeLessThanOrEqual(100000);
  });

  it('시나리오 2: 부족 지역은 availability와 생성 모두 G0', async () => {
    const a = await request(app).get('/api/v1/regions/T02/availability');
    expect(a.status).toBe(200);
    expect(a.body.passed).toBe(false);
    expect(a.body.block.gate).toBe('G0');
    const r = await guestAgent().post('/api/v1/courses').send(validCourseBody('T02'));
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: 'GATE_BLOCKED', gate: 'G0', releaseActor: 'user' });
    expect(r.body.nextActions).toContain('include_nearby');
    const ev = await one(pool, "SELECT COUNT(*) n FROM gate_event WHERE gate_code = 'G0'");
    expect(Number(ev!.n)).toBeGreaterThan(0);
  });

  it('입력 검증: 과거 방문일, 시간 역전, 동의 없음은 400', async () => {
    const g = guestAgent();
    expect((await g.post('/api/v1/courses').send(validCourseBody('T01', { visitDate: '2020-01-01' }))).status).toBe(400);
    expect((await g.post('/api/v1/courses').send(validCourseBody('T01', { timeFrom: '20:00', timeTo: '10:00' }))).status).toBe(400);
    expect((await g.post('/api/v1/courses').send(validCourseBody('T01', { consented: false }))).status).toBe(400);
    expect((await g.post('/api/v1/courses').send(validCourseBody('T01', { budgetAmount: 0 }))).status).toBe(400);
  });

  // 2차 변경(spec 002 FR-285, Assumptions "1차 명세와 다른 점"): 날씨 장애는 G1이 아니라 날씨 반영 없이 생성한다.
  // G1·입력 조건 보존·retry(1차 시나리오 3, RG-12)는 추천엔진 장애로 계속 확인한다.
  it('시나리오 3: 추천엔진 장애면 failed와 G1, retry는 같은 코스를 다시 생성한다 (날씨 장애는 생성 성공)', async () => {
    weatherSimulator.setScenario('fail', 'T01', futureDate(5));
    const w = guestAgent();
    const wr = await w.post('/api/v1/courses').send(validCourseBody('T01', { visitDate: futureDate(5) }));
    const wc = await waitCourse(w, wr.body.courseCode);
    expect(wc.status).toBe('active');
    expect(wc.weatherApplied).toBe(false);
    weatherSimulator.setScenario('clear', 'T01', futureDate(5));

    const engine = getAdapter('recommendation');
    setAdapter('recommendation', { name: 'rule', recommend: async () => { throw new Error('engine down (test)'); } });
    const g = guestAgent();
    const r = await g.post('/api/v1/courses').send(validCourseBody('T01', { visitDate: futureDate(5) }));
    const failed = await waitCourse(g, r.body.courseCode);
    setAdapter('recommendation', engine);
    expect(failed.status).toBe('failed');
    expect(failed.block.gate).toBe('G1');
    expect(failed.request.budgetAmount).toBe(200000); // 입력 조건 유지
    const rt = await g.post(`/api/v1/courses/${r.body.courseCode}/retry`);
    expect(rt.status).toBe(202);
    const ok = await waitCourse(g, r.body.courseCode);
    expect(ok.status).toBe('active');
    expect(ok.courseCode).toBe(r.body.courseCode);
  });

  it('예산 내 구성 불가는 임의로 초과하지 않고 사유를 돌려준다', async () => {
    const g = guestAgent();
    const r = await g.post('/api/v1/courses').send(validCourseBody('T01', { budgetAmount: 1000, partySize: 1 }));
    const c = await waitCourse(g, r.body.courseCode);
    if (c.status === 'failed') expect(c.block.nextActions).toContain('change_conditions');
    else expect(c.budget.spent).toBeLessThanOrEqual(1000);
  });

  it('비 예보면 비 예보가 없을 때보다 실내 비중이 높다', async () => {
    const date = futureDate(7);
    const ratio = async (scenario: 'clear' | 'rain') => {
      weatherSimulator.setScenario(scenario, 'T01', date);
      let indoor = 0, total = 0;
      for (let i = 0; i < 4; i++) {
        const g = guestAgent();
        const r = await g.post('/api/v1/courses').send(validCourseBody('T01', { visitDate: date }));
        const c = await waitCourse(g, r.body.courseCode);
        for (const s of c.spots) { total++; if (s.place.indoorOutdoor !== 'outdoor') indoor++; }
      }
      return indoor / total;
    };
    const rain = await ratio('rain');
    const clear = await ratio('clear');
    expect(rain).toBeGreaterThan(clear);
  });

  it('회원: 확정 → 이용 완료, 내 코스 목록, 로그인 시 비회원 코스 이관', async () => {
    const g = guestAgent();
    const made = await g.post('/api/v1/courses').send(validCourseBody('T01'));
    await waitCourse(g, made.body.courseCode);
    // 비회원이 가입하면 진행 중이던 코스가 계정으로 이관된다
    const signup = await g.post('/api/v1/auth/signup').send({ email: `adopt${Date.now()}@test.local`, password: 'abcdefghij12', nickname: '이관' });
    expect(signup.status).toBe(201);
    const mine = await g.get('/api/v1/courses');
    expect(mine.body.map((c: any) => c.courseCode)).toContain(made.body.courseCode);
    const conf = await g.post(`/api/v1/courses/${made.body.courseCode}/confirm`);
    expect(conf.status).toBe(200);
    expect(conf.body.status).toBe('in_use');
    expect((await g.post(`/api/v1/courses/${made.body.courseCode}/confirm`)).status).toBe(409);
    const done = await g.post(`/api/v1/courses/${made.body.courseCode}/complete`);
    expect(done.body.status).toBe('completed');
  });

  it('운영자·제휴매장관리자는 코스를 만들 수 없다', async () => {
    const a = await loginAs('admin');
    expect((await a.agent.post('/api/v1/courses').send(validCourseBody('T01'))).status).toBe(400);
  });
});
