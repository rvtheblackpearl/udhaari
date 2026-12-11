package feature_test

import (
	"testing"

	"go.laravel.com/date"
	"go.laravel.com/httpclienttest"
	"go.laravel.com/laraveltest"
	"go.laravel.com/webtest"

	"app/actions"
	"app/database/factories"
	"app/models"
	"app/tests"
)

// askLedger fakes the model's spec for one question and returns the response.
func askLedger(t *testing.T, client *laraveltest.Client, user *models.User, spec map[string]any) *webtest.Response {
	t.Helper()
	httpclienttest.New(client).Respond("api.groq.com/*", chatReply(t, spec))

	return client.ActingAs(user).PostJSON("/api/v1/ask", map[string]any{"question": "anything"})
}

func ledgerFixture(t *testing.T, client *laraveltest.Client) (models.User, models.Contact) {
	t.Helper()
	user := client.Create(factories.User)
	rahul := client.Create(factories.Contact, func(c *models.Contact) { c.UserID = user.ID; c.Name = "Rahul Sharma" })
	day := func(s string) date.Date {
		d, err := date.Parse(s)
		if err != nil {
			t.Fatal(err)
		}
		return d
	}
	add := func(kind models.EntryType, paise int64, on string) {
		client.Create(factories.Entry, func(e *models.Entry) {
			e.UserID, e.ContactID, e.Type, e.AmountPaise, e.EntryDate = user.ID, rahul.ID, kind, paise, day(on)
		})
	}
	add(models.Gave, 500_000, "2026-05-10")
	add(models.Got, 150_000, "2026-06-15")
	add(models.Got, 100_000, "2026-07-01")

	// Someone else's data must never show up.
	other := client.Create(factories.User)
	theirs := client.Create(factories.Contact, func(c *models.Contact) { c.UserID = other.ID; c.Name = "Rahul Sharma" })
	client.Create(factories.Entry, func(e *models.Entry) {
		e.UserID, e.ContactID, e.Type, e.AmountPaise, e.EntryDate = other.ID, theirs.ID, models.Got, 9_900_000, day("2026-06-20")
	})

	return user, rahul
}

func TestAskAnswersABalanceFromTheLedger(t *testing.T) {
	client := tests.New(t, llmEnv(map[string]string{"GROQ_API_KEY": "test-key"}))
	user, rahul := ledgerFixture(t, client)

	askLedger(t, client, &user, map[string]any{"intent": "balance", "people": []any{"rahul"}}).
		AssertOK().
		AssertJSONPath("data.answer", "Rahul Sharma owes you ₹2,500.").
		AssertJSONPath("data.people.0.id", rahul.ID)
}

func TestAskTotalsWithFilters(t *testing.T) {
	client := tests.New(t, llmEnv(map[string]string{"GROQ_API_KEY": "test-key"}))
	user, _ := ledgerFixture(t, client)

	askLedger(t, client, &user, map[string]any{"intent": "total", "people": []any{"Rahul"}, "type": "got", "from": "2026-06-01"}).
		AssertOK().
		AssertJSONPath("data.answer", "You got ₹2,500 with Rahul Sharma since 1 Jun 2026, in 2 entries.").
		AssertJSONCount("data.entries", 2)
}

func TestAskSaysWhenItCannotFindSomeone(t *testing.T) {
	client := tests.New(t, llmEnv(map[string]string{"GROQ_API_KEY": "test-key"}))
	user, _ := ledgerFixture(t, client)

	askLedger(t, client, &user, map[string]any{"intent": "balance", "people": []any{"Priya"}}).
		AssertOK().AssertJSONPath("data.answer", `I couldn't find "Priya" in your people.`)
}

func TestAskRefusesQuestionsAboutOtherThings(t *testing.T) {
	client := tests.New(t, llmEnv(map[string]string{"GROQ_API_KEY": "test-key"}))
	user, _ := ledgerFixture(t, client)

	askLedger(t, client, &user, map[string]any{"intent": "drop table users"}).
		AssertOK().AssertJSONPath("data.intent", "unsupported")
}

func TestAskNeedsAConfirmedEmail(t *testing.T) {
	client := tests.New(t)
	user := client.Create(factories.User, func(u *models.User) { u.EmailVerifiedAt = nil })

	client.ActingAs(&user).PostJSON("/api/v1/ask", map[string]any{"question": "who owes me?"}).AssertStatus(403)
}

func TestFormatPaiseUsesIndianGrouping(t *testing.T) {
	for paise, want := range map[int64]string{
		150_000: "₹1,500", 15_000_050: "₹1,50,000.50", 1_000_000_000: "₹1,00,00,000", 99: "₹0.99", -250_000: "₹2,500",
	} {
		if got := actions.FormatPaise(paise); got != want {
			t.Errorf("FormatPaise(%d) = %q, want %q", paise, got, want)
		}
	}
}
