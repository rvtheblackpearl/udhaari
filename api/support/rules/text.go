package rules

import (
	"context"
	"strings"
	"unicode"

	"go.laravel.com/date"
	"go.laravel.com/validation"
)

// NotBlank fails text that is only spaces, such as a name of "   ".
// Missing values are left to rule.Required.
var NotBlank validation.Rule = notBlank{}

type notBlank struct{}

func (notBlank) Validate(_ context.Context, f validation.Field) error {
	if f.Value == nil {
		return nil
	}
	if s, ok := f.Value.(string); ok && s != "" && strings.TrimSpace(s) == "" {
		return &validation.Failure{Rule: "not_blank", Message: "The :attribute can't be only spaces."}
	}
	if p, ok := f.Value.(*string); ok && p != nil && *p != "" && strings.TrimSpace(*p) == "" {
		return &validation.Failure{Rule: "not_blank", Message: "The :attribute can't be only spaces."}
	}
	return nil
}

// PlainText fails text with control characters or invisible formatting characters
// (zero-width spaces, right-to-left overrides and similar), which can hide or reorder
// what people see. The zero-width joiner stays allowed because emoji use it.
var PlainText validation.Rule = plainText{}

type plainText struct{}

func (plainText) Validate(_ context.Context, f validation.Field) error {
	if strings.ContainsFunc(f.String(), hidden) {
		return &validation.Failure{Rule: "plain_text", Message: "The :attribute has hidden or control characters."}
	}
	return nil
}

func hidden(r rune) bool {
	if r == '‍' { // zero-width joiner, used inside emoji
		return false
	}
	return unicode.IsControl(r) || unicode.Is(unicode.Cf, r)
}

// Phone requires 7 to 15 digits (the international maximum), in addition to the
// format check on the field.
var Phone validation.Rule = phone{}

type phone struct{}

func (phone) Validate(_ context.Context, f validation.Field) error {
	text := f.String()
	if text == "" {
		return nil
	}
	digits := 0
	for _, r := range text {
		if r >= '0' && r <= '9' {
			digits++
		}
	}
	if digits < 7 || digits > 15 {
		return &validation.Failure{Rule: "phone", Message: "Enter a valid phone number."}
	}
	return nil
}

// Clean trims text before it is saved.
func Clean(s string) string { return strings.TrimSpace(s) }

// CleanPtr trims optional text and turns an empty result into nil (not set).
func CleanPtr(s *string) *string {
	if s == nil {
		return nil
	}
	t := strings.TrimSpace(*s)
	if t == "" {
		return nil
	}
	return &t
}

// EarliestDate is the oldest entry date we accept.
var EarliestDate = mustDate("2000-01-01")

func mustDate(s string) date.Date {
	d, err := date.Parse(s)
	if err != nil {
		panic(err)
	}
	return d
}
