package rules

import (
	"context"
	"regexp"
	"strings"

	"go.laravel.com/validation"
)

// UPI checks the shape of a UPI ID such as name@okhdfcbank.
var UPI validation.Rule = upi{}

type upi struct{}

var upiPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]{1,40}@[a-z][a-z0-9]{1,20}$`)

func (upi) Validate(_ context.Context, f validation.Field) error {
	text := strings.TrimSpace(f.String())
	if text == "" || upiPattern.MatchString(strings.ToLower(text)) {
		return nil
	}
	return &validation.Failure{Rule: "upi", Message: "Enter a UPI ID like name@okhdfcbank."}
}
