# VSHARES: bot protection for guest accounts and sign-in links

**Status: built, off by default, no provider chosen.** While it is off, limits per
visitor still apply (30 guest accounts and 10 sign-in links an hour per address).
Once it is on, Supabase itself refuses any request without a valid check, so it
cannot be bypassed by skipping the page.

Checked 2026-12-26 on the providers' own pages.

| | Cloudflare Turnstile | hCaptcha |
|---|---|---|
| Price | Free: 20 widgets, 10 hostnames each, unlimited checks | Basic: free. Pro: $139 a month, or $99 paid yearly, for 100,000 checks, then $0.99 per 1,000 |
| What people see | Usually nothing, or one tick box | Basic: may show a picture puzzle. Pro is mostly invisible |
| Accessibility | States WCAG 2.2 AAA; no puzzles | States WCAG 2.2 AA by its own testing. The text alternative has to be switched on; its accessibility cookie needs an email address |
| Data used | IP address, browser and connection details, site key | Similar signals; has its own notice |
| Privacy | States it is not used to identify, profile or target people. Cloudflare is a controller for improving detection. Retention not stated | Read its notice before choosing |
| Supported by Supabase sign-in | Yes | Yes |

reCAPTCHA is not supported by Supabase's built-in check, so it would need custom
security code. It was not compared further.

**Recommendation: Turnstile.** It is free at our size and does not put a puzzle in
front of a learner. Either choice belongs in the privacy notice.

## Turning it on (owner)

1. Create the widget for the site's hostname. This gives a site key and a secret.
2. In Supabase: Authentication, Bot and Abuse Protection. Choose the provider and
   paste the **secret** there. It never goes in this repository or the app.
3. In the host's settings: `BOT_PROTECTION=turnstile` and `BOT_PROTECTION_SITE_KEY`.
4. On staging, before launch: start as a guest, request a sign-in link, and repeat
   both using only a keyboard and with a screen reader.

**Not tested:** the widget against a live provider. That needs step 1.

Sources: developers.cloudflare.com/turnstile/plans, cloudflare.com/turnstile-privacy-policy,
hcaptcha.com/pricing, hcaptcha.com/accessibility, supabase.com/docs/guides/auth/auth-captcha
