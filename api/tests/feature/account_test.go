package feature_test

import (
	"testing"

	"go.laravel.com/laraveltest"

	"app/database/factories"
	"app/tests"
)

func loginToken(t *testing.T, client *laraveltest.Client, email, password string) string {
	t.Helper()

	return client.PostJSON("/api/v1/auth/login", map[string]any{"email": email, "password": password}).
		AssertOK().JSON[tokenResponse]().Token
}

func TestUsersCanUpdateTheirProfile(t *testing.T) {
	client := tests.New(t)
	user := client.Create(factories.User)

	client.ActingAs(&user).PutJSON("/api/v1/auth/me", map[string]any{
		"name":             "  Ranjan K  ",
		"email":            "New@Example.com",
		"current_password": "password",
	}).AssertOK().AssertJSONPath("data.name", "Ranjan K").AssertJSONPath("data.email", "new@example.com")

	client.AssertDatabaseHas("users", map[string]any{"id": user.ID, "email": "new@example.com"})
}

func TestProfileEmailMustBeFree(t *testing.T) {
	client := tests.New(t)
	user := client.Create(factories.User)
	other := client.Create(factories.User)

	client.ActingAs(&user).PutJSON("/api/v1/auth/me", map[string]any{"name": user.Name, "email": other.Email}).
		AssertStatus(422).AssertJSONPath("errors.email.0", "This email is already registered.")

	client.ActingAs(&user).PutJSON("/api/v1/auth/me", map[string]any{"name": user.Name, "email": user.Email}).
		AssertOK()
}

func TestChangingPasswordSignsOutOtherDevices(t *testing.T) {
	client := tests.New(t)
	user := client.Create(factories.User)
	phone := loginToken(t, client, user.Email, "password")
	laptop := loginToken(t, client, user.Email, "password")

	client.WithToken(phone).PutJSON("/api/v1/auth/password", map[string]any{
		"current_password": "password",
		"password":         "brand-new-pass",
	}).AssertNoContent()

	client.WithToken(phone).GetJSON("/api/v1/auth/me").AssertOK()
	client.WithToken(laptop).GetJSON("/api/v1/auth/me").AssertStatus(401)
	loginToken(t, client, user.Email, "brand-new-pass")
}

func TestChangingPasswordNeedsTheCurrentOne(t *testing.T) {
	client := tests.New(t)
	user := client.Create(factories.User)

	client.ActingAs(&user).PutJSON("/api/v1/auth/password", map[string]any{
		"current_password": "wrong",
		"password":         "brand-new-pass",
	}).AssertStatus(422).AssertJSONPath("errors.current_password.0", "Your current password is incorrect.")
}

func TestUsersCanSignOutEverywhere(t *testing.T) {
	client := tests.New(t)
	user := client.Create(factories.User)
	phone := loginToken(t, client, user.Email, "password")
	laptop := loginToken(t, client, user.Email, "password")

	client.WithToken(phone).DeleteJSON("/api/v1/auth/tokens").AssertNoContent()

	client.WithToken(phone).GetJSON("/api/v1/auth/me").AssertStatus(401)
	client.WithToken(laptop).GetJSON("/api/v1/auth/me").AssertStatus(401)
	client.AssertDatabaseCount("api_tokens", 0)
}
