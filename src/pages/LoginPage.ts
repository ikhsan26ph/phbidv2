import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Login page object.
 *
 * Selectors are taken from runtime discovery DISC-01 (2026-11-16, http://192.168.0.233:3000/login):
 *  - text input, placeholder "Masukkan Email"  (no name/id/data-testid present)
 *  - password input, placeholder "Masukkan Password"
 *  - button text "Login"
 *  - link "Lupa Password?" -> /lupa-password
 *  - heading "Selamat Datang"
 * No data-testid attributes exist; placeholder/role-based locators are used and are
 * fragile to copy changes. Recommend asking developers for data-testid attributes.
 *
 * submit() sends the login request. The guard blocks it unless AUTH_POST_APPROVED=true and
 * the exact request is listed in AUTH_POST_EXCEPTIONS. The login request URL has NOT been
 * observed yet, and the post-login landing page is unknown.
 */
export class LoginPage {
  readonly heading: Locator;
  readonly email: Locator;
  readonly password: Locator;
  readonly submitButton: Locator;
  readonly forgotPasswordLink: Locator;

  constructor(private readonly page: Page) {
    this.heading = page.getByRole('heading', { name: 'Selamat Datang' });
    this.email = page.getByPlaceholder('Masukkan Email');
    this.password = page.getByPlaceholder('Masukkan Password');
    this.submitButton = page.getByRole('button', { name: 'Login', exact: true });
    this.forgotPasswordLink = page.getByRole('link', { name: 'Lupa Password?' });
  }

  async goto(): Promise<void> {
    await this.page.goto('/login', { waitUntil: 'domcontentloaded' });
    // Runtime observation (2026-11-17, diagnostic with synthetic data): `networkidle` fires BEFORE
    // React hydrates; hydration + the API calls (system/status, setting/site, auth/refresh) happen
    // ~4 s after load and reset the form, so values typed earlier are lost. Wait for hydration
    // (React attaches __reactProps$ to the element), then for the network to settle again.
    await this.email.waitFor({ state: 'visible' });
    await this.email.evaluate(
      (el) =>
        new Promise<void>((resolve, reject) => {
          const t0 = Date.now();
          const tick = () => {
            if (Object.keys(el).some((k) => k.startsWith('__reactProps'))) return resolve();
            if (Date.now() - t0 > 20_000) return reject(new Error('login form not hydrated within 20s'));
            setTimeout(tick, 100);
          };
          tick();
        }),
    );
    await this.page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
    await this.page.waitForTimeout(1500); // allow the post-hydration reset observed above to finish
  }

  async fillCredentials(username: string, password: string): Promise<void> {
    await this.email.fill(username);
    await this.password.fill(password);
    // Guard against silently lost input: verify before submit (toHaveValue never prints the value on success).
    await expect(this.email, 'email value retained').toHaveValue(username, { timeout: 3000 });
    await expect(this.password, 'password value retained').toHaveValue(password, { timeout: 3000 });
  }

  /** Only call from flows gated by fixtures.requireRole(), which BLOCKs when auth is not approved. */
  async submit(): Promise<void> {
    await this.submitButton.click();
  }
}
