package feature_test

import (
	"testing"

	"app/database/factories"
	"app/tests"
)

const invalidEmail = "Enter a valid email address, like name@example.com."

func TestRegistrationRejectsEmailsThatAreNotReal(t *testing.T) {
	cases := []string{
		"ranjan@gmail",           // no TLD
		"ranjan@localhost",       // no TLD
		`"ranjan k"@example.com`, // quoted local part with a space
		"rañjan@example.com",     // non-ASCII local part
		"ranjan@example.c",       // one-letter TLD
		"ranjan@exa_mple.com",    // underscore in domain
	}
	for _, email := range cases {
		t.Run(email, func(t *testing.T) {
			client := tests.New(t)
			res := client.PostJSON("/api/v1/auth/register", map[string]any{
				"name": "Ranjan", "email": email, "password": "secret-123",
			}).AssertStatus(422)
			res.AssertJSONStructure(map[string]any{"errors": map[string]any{"email": []any{}}})
			client.AssertDatabaseCount("users", 0)
		})
	}
}

func TestRegistrationExplainsAStrictEmailFailure(t *testing.T) {
	client := tests.New(t)

	client.PostJSON("/api/v1/auth/register", map[string]any{
		"name": "Ranjan", "email": "ranjan@gmail", "password": "secret-123",
	}).AssertStatus(422).AssertJSONPath("errors.email.0", invalidEmail)
}

func TestRegistrationSuggestsAFixForCommonTypos(t *testing.T) {
	client := tests.New(t)

	client.PostJSON("/api/v1/auth/register", map[string]any{
		"name": "Ranjan", "email": "Ranjan@Gmail.con", "password": "secret-123",
	}).AssertStatus(422).AssertJSONPath("errors.email.0", "Check your email: did you mean ranjan@gmail.com?")
}

func TestRegistrationAcceptsNormalEmails(t *testing.T) {
	for _, email := range []string{"ranjan.k+udhaari@gmail.com", "o'brien@example.co.in", "a_b-c@sub.example.org"} {
		t.Run(email, func(t *testing.T) {
			client := tests.New(t)
			client.PostJSON("/api/v1/auth/register", map[string]any{
				"name": "Ranjan", "email": email, "password": "secret-123",
			}).AssertCreated()
		})
	}
}

func TestProfileRejectsAnInvalidEmail(t *testing.T) {
	client := tests.New(t)
	user := client.Create(factories.User)

	client.ActingAs(&user).PutJSON("/api/v1/auth/me", map[string]any{"name": user.Name, "email": "me@gmail"}).
		AssertStatus(422).AssertJSONPath("errors.email.0", invalidEmail)
	client.AssertDatabaseHas("users", map[string]any{"id": user.ID, "email": user.Email})
}
