package feature_test

import (
	"fmt"
	"testing"

	"go.laravel.com/date"
	"go.laravel.com/httpclienttest"

	"app/database/factories"
	"app/models"
	"app/tests"
)

func TestSignupsAreLimitedPerIP(t *testing.T) {
	client := tests.New(t)

	for i := range 5 {
		client.PostJSON("/api/v1/auth/register", map[string]any{
			"name": "User", "email": fmt.Sprintf("user%d@example.com", i), "password": "secret-123",
		}).AssertCreated()
	}
	client.PostJSON("/api/v1/auth/register", map[string]any{
		"name": "User", "email": "user6@example.com", "password": "secret-123",
	}).AssertStatus(422).AssertJSONPath("errors.email.0", "Too many sign-ups from your network. Please try again later.")
	client.AssertDatabaseCount("users", 5)
}

func TestLoginLocksAnEmailAfterTooManyWrongPasswords(t *testing.T) {
	client := tests.New(t)
	user := client.Create(factories.User)

	for range 5 {
		client.PostJSON("/api/v1/auth/login", map[string]any{"email": user.Email, "password": "wrong-password"}).
			AssertStatus(422).AssertJSONPath("errors.email.0", "Incorrect email or password.")
	}
	// Even the right password is refused until the window passes.
	res := client.PostJSON("/api/v1/auth/login", map[string]any{"email": user.Email, "password": "password"}).AssertStatus(422)
	res.AssertJSONStructure(map[string]any{"errors": map[string]any{"email": []any{}}})
	client.AssertDatabaseCount("api_tokens", 0)
}

func TestLoginNamesTheTokenAfterTheDevice(t *testing.T) {
	client := tests.New(t)
	user := client.Create(factories.User)

	client.PostJSON("/api/v1/auth/login", map[string]any{"email": user.Email, "password": "password", "device_name": "iPhone"}).AssertOK()
	client.AssertDatabaseHas("api_tokens", map[string]any{"user_id": user.ID, "name": "iPhone"})
}

func TestChangingEmailNeedsTheCurrentPassword(t *testing.T) {
	client := tests.New(t)
	user := client.Create(factories.User)
	me := client.ActingAs(&user)

	me.PutJSON("/api/v1/auth/me", map[string]any{"name": user.Name, "email": "new@example.com"}).
		AssertStatus(422).AssertJSONPath("errors.current_password.0", "Enter your current password to change your email.")
	me.PutJSON("/api/v1/auth/me", map[string]any{"name": user.Name, "email": "new@example.com", "current_password": "nope-nope"}).
		AssertStatus(422).AssertJSONPath("errors.current_password.0", "Your current password is incorrect.")
	client.AssertDatabaseHas("users", map[string]any{"id": user.ID, "email": user.Email})

	// Only changing the name needs no password.
	me.PutJSON("/api/v1/auth/me", map[string]any{"name": "New Name", "email": user.Email}).AssertOK()
}

func TestCurrentPasswordGuessesAreLimited(t *testing.T) {
	client := tests.New(t)
	user := client.Create(factories.User)
	me := client.ActingAs(&user)

	for range 5 {
		me.PutJSON("/api/v1/auth/password", map[string]any{"current_password": "wrong-one", "password": "brand-new-123"}).
			AssertStatus(422).AssertJSONPath("errors.current_password.0", "Your current password is incorrect.")
	}
	me.PutJSON("/api/v1/auth/password", map[string]any{"current_password": "password", "password": "brand-new-123"}).
		AssertStatus(422).AssertJSONPath("errors.current_password.0", "Too many wrong passwords. Please try again later.")
}

func TestNamesAndPhonesAreCleaned(t *testing.T) {
	client := tests.New(t)
	user := client.Create(factories.User)
	me := client.ActingAs(&user)

	me.PostJSON("/api/v1/contacts", map[string]any{"name": "   "}).AssertStatus(422)
	me.PostJSON("/api/v1/contacts", map[string]any{"name": "Ra‮hul"}).AssertStatus(422).
		AssertJSONPath("errors.name.0", "The name has hidden or control characters.")
	me.PostJSON("/api/v1/contacts", map[string]any{"name": "Rahul", "phone": "()+"}).AssertStatus(422).
		AssertJSONPath("errors.phone.0", "Enter a valid phone number.")
	me.PostJSON("/api/v1/contacts", map[string]any{"name": "  Rahul  ", "phone": "+91 98765-43210", "note": "  "}).
		AssertCreated().AssertJSONPath("data.name", "Rahul").AssertJSONPath("data.note", nil)
}

func TestEntryDatesMustMakeSense(t *testing.T) {
	client := tests.New(t)
	user := client.Create(factories.User)
	contact := client.Create(factories.Contact, func(c *models.Contact) { c.UserID = user.ID })
	me := client.ActingAs(&user)
	today := date.Today(client.Context())

	base := func(entryDate string, due any) map[string]any {
		return map[string]any{"contact_id": contact.ID, "type": "gave", "amount_paise": 100, "entry_date": entryDate, "due_date": due}
	}
	me.PostJSON("/api/v1/entries", base("1999-12-31", nil)).AssertStatus(422).
		AssertJSONPath("errors.entry_date.0", "The date can't be before 2000.")
	me.PostJSON("/api/v1/entries", base(today.AddDays(5).String(), nil)).AssertStatus(422).
		AssertJSONPath("errors.entry_date.0", "The date can't be in the future.")
	me.PostJSON("/api/v1/entries", base(today.String(), today.AddDays(-1).String())).AssertStatus(422).
		AssertJSONPath("errors.due_date.0", "The due date can't be before the entry date.")
	me.PostJSON("/api/v1/entries", base(today.String(), today.AddDays(30).String())).AssertCreated()
}

func TestSmartImportHasADailyLimitPerUser(t *testing.T) {
	t.Setenv("AI_DAILY_PER_USER", "2")
	client := tests.New(t, llmEnv(map[string]string{"GROQ_API_KEY": "test-key"}))
	httpclienttest.New(client).Respond("api.groq.com/*", chatReply(t, sampleModelOutput))
	user := client.Create(factories.User)
	me := client.ActingAs(&user)

	for range 2 {
		me.PostJSON("/api/v1/imports/preview", map[string]any{"text": "Rahul ko 1500 diye"}).AssertOK()
	}
	me.PostJSON("/api/v1/imports/preview", map[string]any{"text": "Rahul ko 1500 diye"}).AssertStatus(422).
		AssertJSONPath("errors.text.0", "You've reached today's limit of 2. It refills gradually over the day.")
}

func TestImportRejectsImpossibleDates(t *testing.T) {
	client := tests.New(t)
	user := client.Create(factories.User)

	client.ActingAs(&user).PostJSON("/api/v1/imports", map[string]any{"rows": []any{
		map[string]any{"new_contact_name": "Rahul", "type": "gave", "amount_paise": 100, "entry_date": "1990-01-01"},
	}}).AssertStatus(422)
	client.AssertDatabaseCount("entries", 0)
}
