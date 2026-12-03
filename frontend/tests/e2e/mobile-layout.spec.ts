/**
 * 2차 T091 (R2-10 · FR-301~305) + T110 접근성(axe, R2-5·7·9·11~13 / RG-24).
 * 실행: 테스트 DB(3307)의 백엔드·프런트엔드를 띄운 뒤
 *   E2E_BASE_URL=http://localhost:9599 E2E_PASSWORD=<시드 비밀번호> npx playwright test
 * 비밀번호는 환경 변수로만 받는다.
 */
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const PW = process.env.E2E_PASSWORD ?? '';

async function login(page: Page, email: string) {
  test.skip(!PW, 'E2E_PASSWORD가 없어 로그인 화면은 건너뜀');
  await page.goto('/login');
  await page.getByLabel(/^이메일/).fill(email);
  await page.locator('input[type=password]').first().fill(PW);
  await page.locator('form').filter({ has: page.locator('input[type=password]') }).getByRole('button', { name: '로그인' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
}

async function makeCourse(page: Page): Promise<string> {
  const r = await page.request.post('/api/v1/courses', {
    data: { regionCode: 'seoul-mapo', visitDate: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10), timeFrom: '10:00', timeTo: '18:00', partySize: 2, budgetType: 'total', budgetAmount: 120000, transport: 'walk', consented: true },
  });
  expect(r.status(), await r.text()).toBe(202);
  const { courseCode } = await r.json();
  for (let i = 0; i < 30; i++) {
    const c = await (await page.request.get(`/api/v1/courses/${courseCode}`)).json();
    if (c.status !== 'generating') return courseCode;
    await page.waitForTimeout(500);
  }
  return courseCode;
}

/** 가로 넘침·글자·터치 크기 */
async function assertMobile(page: Page) {
  const r = await page.evaluate(() => {
    const vw = window.innerWidth;
    const small: string[] = [];
    const tiny: string[] = [];
    const visible = (el: Element) => {
      const b = (el as HTMLElement).getBoundingClientRect();
      const s = getComputedStyle(el);
      return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !(el as HTMLElement).closest('.sr-only,[aria-hidden="true"]');
    };
    for (const el of document.querySelectorAll('button, a.btn, input:not([type=checkbox]):not([type=radio]):not([type=file]), select, textarea')) {
      if (!visible(el)) continue;
      const b = el.getBoundingClientRect();
      if (b.height < 43.5) small.push(`${el.tagName}.${(el as HTMLElement).className}:${Math.round(b.height)} "${(el.textContent ?? '').trim().slice(0, 20)}"`);
    }
    for (const el of document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]), select, textarea')) {
      if (visible(el) && parseFloat(getComputedStyle(el).fontSize) < 16) tiny.push(`${el.tagName}:${getComputedStyle(el).fontSize}`);
    }
    return { overflow: document.documentElement.scrollWidth - vw, small, tiny };
  });
  expect(r.overflow, '가로 넘침(px)').toBeLessThanOrEqual(1);
  expect(r.tiny, '입력칸 글자 16px 미만').toEqual([]);
  expect(r.small, '터치 영역 44px 미만').toEqual([]);
}

async function axe(page: Page) {
  const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).disableRules(['region']).analyze();
  const v = res.violations.map((x) => `${x.id}: ${x.nodes.map((n) => `${n.target.join(' ')} ${n.html.slice(0, 120)} ${n.any.map((a) => a.message).join(';').slice(0, 160)}`).slice(0, 3).join(' | ')}`);
  expect(v, '접근성 위반').toEqual([]);
}

const isMobile = (name: string) => name !== 'desktop';

test.describe('공개 화면', () => {
  for (const path of ['/', '/courses/new', '/login', '/signup', '/my/courses']) {
    test(`${path}`, async ({ page }, info) => {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      if (isMobile(info.project.name)) await assertMobile(page);
      await axe(page);
    });
  }
  test('홈 슬로건이 가장 큰 글자', async ({ page }) => {
    await page.goto('/');
    const h1 = page.locator('h1#hero-h');
    await expect(h1).toHaveText('끝내주는 하루를 선사해줄게.');
    const size = await h1.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
    const others = await page.evaluate(() => Math.max(...[...document.querySelectorAll('main *:not(h1)')].map((e) => parseFloat(getComputedStyle(e).fontSize) || 0)));
    expect(size).toBeGreaterThan(others);
  });
});

test.describe('코스 결과·수정', () => {
  test('결과 화면: 시각·누적·지도 대체 안내·하단 요약', async ({ page }, info) => {
    const code = await makeCourse(page);
    await page.goto(`/courses/${code}`);
    await expect(page.locator('[data-testid="spot-time"]').first()).toBeVisible();
    await expect(page.locator('[data-testid="spot-cumulative"]').first()).toBeVisible();
    await expect(page.locator('[data-testid="map-fallback"]')).toBeVisible(); // 키 없음 → 대체 안내
    if (isMobile(info.project.name)) {
      await expect(page.locator('[data-testid="mobile-summary"]')).toBeVisible();
      await assertMobile(page);
    }
    await axe(page);
    // 상세 창
    await page.getByRole('button', { name: /상세 보기/ }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    if (isMobile(info.project.name)) {
      const box = await page.getByRole('dialog').getByRole('button', { name: /닫기/ }).first().boundingBox();
      const vp = page.viewportSize()!;
      expect(box && box.x >= 0 && box.x + box.width <= vp.width && box.y >= 0).toBeTruthy();
    }
    await axe(page);
    await page.keyboard.press('Escape');
    // 이 장소 바꾸기 → 수정 화면에서 바로 대안 목록
    await page.locator('[data-testid="change-spot"]').first().click();
    await expect(page).toHaveURL(/\/modify\?spot=\d+/);
    await expect(page.getByRole('list', { name: '대안 목록' }).or(page.locator('[data-testid="no-alternatives"]'))).toBeVisible();
    await page.waitForLoadState('networkidle');
    if (isMobile(info.project.name)) await assertMobile(page);
    await axe(page);
  });
});

test.describe('로그인 후', () => {
  test('사용자: 저장 → 저장한 코스 탭', async ({ page }) => {
    await login(page, 'user01@seed.harucourse.test');
    const code = await makeCourse(page);
    await page.goto(`/courses/${code}`);
    await page.locator('[data-testid="save-course"]').click();
    await expect(page.locator('[data-testid="save-course"]')).toHaveAttribute('aria-pressed', 'true');
    await page.goto('/my/courses');
    await page.locator('[data-testid="tab-saved"]').click();
    await expect(page.getByText('★ 저장됨').first()).toBeVisible();
    await axe(page);
  });

  for (const path of ['/admin/dashboard', '/admin/places', '/admin/places/import', '/admin/regions']) {
    test(`운영자 ${path}`, async ({ page }, info) => {
      await login(page, 'admin1@seed.harucourse.test');
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      await expect(page.locator('h1')).toBeVisible();
      if (isMobile(info.project.name)) {
        const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(over).toBeLessThanOrEqual(1);
      }
      await axe(page);
    });
  }
});
