import { expect, test } from '@playwright/test';

const json = (status, body) => (route) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const founder = {
  success: true,
  User_id: 'founder-1',
  name: 'Test Founder',
  role: 'Founder',
  organizationId: 'org-1',
};

const fillSignIn = async (page, password = 'correct-password') => {
  await page.getByLabel('Email').fill('founder@example.com');
  await page.getByRole('textbox', { name: 'Password' }).fill(password);
};

test.describe('login as the home page', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      Notification.requestPermission = async () => 'denied';
    });
  });

  test('shows the sign-in form at the site root', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    await expect(page.getByLabel('Email')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Password' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  });

  test('sends old login and home links to the root, keeping the return path', async ({ page }) => {
    await page.goto('/Login?redirect=%2Ffounder%2Fproject');
    await expect(page).toHaveURL(/\/\?redirect=%2Ffounder%2Fproject$/);
    await page.goto('/home');
    await expect(page).toHaveURL(/:\d+\/$/);
  });

  test('shows field errors without submitting', async ({ page }) => {
    let requestSent = false;
    await page.route('**/auth/signIn', (route) => {
      requestSent = true;
      return json(500, {})(route);
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByLabel('Email')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('textbox', { name: 'Password' })).toHaveAttribute('aria-invalid', 'true');
    expect(requestSent).toBe(false);
  });

  test('shows rejected credentials under the password', async ({ page }) => {
    await page.route('**/auth/signIn', json(401, { error: 'Invalid email or password.' }));
    await page.goto('/');
    await fillSignIn(page, 'wrong-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('Invalid email or password.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  });

  test('signs in once and returns to the requested page', async ({ page }) => {
    let requests = 0;
    await page.route('**/auth/signIn', async (route) => {
      requests += 1;
      await new Promise((resolve) => setTimeout(resolve, 300));
      await json(200, founder)(route);
    });
    await page.goto('/founder/workers');
    await expect(page).toHaveURL(/\/\?redirect=/);
    await fillSignIn(page);
    await page.getByRole('textbox', { name: 'Password' }).press('Enter');
    await expect(page.getByRole('button', { name: 'Signing in…' })).toBeDisabled();
    await page.getByRole('textbox', { name: 'Password' }).press('Enter');
    await expect(page).toHaveURL(/\/founder\/workers$/);
    expect(requests).toBe(1);
  });

  test('opens the dashboard for someone already signed in', async ({ page }) => {
    await page.route('**/auth/signIn', json(200, founder));
    await page.route('**/token/me', json(200, founder));
    await page.goto('/');
    await fillSignIn(page);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/founder\/home$/);
    await page.goto('/');
    await expect(page).toHaveURL(/\/founder\/home$/);
  });
});

test.describe('password recovery', () => {
  test('requests a reset link and shows email confirmation', async ({ page }) => {
    let body;
    await page.route('**/auth/forgot-password', (route) => {
      body = route.request().postDataJSON();
      return json(200, { success: true })(route);
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Forgot password?' }).click();
    await page.getByLabel('Email').fill('worker@example.com');
    await page.getByRole('button', { name: 'Send reset link' }).click();
    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
    expect(body).toEqual({ email: 'worker@example.com' });
    await page.getByRole('button', { name: 'Back to sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  });

  test('resets the password using the emailed token', async ({ page }) => {
    let body;
    await page.route('**/auth/validate-reset-token', json(200, { success: true }));
    await page.route('**/auth/reset-password', (route) => {
      body = route.request().postDataJSON();
      return json(200, { success: true })(route);
    });
    await page.goto('/reset-password?token=verified-reset-token');
    await expect(page.getByRole('heading', { name: 'Create a new password' })).toBeVisible();
    await page.getByLabel('New password').fill('new-password-123');
    await page.getByLabel('Confirm password').fill('different-123');
    await page.getByRole('button', { name: 'Reset password' }).click();
    await expect(page.getByText('Passwords do not match.')).toBeVisible();
    await page.getByLabel('Confirm password').fill('new-password-123');
    await page.getByRole('button', { name: 'Reset password' }).click();
    await expect(page.getByRole('heading', { name: 'Password updated' })).toBeVisible();
    expect(body).toEqual({ token: 'verified-reset-token', newPassword: 'new-password-123' });
    await page.getByRole('button', { name: 'Go to sign in' }).click();
    await expect(page).toHaveURL(/:\d+\/$/);
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  });

  test('offers a new link when the emailed one has expired', async ({ page }) => {
    await page.route('**/auth/validate-reset-token', json(400, { success: false }));
    await page.goto('/reset-password?token=old');
    await expect(page.getByRole('heading', { name: 'This link has expired' })).toBeVisible();
    await page.getByRole('button', { name: 'Request new link' }).click();
    await expect(page.getByRole('heading', { name: 'Forgot password?' })).toBeVisible();
  });
});
