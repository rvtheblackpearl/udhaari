package feature_test

import (
	"encoding/json"
	"strings"
	"testing"

	"go.laravel.com/date"
	"go.laravel.com/httpclienttest"
	"go.laravel.com/laraveltest"

	"app/actions"
	"app/database/factories"
	"app/models"
	"app/tests"
)

// llmEnv picks providers for one test, overriding whatever api/.env holds...
func llmEnv(vars map[string]string) laraveltest.Option {
	base := map[string]string{
		"LLM_PROVIDER": "groq", "LLM_FALLBACK": "", "LLM_MODEL": "", "LLM_BASE_URL": "",
		"GROQ_API_KEY": "", "GEMINI_API_KEY": "", "OPENROUTER_API_KEY": "", "OPENAI_API_KEY": "", "ANTHROPIC_API_KEY": "",
	}
	for k, v := range vars {
		base[k] = v
	}

	return laraveltest.Env(base)
}

// chatReply wraps the model's JSON the way OpenAI-compatible APIs return it...
func chatReply(t *testing.T, content any) httpclienttest.Response {
	t.Helper()
	text, err := json.Marshal(content)
	if err != nil {
		t.Fatal(err)
	}

	return httpclienttest.JSON(map[string]any{
		"choices": []any{map[string]any{"message": map[string]any{"role": "assistant", "content": string(text)}}},
	})
}

var sampleModelOutput = map[string]any{
	"entries": []any{
		map[string]any{"name": "Rahul", "type": "gave", "amount": 1500, "date": "2026-12-07", "due_date": nil, "note": "Petrol", "confidence": "high"},
		map[string]any{"name": "amit", "type": "got", "amount": "₹2k", "date": nil, "due_date": nil, "note": nil, "confidence": "high"},
		map[string]any{"name": "Priya", "type": "maybe", "amount": 350, "date": "2026-12-05", "note": "Chai", "confidence": "high"},
		map[string]any{"name": "", "type": "gave", "amount": 100, "date": nil, "note": nil, "confidence": "low"},
	},
	"ignored": []any{"Total: 3850"},
}

func TestImportPreviewStructuresTextAndMatchesPeople(t *testing.T) {
	client := tests.New(t, llmEnv(map[string]string{"GROQ_API_KEY": "test-key"}))
	groq := httpclienttest.New(client).Respond("api.groq.com/*", chatReply(t, sampleModelOutput))
	user := client.Create(factories.User)
	owned := func(c *models.Contact) { c.UserID = user.ID }
	rahul := client.Create(factories.Contact, owned, func(c *models.Contact) { c.Name = "Rahul Sharma" })
	amit := client.Create(factories.Contact, owned, func(c *models.Contact) { c.Name = "Amit" })
	today := date.Today(client.Context()).String()

	client.ActingAs(&user).PostJSON("/api/v1/imports/preview", map[string]any{
		"text": "Rahul ko 1500 diye petrol ke liye\nAmit se 2k liye\nPriya chai 350\nTotal: 3850",
	}).AssertOK().
		AssertJSONPath("data.provider", "groq").
		AssertJSONCount("data.rows", 4).
		AssertJSONPath("data.rows.0.contact_id", nil).
		AssertJSONPath("data.rows.0.suggested_contact_id", rahul.ID).
		AssertJSONPath("data.rows.0.amount_paise", 150_000).
		AssertJSONPath("data.rows.0.entry_date", "2026-12-07").
		AssertJSONPath("data.rows.0.note", "Petrol").
		AssertJSONPath("data.rows.1.contact_id", amit.ID).
		AssertJSONPath("data.rows.1.type", "got").
		AssertJSONPath("data.rows.1.amount_paise", 200_000).
		AssertJSONPath("data.rows.1.entry_date", today).
		AssertJSONPath("data.rows.2.confidence", "low").
		AssertJSONCount("data.rows.2.problems", 1).
		AssertJSONPath("data.rows.3.problems.0", "No name found.").
		AssertJSONPath("data.ignored.0", "Total: 3850")

	groq.AssertSentCount(1)
	groq.AssertSent(func(req *httpclienttest.Request) bool {
		return req.HasHeader("Authorization", "Bearer test-key") &&
			strings.Contains(string(req.Body), `"model":"openai/gpt-oss-120b"`) &&
			strings.Contains(string(req.Body), "Amit se 2k liye")
	})
	client.AssertDatabaseCount("entries", 0)
}

func TestImportPreviewFallsBackToTheNextProvider(t *testing.T) {
	client := tests.New(t, llmEnv(map[string]string{
		"GROQ_API_KEY": "g1", "LLM_FALLBACK": "openrouter,gemini", "GEMINI_API_KEY": "g2",
	}))
	httpclienttest.New(client).
		Respond("api.groq.com/*", httpclienttest.JSON(map[string]any{"error": "rate limited"}).WithStatus(429)).
		Respond("generativelanguage.googleapis.com/*", chatReply(t, sampleModelOutput))
	user := client.Create(factories.User)

	client.ActingAs(&user).PostJSON("/api/v1/imports/preview", map[string]any{"text": "Rahul ko 1500 diye"}).
		AssertOK().AssertJSONPath("data.provider", "gemini")
}

func TestImportPreviewSpeaksAnthropicsFormat(t *testing.T) {
	client := tests.New(t, llmEnv(map[string]string{"LLM_PROVIDER": "anthropic", "ANTHROPIC_API_KEY": "sk-ant-test"}))
	text, _ := json.Marshal(sampleModelOutput)
	anthropic := httpclienttest.New(client).Respond("api.anthropic.com/*", httpclienttest.JSON(map[string]any{
		"content": []any{map[string]any{"type": "text", "text": "Here you go:\n" + string(text)}},
	}))
	user := client.Create(factories.User)

	client.ActingAs(&user).PostJSON("/api/v1/imports/preview", map[string]any{"text": "Rahul ko 1500 diye"}).
		AssertOK().AssertJSONPath("data.provider", "anthropic").AssertJSONCount("data.rows", 4)

	anthropic.AssertSent(func(req *httpclienttest.Request) bool {
		return req.HasHeader("x-api-key", "sk-ant-test") && strings.HasSuffix(req.URL, "/v1/messages")
	})
}

func TestImportPreviewWithoutAProviderSaysSo(t *testing.T) {
	client := tests.New(t, llmEnv(nil))
	user := client.Create(factories.User)

	client.ActingAs(&user).PostJSON("/api/v1/imports/preview", map[string]any{"text": "Rahul ko 1500 diye"}).
		AssertStatus(503)
}

func TestImportPreviewRequiresText(t *testing.T) {
	client := tests.New(t, llmEnv(map[string]string{"GROQ_API_KEY": "k"}))
	user := client.Create(factories.User)

	client.ActingAs(&user).PostJSON("/api/v1/imports/preview", map[string]any{"text": ""}).AssertStatus(422)
	client.ActingAs(&user).PostJSON("/api/v1/imports/preview", map[string]any{"text": strings.Repeat("a", 5001)}).AssertStatus(422)
}

func TestImportSavesRowsAndCreatesNewPeopleOnce(t *testing.T) {
	client := tests.New(t)
	user := client.Create(factories.User)
	rahul := client.Create(factories.Contact, func(c *models.Contact) {
		c.UserID = user.ID
		c.Name = "Rahul Sharma"
	})

	client.ActingAs(&user).PostJSON("/api/v1/imports", map[string]any{"rows": []any{
		map[string]any{"contact_id": rahul.ID, "type": "gave", "amount_paise": 150_000, "entry_date": "2026-12-07", "note": "Petrol"},
		map[string]any{"new_contact_name": "Priya", "type": "got", "amount_paise": 35_000, "entry_date": "2026-12-05"},
		map[string]any{"new_contact_name": "priya ", "type": "gave", "amount_paise": 10_000, "entry_date": "2026-12-06", "due_date": "2026-12-20"},
		map[string]any{"new_contact_name": "rahul sharma", "type": "got", "amount_paise": 50_000, "entry_date": "2026-12-08"},
	}}).AssertCreated().
		AssertJSONPath("data.entries_created", 4).
		AssertJSONPath("data.contacts_created", 1)

	client.AssertDatabaseCount("contacts", 2)
	client.AssertDatabaseCount("entries", 4)
	client.ActingAs(&user).GetJSON("/api/v1/dashboard").
		AssertJSONPath("data.to_get_paise", 100_000).
		AssertJSONPath("data.to_give_paise", 25_000)
}

func TestImportRejectsSomeoneElsesContactAndSavesNothing(t *testing.T) {
	client := tests.New(t)
	user := client.Create(factories.User)
	other := client.Create(factories.User)
	theirs := client.Create(factories.Contact, func(c *models.Contact) { c.UserID = other.ID })

	res := client.ActingAs(&user).PostJSON("/api/v1/imports", map[string]any{"rows": []any{
		map[string]any{"new_contact_name": "Priya", "type": "got", "amount_paise": 100, "entry_date": "2026-12-05"},
		map[string]any{"contact_id": theirs.ID, "type": "gave", "amount_paise": 100, "entry_date": "2026-12-05"},
		map[string]any{"type": "gave", "amount_paise": 100, "entry_date": "2026-12-05"},
	}}).AssertStatus(422)

	errs := res.JSON[struct {
		Errors map[string][]string `json:"errors"`
	}]().Errors
	if got := errs["rows.1.contact_id"]; len(got) == 0 || got[0] != "Contact not found." {
		t.Errorf("rows.1.contact_id errors = %v", got)
	}
	if len(errs["rows.2.contact_id"]) == 0 {
		t.Errorf("rows.2 should need a person, errors = %v", errs)
	}

	client.AssertDatabaseCount("entries", 0)
	client.AssertDatabaseMissing("contacts", map[string]any{"name": "Priya"})
}

func TestAmountParsing(t *testing.T) {
	cases := map[string]float64{
		"1500": 1500, `"1,500.50"`: 1500.5, `"₹2k"`: 2000, `"1.5L"`: 150000, `"2 lakh"`: 200000,
		`"Rs 2,000/-"`: 2000, `"1 cr"`: 10_000_000,
	}
	for in, want := range cases {
		got, ok := actions.ParseAmount(in)
		if !ok || got != want {
			t.Errorf("ParseAmount(%s) = %v, %v; want %v", in, got, ok, want)
		}
	}
	if _, ok := actions.ParseAmount(`"abc"`); ok {
		t.Error("ParseAmount(abc) should fail")
	}
}
