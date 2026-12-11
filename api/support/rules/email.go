// Package rules holds validation rules specific to Udhaari.
package rules

import (
	"context"
	"regexp"
	"strings"

	"go.laravel.com/validation"
)

// strictEmail is what we accept for a sign-up or profile email, on top of rule.Email:
// plain letters/digits and . _ % + ' - before the @, and a real-looking domain with a
// dot and a TLD of 2+ letters (or an internationalised xn-- TLD). This rejects things
// rule.Email lets through, such as "name@gmail" (no TLD), "a@localhost", quoted local
// parts like "john doe"@x.com, and non-ASCII local parts.
var strictEmail = regexp.MustCompile(`^[a-z0-9._%+'-]+@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,24}|xn--[a-z0-9-]{1,59})$`)

// commonTypos maps frequent misspellings of big email domains to the right one.
var commonTypos = map[string]string{
	"gmail.con": "gmail.com", "gmail.co": "gmail.com", "gmail.cm": "gmail.com", "gmail.om": "gmail.com",
	"gmail.comm": "gmail.com", "gmial.com": "gmail.com", "gmai.com": "gmail.com", "gamil.com": "gmail.com",
	"gnail.com": "gmail.com", "gmaill.com": "gmail.com", "gmal.com": "gmail.com",
	"yahoo.con": "yahoo.com", "yaho.com": "yahoo.com", "yahooo.com": "yahoo.com", "yahoo.co.in.com": "yahoo.co.in",
	"hotmail.con": "hotmail.com", "hotmial.com": "hotmail.com", "hotmai.com": "hotmail.com",
	"outlook.con": "outlook.com", "outlok.com": "outlook.com", "outllook.com": "outlook.com",
	"icloud.con": "icloud.com", "iclod.com": "icloud.com",
	"rediffmail.con": "rediffmail.com", "redifmail.com": "rediffmail.com",
}

// Email is the strict email check for addresses we store. Use it together with
// rule.Required and rule.Email, on a field tagged `transform:"lowercase"`.
// Login keeps the plain rule.Email so existing accounts can always sign in.
var Email validation.Rule = email{}

type email struct{}

func (email) Validate(_ context.Context, f validation.Field) error {
	text := strings.ToLower(f.String())
	if text == "" {
		return nil // rule.Required reports missing values
	}
	if !strictEmail.MatchString(text) {
		return &validation.Failure{Rule: "email", Message: "Enter a valid email address, like name@example.com."}
	}
	at := strings.LastIndexByte(text, '@')
	if fixed, ok := commonTypos[text[at+1:]]; ok {
		return &validation.Failure{Rule: "email", Message: "Check your email: did you mean " + text[:at+1] + fixed + "?"}
	}
	return nil
}
