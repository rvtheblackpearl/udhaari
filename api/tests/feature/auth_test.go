package feature_test

import (
	"testing"

	"app/database/factories"
	"app/tests"
)

type tokenResponse struct {
	Token string `json:"token"`
}

func TestUsersCanRegisterAndUseTheirToken(t *testing.T) {
	client := tests.New(t)

	res := client.PostJSON("/api/v1/auth/register", map[string]any{
		"name":     "Ranjan",
		"email":    "Ranjan@Example.com",
		"password": "secret-123",
	}).AssertCreated().AssertJSONPath("user.email", "ranjan@example.com").AssertJSONMissingPath("user.password")

	token := res.JSON[tokenResponse]().Token
	if token == "" {
		t.Fatal("register returned an empty token")
	}

	client.WithToken(token).GetJSON("/api/v1/auth/me").AssertOK().AssertJSONPath("data.name", "Ranjan")
	client.AssertDatabaseCount("api_tokens", 1)
}

func TestRegistrationRejectsATakenEmail(t *testing.T) {
	client := tests.New(t)
	user := client.Create(factories.User)

	client.PostJSON("/api/v1/auth/register", map[string]any{
		"name":     "Someone",
		"email":    user.Email,
		"password": "secret-123",
	}).AssertStatus(422).AssertJSONPath("errors.email.0", "This email is already registered.")
}

func TestRegistrationRequiresAStrongEnoughPassword(t *testing.T) {
	client := tests.New(t)

	client.PostJSON("/api/v1/auth/register", map[string]any{
		"name":     "Ranjan",
		"email":    "ranjan@example.com",
		"password": "short",
	}).AssertStatus(422).AssertJSONStructure(map[string]any{"errors": map[string]any{"password": []any{}}})
}

func TestUsersCanLogInAndOut(t *testing.T) {
	client := tests.New(t)
	user := client.Create(factories.User)

	res := client.PostJSON("/api/v1/auth/login", map[string]any{
		"email":    user.Email,
		"password": "password",
	}).AssertOK().AssertJSONPath("user.id", user.ID)
	token := res.JSON[tokenResponse]().Token

	client.WithToken(token).PostJSON("/api/v1/auth/logout", map[string]any{}).AssertNoContent()
	client.WithToken(token).GetJSON("/api/v1/auth/me").AssertStatus(401)
}

func TestLoginRejectsAWrongPassword(t *testing.T) {
	client := tests.New(t)
	user := client.Create(factories.User)

	client.PostJSON("/api/v1/auth/login", map[string]any{
		"email":    user.Email,
		"password": "not-the-password",
	}).AssertStatus(422).AssertJSONPath("errors.email.0", "Incorrect email or password.")
}

func TestLoginRejectsAnUnknownEmail(t *testing.T) {
	client := tests.New(t)

	client.PostJSON("/api/v1/auth/login", map[string]any{
		"email":    "nobody@example.com",
		"password": "password",
	}).AssertStatus(422).AssertJSONPath("errors.email.0", "Incorrect email or password.")
}

func TestGuestsAndBadTokensGet401(t *testing.T) {
	client := tests.New(t)

	client.GetJSON("/api/v1/dashboard").AssertStatus(401)
	client.WithToken("made-up-token").GetJSON("/api/v1/contacts").AssertStatus(401)
}
