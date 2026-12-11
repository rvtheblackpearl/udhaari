package feature_test

import (
	"testing"

	"go.laravel.com/laraveltest"
	"go.laravel.com/mail"
	"go.laravel.com/mailtest"

	"app/database/factories"
	"app/mails"
	"app/models"
	"app/tests"
)

// lastCode returns the code in the most recent email of that purpose.
func lastCode(t *testing.T, emails *mailtest.Fake, purpose string) string {
	t.Helper()
	sent := emails.Sent[mails.Code]()
	for i := len(sent) - 1; i >= 0; i-- {
		if sent[i].Mailable.Purpose == purpose {
			return sent[i].Mailable.Code
		}
	}
	t.Fatalf("no %s code was emailed", purpose)
	return ""
}

func register(t *testing.T, client *laraveltest.Client, email string) string {
	t.Helper()
	return client.PostJSON("/api/v1/auth/register", map[string]any{
		"name": "Ranjan", "email": email, "password": "secret-123",
	}).AssertCreated().AssertJSONPath("user.email_verified_at", nil).JSON[tokenResponse]().Token
}

func TestNewAccountsMustConfirmTheirEmail(t *testing.T) {
	client := tests.New(t)
	emails := mailtest.New(client)
	token := register(t, client, "ranjan@example.com")
	me := client.WithToken(token)

	emails.AssertSent(func(m mails.Code, email *mail.Email) bool {
		return m.Purpose == models.CodeVerify && len(m.Code) == 6 && email.HasTo("ranjan@example.com")
	})
	me.GetJSON("/api/v1/dashboard").AssertStatus(403)
	me.GetJSON("/api/v1/auth/me").AssertOK()

	me.PostJSON("/api/v1/auth/email/verify", map[string]any{"code": "000000"}).AssertStatus(422)
	me.PostJSON("/api/v1/auth/email/verify", map[string]any{"code": lastCode(t, emails, models.CodeVerify)}).AssertOK()
	me.GetJSON("/api/v1/dashboard").AssertOK()
}

func TestAConfirmationCodeIsBurnedAfterFiveWrongTries(t *testing.T) {
	client := tests.New(t)
	emails := mailtest.New(client)
	me := client.WithToken(register(t, client, "ranjan@example.com"))
	code := lastCode(t, emails, models.CodeVerify)
	wrong := "111111"
	if code == wrong {
		wrong = "222222"
	}

	for range 5 {
		me.PostJSON("/api/v1/auth/email/verify", map[string]any{"code": wrong}).AssertStatus(422)
	}
	me.PostJSON("/api/v1/auth/email/verify", map[string]any{"code": code}).AssertStatus(422)
}

func TestNewConfirmationCodesAreLimited(t *testing.T) {
	client := tests.New(t)
	emails := mailtest.New(client)
	me := client.WithToken(register(t, client, "ranjan@example.com"))

	me.PostJSON("/api/v1/auth/email/code", map[string]any{}).AssertNoContent()
	me.PostJSON("/api/v1/auth/email/code", map[string]any{}).AssertStatus(422)
	emails.AssertSentTimes[mails.Code](2) // sign-up + one resend
}

func TestChangingEmailNeedsItConfirmedAgain(t *testing.T) {
	client := tests.New(t)
	emails := mailtest.New(client)
	user := client.Create(factories.User)

	client.ActingAs(&user).PutJSON("/api/v1/auth/me", map[string]any{
		"name": user.Name, "email": "moved@example.com", "current_password": "password",
	}).AssertOK().AssertJSONPath("data.email_verified_at", nil)

	emails.AssertSent(func(m mails.Code, email *mail.Email) bool { return email.HasTo("moved@example.com") })
}

func TestForgotPasswordDoesNotRevealAccounts(t *testing.T) {
	client := tests.New(t)
	emails := mailtest.New(client)

	client.PostJSON("/api/v1/auth/password/forgot", map[string]any{"email": "nobody@example.com"}).AssertNoContent()
	emails.AssertNothingSent()
}

func TestUsersCanResetTheirPasswordWithACode(t *testing.T) {
	client := tests.New(t)
	emails := mailtest.New(client)
	user := client.Create(factories.User, func(u *models.User) { u.EmailVerifiedAt = nil })
	old := loginToken(t, client, user.Email, "password")

	client.PostJSON("/api/v1/auth/password/forgot", map[string]any{"email": user.Email}).AssertNoContent()
	code := lastCode(t, emails, models.CodeReset)

	client.PostJSON("/api/v1/auth/password/reset", map[string]any{
		"email": user.Email, "code": "999999x", "password": "brand-new-123",
	}).AssertStatus(422)
	res := client.PostJSON("/api/v1/auth/password/reset", map[string]any{
		"email": user.Email, "code": code, "password": "brand-new-123", "device_name": "iPhone",
	}).AssertOK()

	client.WithToken(old).GetJSON("/api/v1/auth/me").AssertStatus(401)
	client.WithToken(res.JSON[tokenResponse]().Token).GetJSON("/api/v1/dashboard").AssertOK() // the code also proved the email
	loginToken(t, client, user.Email, "brand-new-123")

	// A code works once.
	client.PostJSON("/api/v1/auth/password/reset", map[string]any{
		"email": user.Email, "code": code, "password": "another-one-123",
	}).AssertStatus(422)
}

func TestOlderAccountsGetACodeWhenTheyOpenTheCodeScreen(t *testing.T) {
	client := tests.New(t)
	emails := mailtest.New(client)
	user := client.Create(factories.User, func(u *models.User) { u.EmailVerifiedAt = nil })
	me := client.ActingAs(&user)

	me.PostJSON("/api/v1/auth/email/code", map[string]any{"if_none": true}).AssertNoContent()
	me.PostJSON("/api/v1/auth/email/code", map[string]any{"if_none": true}).AssertNoContent() // already has one
	emails.AssertSentTimes[mails.Code](1)
}
