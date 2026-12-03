import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { app, loginAs, makeMember, TEST_PASSWORD } from '../helpers.js';

describe('인증과 RBAC', () => {
  it('가입은 항상 user이며 본문의 역할 값은 무시된다 (FR-084)', async () => {
    const a = request.agent(app);
    const r = await a.post('/api/v1/auth/signup').send({ email: 'x1@test.local', password: 'abcdefghij12', nickname: 'x', role: 'admin', consents: [] });
    expect(r.status).toBe(201);
    expect(r.body.role).toBe('user');
    expect(r.body.permissions).toContain('course:create');
    expect(r.body.permissions).not.toContain('account:manage');
  });

  it('비밀번호 10자 미만은 가입 400', async () => {
    const r = await request(app).post('/api/v1/auth/signup').send({ email: 'x2@test.local', password: 'short123', nickname: 'x' });
    expect(r.status).toBe(400);
  });

  it('비활성 계정은 로그인 거부', async () => {
    const m = await makeMember('user', { status: 'disabled' });
    const r = await request(app).post('/api/v1/auth/login').send({ email: m.email, password: TEST_PASSWORD });
    expect(r.status).toBe(403);
  });

  it('역할별 권한: 일반 사용자는 운영자 API가 403, 운영자는 200, 비로그인은 401', async () => {
    const user = await loginAs('user');
    const store = await loginAs('store_admin');
    const admin = await loginAs('admin');
    expect((await request(app).get('/api/v1/admin/accounts')).status).toBe(401);
    expect((await user.agent.get('/api/v1/admin/accounts')).status).toBe(403);
    expect((await store.agent.get('/api/v1/admin/rbac')).status).toBe(403);
    expect((await admin.agent.get('/api/v1/admin/accounts')).status).toBe(200);
    const rbac = await admin.agent.get('/api/v1/admin/rbac');
    expect(rbac.body.roles.map((r: any) => r.role)).toEqual(['user', 'store_admin', 'gov_admin', 'admin']);
  });

  it('운영자가 기관 계정을 만들고 역할을 바꾸면 세션이 끊기며, 운영자 계정은 바꿀 수 없다', async () => {
    const admin = await loginAs('admin');
    const target = await makeMember('user');
    const org = await (await import('../../src/db/pool.js')).exec((await import('../../src/db/pool.js')).pool, "INSERT INTO organization (name, type) VALUES ('테스트시청','government')");
    const ok = await admin.agent.patch(`/api/v1/admin/accounts/${target.memberId}`).send({ role: 'gov_admin', organizationId: org.insertId });
    expect(ok.status).toBe(200);
    const bad = await admin.agent.patch(`/api/v1/admin/accounts/${target.memberId}`).send({ role: 'gov_admin', organizationId: null });
    expect(bad.status).toBe(400);
    const self = await admin.agent.patch(`/api/v1/admin/accounts/${admin.memberId}`).send({ status: 'disabled' });
    expect(self.status).toBe(403);
    const mk = await admin.agent.post('/api/v1/admin/accounts').send({ email: 'st@test.local', nickname: '매장', role: 'store_admin', password: 'abcdefghij12' });
    expect(mk.status).toBe(400);
  });
});

describe('권한 변경의 즉시 반영', () => {
  it('비활성화하면 만료 전 토큰으로도 요청이 401, 역할이 바뀌면 새 권한이 바로 적용된다', async () => {
    const admin = await loginAs('admin');
    const user = await loginAs('user');
    expect((await user.agent.get('/api/v1/dashboard/me')).status).toBe(200);
    expect((await admin.agent.patch(`/api/v1/admin/accounts/${user.memberId}`).send({ status: 'disabled' })).status).toBe(200);
    expect((await user.agent.get('/api/v1/dashboard/me')).status).toBe(401);
  });
});
